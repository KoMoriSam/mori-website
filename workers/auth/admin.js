import {
  adminErrors,
  adminPageSize,
  adminSortDirections,
  adminUserBatchActions,
  adminUserFilters,
  adminUserSortKeys,
} from "../../shared/admin.js";
import {
  DEFAULT_USER_ROLES,
  assignableRolesFor,
  canManageUser,
  hasCapability,
} from "../../shared/roles.js";
import {
  RESERVED_UID_MAX,
  RESERVED_UID_MIN,
  isDisableExpired,
  normalizeDisabledReason,
  normalizeDisabledUntil,
  parseStoredProfileMeta,
  parseUidQuery,
  resolveDisplayName,
  validateProfilePatch,
} from "../../shared/users.js";
import { auditInsert, handleAdminAudit } from "./audit.js";
import { json } from "../lib/auth-http.js";
import { updateUserProfile } from "./profile.js";
import {
  findSession,
  ownerIdentityIds,
  ownerUserIds,
  releaseAllExpiredDisables,
  releaseExpiredUserDisable,
  resolveUserRole,
} from "./session.js";
import {
  assignAutoUid,
  assignManualUid,
  ensurePrimaryOwnerClaimed,
  readReservedUidPool,
} from "./uid.js";

const actorMeta = (operator) => ({
  actorId: operator.id,
  actorLogin: operator.login || operator.username || operator.name || operator.id,
});

const USER_DETAIL_SELECT = `
  u.id, u.uid, u.name, u.nickname, u.username, u.email, u.email_verified_at AS emailVerifiedAt,
  u.password_hash IS NOT NULL AS hasPassword,
  u.is_owner AS isOwnerFlag,
  (SELECT count(*) FROM passkeys p WHERE p.user_id = u.id) AS passkeyCount,
  (SELECT group_concat(i2.provider) FROM identities i2 WHERE i2.user_id = u.id) AS linkedProvidersCsv,
  u.bio, u.website, u.location, u.locale, u.profile_meta AS profileMeta, u.avatar_url AS avatarUrl, u.avatar_source AS avatarSource,
  u.admin_note AS adminNote, u.status, u.disabled_at AS disabledAt, u.disabled_until AS disabledUntil, u.disabled_reason AS disabledReason,
  u.role AS storedRole, u.can_read_novel AS canReadNovel,
  u.created_at AS createdAt, u.updated_at AS updatedAt, u.last_login_at AS lastLoginAt,
  i.login, i.provider_user_id AS providerUserId
`;

function ownerSqlClause(env) {
  const parts = ["u.is_owner = 1"];
  const bind = [];
  const owners = ownerIdentityIds(env);
  if (owners.length) {
    parts.push(`i.provider_user_id IN (${owners.map(() => "?").join(", ")})`);
    bind.push(...owners);
  }
  const userIds = ownerUserIds(env);
  if (userIds.length) {
    parts.push(`u.id IN (${userIds.map(() => "?").join(", ")})`);
    bind.push(...userIds);
  }
  return { expr: `(${parts.join(" OR ")})`, bind };
}

function serializeUserRow(env, operator, row) {
  const {
    storedRole,
    providerUserId,
    isOwnerFlag,
    linkedProvidersCsv,
    profileMeta,
    email,
    emailVerifiedAt,
    adminNote,
    ...user
  } = row;
  const role = resolveUserRole(env, providerUserId, storedRole, user.canReadNovel, isOwnerFlag, user.id);
  const canViewPrivate = hasCapability(operator.role, "admin.users.roles");
  const emailPublic = parseStoredProfileMeta(profileMeta).emailPublic === true;
  return {
    ...user,
    uid: user.uid ?? null,
    username: user.username || null,
    nickname: user.nickname || null,
    displayName: resolveDisplayName(user),
    hasPassword: Boolean(user.hasPassword),
    passkeyCount: Number(user.passkeyCount || 0),
    linkedProviders: linkedProvidersCsv ? String(linkedProvidersCsv).split(",").filter(Boolean) : [],
    bio: user.bio || "",
    website: user.website || "",
    location: user.location || "",
    locale: user.locale || null,
    avatarSource: user.avatarSource || "oauth",
    disabledAt: user.disabledAt ?? null,
    disabledUntil: user.disabledUntil ?? null,
    disabledReason: user.disabledReason || "",
    emailPublic,
    ...((canViewPrivate || emailPublic) && {
      email: email || null,
    }),
    ...(canViewPrivate && {
      emailVerifiedAt: emailVerifiedAt ?? null,
      adminNote: adminNote || "",
      providerUserId: providerUserId || null,
    }),
    role,
    canReadNovel: hasCapability(role, "novel.read") ? 1 : 0,
    current: user.id === operator.id,
    manageable: user.id !== operator.id && canManageUser(operator.role, role),
  };
}

async function loadTarget(db, env, id, now = Date.now()) {
  const row = await db.prepare(`
    SELECT ${USER_DETAIL_SELECT}
    FROM users u LEFT JOIN identities i ON i.user_id = u.id AND i.provider = 'github'
    WHERE u.id = ?
  `).bind(id).first();
  if (!row) return null;
  if (isDisableExpired(row, now)) {
    await releaseExpiredUserDisable(db, id, now);
    row.status = "active";
    row.disabledAt = null;
    row.disabledUntil = null;
    row.disabledReason = "";
  }
  return {
    ...row,
    role: resolveUserRole(env, row.providerUserId, row.storedRole, row.canReadNovel, row.isOwnerFlag, row.id),
  };
}

export async function handleAdminUsers(env, request, token, input) {
  const operator = await findSession(env, token);
  if (!operator?.isAdmin) return json({ error: adminErrors.forbidden }, 403);
  const url = new URL(request.url);
  const db = env.AUTH_DB;
  const now = Date.now();

  if (url.pathname === "/api/admin/audit" && request.method === "GET") {
    return handleAdminAudit(env, url);
  }

  if (url.pathname === "/api/admin/users/uid-pool") {
    if (request.method !== "GET") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    if (!hasCapability(operator.role, "admin.users.roles")) return json({ error: adminErrors.forbidden }, 403);
    await ensurePrimaryOwnerClaimed(env);
    await releaseAllExpiredDisables(db, now);
    return json(await readReservedUidPool(db));
  }

  if (url.pathname === "/api/admin/users" && request.method === "GET") {
    const q = (url.searchParams.get("q") || "").trim().slice(0, 160);
    const filter = url.searchParams.get("filter") || "all";
    const sort = url.searchParams.get("sort") || "createdAt";
    const dir = url.searchParams.get("dir") || "desc";
    const page = Number(url.searchParams.get("page") || 1);
    if (
      !adminUserFilters.includes(filter) ||
      !adminUserSortKeys.includes(sort) ||
      !adminSortDirections.includes(dir) ||
      !Number.isSafeInteger(page) ||
      page < 1 ||
      page > 1_000_000
    ) {
      return json({ error: "INVALID_QUERY" }, 400);
    }
    await ensurePrimaryOwnerClaimed(env);
    await releaseAllExpiredDisables(db, now);
    const owner = ownerSqlClause(env);
    const dirSql = dir === "asc" ? "ASC" : "DESC";
    const uidQuery = parseUidQuery(q);
    const filterSql = {
      all: { sql: "", bind: [] },
      staff: { sql: `AND (u.role = 'admin' OR ${owner.expr})`, bind: owner.bind },
      member: { sql: `AND u.role = 'member' AND NOT (${owner.expr})`, bind: owner.bind },
      user: { sql: `AND u.role = 'user' AND NOT (${owner.expr})`, bind: owner.bind },
      disabled: { sql: "AND u.status = 'disabled'", bind: [] },
    }[filter];
    const sortSql = {
      uid: { sql: `CASE WHEN u.uid IS NULL THEN 1 ELSE 0 END ASC, u.uid ${dirSql}`, bind: [] },
      account: {
        sql: `lower(coalesce(nullif(u.nickname, ''), u.name)) ${dirSql}, lower(coalesce(u.username, i.login, '')) ${dirSql}`,
        bind: [],
      },
      createdAt: { sql: `u.created_at ${dirSql}`, bind: [] },
      sessions: { sql: `activeSessions ${dirSql}`, bind: [] },
      role: {
        sql: `CASE WHEN ${owner.expr} THEN 4 WHEN u.role = 'admin' THEN 3 WHEN u.role = 'member' THEN 2 ELSE 1 END ${dirSql}`,
        bind: owner.bind,
      },
      status: { sql: `CASE WHEN u.status = 'active' THEN 1 ELSE 0 END ${dirSql}`, bind: [] },
    }[sort];
    const canSearchEmail = hasCapability(operator.role, "admin.users.roles");
    const source = `FROM users u LEFT JOIN identities i ON i.user_id = u.id AND i.provider = 'github'
      WHERE (
        ? = ''
        OR (? IS NOT NULL AND u.uid = ?)
        OR instr(lower(u.name), lower(?)) > 0
        OR instr(lower(coalesce(u.nickname, '')), lower(?)) > 0
        OR instr(lower(coalesce(u.username, '')), lower(?)) > 0
        OR instr(lower(coalesce(i.login, '')), lower(?)) > 0
        ${canSearchEmail ? "OR instr(lower(coalesce(u.email, '')), lower(?)) > 0" : ""}
      )
      ${filterSql.sql}`;
    const searchBind = canSearchEmail
      ? [q, uidQuery, uidQuery, q, q, q, q, q]
      : [q, uidQuery, uidQuery, q, q, q, q];
    const [users, count, stats, policy] = await db.batch([
      db.prepare(`SELECT ${USER_DETAIL_SELECT},
        (SELECT count(*) FROM sessions s WHERE s.user_id = u.id AND s.audience = 'website'
          AND (u.status = 'active' OR u.disabled_until IS NOT NULL) AND s.revoked_at IS NULL AND s.expires_at > ?) AS activeSessions ${source}
        ORDER BY ${sortSql.sql}, u.created_at DESC, u.id ASC LIMIT ? OFFSET ?`)
        .bind(now, ...searchBind, ...filterSql.bind, ...sortSql.bind, adminPageSize, (page - 1) * adminPageSize),
      db.prepare(`SELECT count(*) AS total ${source}`).bind(...searchBind, ...filterSql.bind),
      db.prepare(`SELECT
        (SELECT count(*) FROM users) AS users,
        (SELECT count(*) FROM users u LEFT JOIN identities i ON i.user_id = u.id AND i.provider = 'github'
          WHERE u.role = 'admin' OR ${owner.expr}) AS staff,
        (SELECT count(*) FROM users u LEFT JOIN identities i ON i.user_id = u.id AND i.provider = 'github'
          WHERE (u.role IN ('member', 'admin') OR ${owner.expr}) AND u.status = 'active') AS members,
        (SELECT count(*) FROM users WHERE status = 'disabled') AS disabled,
        (SELECT count(*) FROM users WHERE uid IS NULL) AS unassignedUid,
        (SELECT count(*) FROM users WHERE uid BETWEEN ? AND ?) AS reservedUid,
        (SELECT count(*) FROM sessions s JOIN users u ON u.id = s.user_id WHERE
          (u.status = 'active' OR u.disabled_until IS NOT NULL) AND s.audience = 'website' AND s.revoked_at IS NULL
          AND s.expires_at > ?) AS activeSessions`)
        .bind(...owner.bind, ...owner.bind, RESERVED_UID_MIN, RESERVED_UID_MAX, now),
      db.prepare("SELECT value FROM auth_settings WHERE key = 'default_user_role'"),
    ]);
    const defaultRole = DEFAULT_USER_ROLES.includes(policy.results[0]?.value) ? policy.results[0].value : "member";
    const canManageRoles = hasCapability(operator.role, "admin.users.roles");
    const { unassignedUid, reservedUid, ...baseStats } = stats.results[0];
    return json({
      users: users.results.map((row) => serializeUserRow(env, operator, row)),
      total: count.results[0].total,
      stats: canManageRoles ? { ...baseStats, unassignedUid, reservedUid } : baseStats,
      policy: {
        defaultRole,
        defaultCanReadNovel: hasCapability(defaultRole, "novel.read"),
        assignableRoles: assignableRolesFor(operator.role),
        canEditPolicy: canManageRoles,
        canEditUid: canManageRoles,
        canEditProfile: canManageRoles,
      },
      page,
      pageSize: adminPageSize,
    });
  }

  if (url.pathname === "/api/admin/users/policy") {
    if (request.method !== "PATCH") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    if (!hasCapability(operator.role, "admin.users.roles")) return json({ error: adminErrors.forbidden }, 403);
    const defaultRole = input?.defaultRole !== undefined
      ? input.defaultRole
      : typeof input?.defaultCanReadNovel === "boolean"
        ? (input.defaultCanReadNovel ? "member" : "user")
        : null;
    if (!DEFAULT_USER_ROLES.includes(defaultRole)) return json({ error: "INVALID_USER_UPDATE" }, 400);
    const canRead = hasCapability(defaultRole, "novel.read");
    await db.batch([
      db.prepare(`
        INSERT INTO auth_settings (key, value, updated_at) VALUES ('default_user_role', ?, ?)
        ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
      `).bind(defaultRole, now),
      db.prepare(`
        INSERT INTO auth_settings (key, value, updated_at) VALUES ('default_can_read_novel', ?, ?)
        ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
      `).bind(canRead ? "1" : "0", now),
      auditInsert(db, {
        ...actorMeta(operator), action: "policy", resource: "users",
        targetId: "default_user_role", summary: `defaultRole=${defaultRole}`,
      }, now),
    ]);
    return json({ ok: true, policy: { defaultRole, defaultCanReadNovel: canRead } });
  }

  if (url.pathname === "/api/admin/users/batch") {
    if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    const rawIds = input?.ids;
    const action = input?.action;
    if (!Array.isArray(rawIds) || !rawIds.length || rawIds.length > 100 ||
        !adminUserBatchActions.includes(action) ||
        rawIds.some((item) => typeof item !== "string" || !/^[\w-]+$/.test(item)))
      return json({ error: "INVALID_USER_UPDATE" }, 400);
    const ids = [...new Set(rawIds)];
    const allowedRoles = assignableRolesFor(operator.role);
    if (action === "role" && !allowedRoles.includes(input?.role))
      return json({ error: "INVALID_USER_UPDATE" }, 400);
    const batchReason = action === "disable"
      ? normalizeDisabledReason(input?.disabledReason)
      : { ok: true, value: "" };
    const batchUntil = action === "disable"
      ? normalizeDisabledUntil(input?.disabledUntil, now)
      : { ok: true, value: null };
    if (!batchUntil.ok) return json({ error: batchUntil.error }, 400);
    if (!batchReason.ok) return json({ error: batchReason.error }, 400);
    const placeholders = ids.map(() => "?").join(", ");
    const rows = (await db.prepare(`
      SELECT u.id, u.role AS storedRole, u.can_read_novel AS canReadNovel,
        u.is_owner AS isOwnerFlag, i.provider_user_id AS providerUserId
      FROM users u LEFT JOIN identities i ON i.user_id = u.id AND i.provider = 'github'
      WHERE u.id IN (${placeholders})
    `).bind(...ids).all()).results;
    const targets = rows.map((row) => ({
      id: row.id,
      role: resolveUserRole(env, row.providerUserId, row.storedRole, row.canReadNovel, row.isOwnerFlag, row.id),
    }));
    if (targets.some((target) => target.id === operator.id || !canManageUser(operator.role, target.role)))
      return json({ error: adminErrors.forbidden }, 403);
    const targetIds = targets.map(({ id }) => id);
    if (!targetIds.length) return json({ ok: true, updated: 0 });
    const targetPlaceholders = targetIds.map(() => "?").join(", ");
    const statements = [];
    if (action === "role") {
      const nextRole = input.role;
      const canRead = hasCapability(nextRole, "novel.read") ? 1 : 0;
      statements.push(
        db.prepare(`UPDATE users SET role = ?, can_read_novel = ?, updated_at = ? WHERE id IN (${targetPlaceholders}) RETURNING id`)
          .bind(nextRole, canRead, now, ...targetIds),
      );
    } else if (action === "enable" || action === "disable") {
      if (action === "disable") {
        statements.push(
          db.prepare(`
            UPDATE users
            SET status = 'disabled',
                disabled_at = CASE WHEN status = 'disabled' AND disabled_at IS NOT NULL THEN disabled_at ELSE ? END,
                disabled_until = ?,
                disabled_reason = ?,
                updated_at = ?
            WHERE id IN (${targetPlaceholders})
            RETURNING id
          `).bind(now, batchUntil.value, batchReason.value, now, ...targetIds),
        );
        if (batchUntil.value === null) {
          statements.push(
            db.prepare(`DELETE FROM login_grants WHERE family IN (SELECT family FROM sessions WHERE user_id IN (${targetPlaceholders}))`).bind(...targetIds),
            db.prepare(`UPDATE sessions SET revoked_at = ? WHERE user_id IN (${targetPlaceholders}) AND revoked_at IS NULL`).bind(now, ...targetIds),
          );
        }
      } else {
        statements.push(
          db.prepare(`
            UPDATE users
            SET status = 'active', disabled_at = NULL, disabled_until = NULL, disabled_reason = '', updated_at = ?
            WHERE id IN (${targetPlaceholders})
            RETURNING id
          `).bind(now, ...targetIds),
        );
      }
    } else if (action === "revoke") {
      statements.push(
        db.prepare(`SELECT id FROM users WHERE id IN (${targetPlaceholders})`).bind(...targetIds),
        db.prepare(`DELETE FROM login_grants WHERE family IN (SELECT family FROM sessions WHERE user_id IN (${targetPlaceholders}))`).bind(...targetIds),
        db.prepare(`UPDATE sessions SET revoked_at = ? WHERE user_id IN (${targetPlaceholders}) AND revoked_at IS NULL`).bind(now, ...targetIds),
      );
    }
    const summary = action === "role"
      ? `role=${input.role}`
      : action === "disable"
        ? `disable (${batchUntil.value ? `until=${new Date(batchUntil.value).toISOString()}` : "permanent"})`
        : action;
    statements.push(auditInsert(db, {
      ...actorMeta(operator), action: "batch-" + action, resource: "users",
      targetId: `${targetIds.length} users`, summary,
    }, now));
    const [updated] = await db.batch(statements);
    return json({ ok: true, updated: updated.results.length });
  }

  const uidMatch = /^\/api\/admin\/users\/([\w-]+)\/uid$/.exec(url.pathname);
  if (uidMatch) {
    if (request.method !== "PATCH") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    if (!hasCapability(operator.role, "admin.users.roles")) return json({ error: adminErrors.forbidden }, 403);
    const [, id] = uidMatch;
    const target = await loadTarget(db, env, id);
    if (!target) return json({ error: "NOT_FOUND" }, 404);
    const outcome = input?.mode === "auto"
      ? await assignAutoUid(db, target, now)
      : await assignManualUid(db, target, input?.uid, now);
    if (!outcome.ok) {
      return json({ error: outcome.error, ...(outcome.holder && { holder: outcome.holder }) }, outcome.status);
    }
    if (outcome.changed) {
      await db.batch([
        auditInsert(db, {
          ...actorMeta(operator),
          action: "assign-uid",
          resource: "users",
          targetId: id,
          summary: `uid: ${outcome.previousUid ?? "none"} -> ${outcome.uid}`,
        }, now),
      ]);
    }
    return json({ ok: true, uid: outcome.uid, previousUid: outcome.previousUid });
  }

  const profileMatch = /^\/api\/admin\/users\/([\w-]+)\/profile$/.exec(url.pathname);
  if (profileMatch) {
    if (request.method !== "PATCH") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    if (!hasCapability(operator.role, "admin.users.roles")) return json({ error: adminErrors.forbidden }, 403);
    const [, id] = profileMatch;
    const target = await loadTarget(db, env, id);
    if (!target) return json({ error: "NOT_FOUND" }, 404);
    const validated = validateProfilePatch(input, { isOwner: target.role === "owner" });
    if (!validated.ok) return json({ error: validated.error }, 400);
    const { fields } = validated;
    const outcome = await updateUserProfile(db, target, fields, now, {
      extraStatements: [
        auditInsert(db, {
          ...actorMeta(operator),
          action: "update-profile",
          resource: "users",
          targetId: id,
          summary: Object.keys(fields).join(", "),
        }, now),
      ],
    });
    if (!outcome.ok) return json({ error: outcome.error }, outcome.status);
    const refreshed = await loadTarget(db, env, id);
    return json({ ok: true, user: serializeUserRow(env, operator, refreshed) });
  }

  const sessionMatch = /^\/api\/admin\/users\/([\w-]+)\/sessions(?:\/([\w-]+))?$/.exec(url.pathname);
  if (sessionMatch) {
    const [, id, family] = sessionMatch;
    const target = await loadTarget(db, env, id);
    if (!target) return json({ error: "NOT_FOUND" }, 404);
    if (id !== operator.id && !canManageUser(operator.role, target.role))
      return json({ error: adminErrors.forbidden }, 403);
    if (!family && request.method === "GET") {
      const [sessionsRes, oauthRes] = await db.batch([
        db.prepare(`SELECT family, device, created_at AS createdAt, expires_at AS expiresAt
          FROM sessions WHERE user_id = ? AND audience = 'website' AND revoked_at IS NULL AND expires_at > ?
          ORDER BY created_at DESC`).bind(id, now),
        db.prepare(`SELECT access_expires AS accessExpires, refresh_expires AS refreshExpires
          FROM oauth_credentials WHERE user_id = ? AND provider = 'github'`).bind(id),
      ]);
      const oauth = oauthRes.results[0];
      return json({
        user: serializeUserRow(env, operator, target),
        sessions: sessionsRes.results.map((item) => ({
          ...item, current: target.id === operator.id && item.family === operator.family,
        })),
        oauth: oauth ? { connected: true, accessExpires: oauth.accessExpires, refreshExpires: oauth.refreshExpires } : { connected: false },
      });
    }
    if (family && request.method === "DELETE") {
      if (id === operator.id && family === operator.family)
        return json({ error: adminErrors.selfAction }, 403);
      const [revoked] = await db.batch([
        db.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND family = ? AND revoked_at IS NULL RETURNING family")
          .bind(now, id, family),
        db.prepare("DELETE FROM login_grants WHERE family = ?").bind(family),
        auditInsert(db, {
          ...actorMeta(operator), action: "revoke-session", resource: "users",
          targetId: id, summary: `family=${family.slice(0, 12)}`,
        }, now),
      ]);
      return revoked.results.length ? json({ ok: true }) : json({ error: "NOT_FOUND" }, 404);
    }
    return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  }

  const match = /^\/api\/admin\/users\/([\w-]+)(\/revoke-sessions)?$/.exec(url.pathname);
  if (!match) return json({ error: "NOT_FOUND" }, 404);
  const [, id, revoke] = match;
  if (request.method !== (revoke ? "POST" : "PATCH"))
    return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  const target = await loadTarget(db, env, id);
  if (!target) return json({ error: "NOT_FOUND" }, 404);
  if (id === operator.id) return json({ error: adminErrors.selfAction }, 403);
  if (!canManageUser(operator.role, target.role)) return json({ error: adminErrors.forbidden }, 403);

  const { status, role } = input;
  const reasonCheck = status === "disabled"
    ? normalizeDisabledReason(input?.disabledReason)
    : { ok: true, value: "" };
  const untilCheck = status === "disabled"
    ? normalizeDisabledUntil(input?.disabledUntil, now)
    : { ok: true, value: null };
  const allowedRoles = assignableRolesFor(operator.role);
  if (!revoke && !untilCheck.ok) return json({ error: untilCheck.error }, 400);
  if (!revoke && (
    !reasonCheck.ok ||
    (status === undefined && role === undefined) ||
    (status !== undefined && !["active", "disabled"].includes(status)) ||
    (role !== undefined && !allowedRoles.includes(role))
  )) return json({ error: "INVALID_USER_UPDATE" }, 400);

  const nextCanRead = role !== undefined ? (hasCapability(role, "novel.read") ? 1 : 0) : null;
  const hasExplicitReason = status === "disabled" && input?.disabledReason !== undefined;
  const isPermanentDisable = status === "disabled" && untilCheck.value === null;
  const statements = [
    revoke
      ? db.prepare("SELECT id FROM users WHERE id = ?").bind(id)
      : db.prepare(`
          UPDATE users
          SET status = coalesce(?, status),
              disabled_at = CASE
                WHEN ? = 'disabled' THEN CASE WHEN status = 'disabled' AND disabled_at IS NOT NULL THEN disabled_at ELSE ? END
                WHEN ? = 'active' THEN NULL
                ELSE disabled_at
              END,
              disabled_until = CASE
                WHEN ? = 'disabled' THEN ?
                WHEN ? = 'active' THEN NULL
                ELSE disabled_until
              END,
              disabled_reason = CASE
                WHEN ? = 'disabled' THEN CASE WHEN ? = 1 THEN ? WHEN status != 'disabled' THEN '' ELSE disabled_reason END
                WHEN ? = 'active' THEN ''
                ELSE disabled_reason
              END,
              role = coalesce(?, role),
              can_read_novel = coalesce(?, can_read_novel),
              updated_at = ?
          WHERE id = ?
          RETURNING id
        `).bind(
          status ?? null,
          status ?? null,
          now,
          status ?? null,
          status ?? null,
          untilCheck.value,
          status ?? null,
          status ?? null,
          hasExplicitReason ? 1 : 0,
          reasonCheck.value,
          status ?? null,
          role ?? null,
          nextCanRead,
          now,
          id,
        ),
  ];
  if (revoke || isPermanentDisable) {
    statements.push(
      db.prepare("DELETE FROM login_grants WHERE family IN (SELECT family FROM sessions WHERE user_id = ?)").bind(id),
      db.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").bind(now, id),
    );
  }
  const action = revoke ? "revoke-sessions" : status !== undefined ? (status === "disabled" ? "disable" : "enable") : "role";
  const summary = revoke
    ? "all sessions"
    : [
        status !== undefined && `status=${status}`,
        status === "disabled" && (untilCheck.value ? `until=${new Date(untilCheck.value).toISOString()}` : "permanent"),
        role !== undefined && `role=${role}`,
      ].filter(Boolean).join(", ");
  statements.push(auditInsert(db, { ...actorMeta(operator), action, resource: "users", targetId: id, summary }, now));
  const [result] = await db.batch(statements);
  return result.results.length ? json({ ok: true }) : json({ error: "NOT_FOUND" }, 404);
}
