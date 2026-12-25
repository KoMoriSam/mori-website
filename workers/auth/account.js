import { adminErrors } from "../../shared/admin.js";
import { AVATAR_DAILY_UPLOAD_LIMIT, AVATAR_MAX_BYTES, avatarKeyFromUrl } from "../../shared/media.js";
import { hasCapability } from "../../shared/roles.js";
import {
  SELF_PROFILE_KEYS,
  USERNAME_COOLDOWN_DAYS,
  parseStoredProfileMeta,
  resolveDisplayName,
  usernameNextChangeAt,
  validateProfilePatch,
} from "../../shared/users.js";
import { handleAccountSecurity } from "./account-security.js";
import { findPendingOtpChallenge } from "./challenges.js";
import { getEmailDeliveryStatus } from "./email.js";
import { json } from "../lib/auth-http.js";
import { listUserPasskeys } from "./passkey.js";
import { updateUserProfile } from "./profile.js";
import { countAuthMethods, findSession, getMissingRequiredFields, listUserIdentities, needsBackupSecurity, resolveUserRole } from "./session.js";
import { handleAccountSync, loadUserSyncStateExport } from "./sync-state.js";

const SELF_USER_SELECT = `
  u.id, u.uid, u.name, u.nickname, u.username, u.username_updated_at AS usernameUpdatedAt,
  u.email, u.email_verified_at AS emailVerifiedAt,
  u.password_hash IS NOT NULL AS hasPassword,
  u.password_updated_at AS passwordUpdatedAt,
  u.is_owner AS isOwnerFlag,
  u.onboarding_dismissed_at AS onboardingDismissedAt,
  u.bio, u.website, u.location, u.locale, u.profile_meta AS profileMeta,
  u.avatar_url AS avatarUrl, u.avatar_source AS avatarSource, u.oauth_avatar_url AS oauthAvatarUrl,
  u.status, u.disabled_at AS disabledAt, u.disabled_until AS disabledUntil, u.disabled_reason AS disabledReason,
  u.role AS storedRole, u.can_read_novel AS canReadNovel,
  u.created_at AS createdAt, u.updated_at AS updatedAt, u.last_login_at AS lastLoginAt,
  i.login, i.provider_user_id AS providerUserId
`;

async function loadSelfUser(db, id) {
  return db
    .prepare(`
      SELECT ${SELF_USER_SELECT}
      FROM users u LEFT JOIN identities i ON i.user_id = u.id AND i.provider = 'github'
      WHERE u.id = ?
    `)
    .bind(id)
    .first();
}

function serializeSelfUser(env, row, now) {
  const role = resolveUserRole(env, row.providerUserId, row.storedRole, row.canReadNovel, row.isOwnerFlag, row.id);
  const usernameUpdatedAt = row.usernameUpdatedAt ?? null;
  const profileMeta = parseStoredProfileMeta(row.profileMeta);
  const githubAvatarUrl =
    row.login && /^[1-9]\d*$/.test(row.providerUserId || "")
      ? `https://avatars.githubusercontent.com/u/${row.providerUserId}`
      : "";
  return {
    id: row.id,
    uid: row.uid ?? null,
    name: row.name,
    nickname: row.nickname || null,
    username: row.username || null,
    usernameUpdatedAt,
    usernameNextChangeAt:
      role === "owner" ? null : usernameNextChangeAt({ usernameUpdatedAt }, now),
    displayName: resolveDisplayName(row),
    login: row.login || null,
    githubLinked: Boolean(row.login),
    githubAvatarUrl,
    email: row.email || null,
    emailVerifiedAt: row.emailVerifiedAt ?? null,
    emailPublic: profileMeta.emailPublic === true,
    hasPassword: Boolean(row.hasPassword),
    passwordUpdatedAt: row.passwordUpdatedAt ?? null,
    bio: row.bio || "",
    website: row.website || "",
    location: row.location || "",
    locale: row.locale || null,
    profileMeta,
    avatarUrl: row.avatarUrl || "",
    avatarSource: row.avatarSource || "oauth",
    hasOauthAvatar: Boolean(row.oauthAvatarUrl),
    status: row.status || "active",
    disabledAt: row.disabledAt ?? null,
    disabledUntil: row.disabledUntil ?? null,
    disabledReason: row.disabledReason || "",
    role,
    canReadNovel: hasCapability(role, "novel.read") ? 1 : 0,
    permissions: {
      canReadNovel: hasCapability(role, "novel.read"),
      canManageSite: hasCapability(role, "admin.access"),
    },
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    lastLoginAt: row.lastLoginAt,
  };
}

export async function handleAccount(env, request, token, input) {
  const session = await findSession(env, token, "website", { allowTempDisabled: true });
  if (!session) return json({ error: "LOGIN_REQUIRED" }, 401);
  const url = new URL(request.url);
  const db = env.AUTH_DB;
  const now = Date.now();

  if (url.pathname === "/api/account") {
    if (request.method !== "GET") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    const [userRes, sessionsRes, historyRes, oauthRes] = await db.batch([
      db
        .prepare(`
          SELECT ${SELF_USER_SELECT}
          FROM users u LEFT JOIN identities i ON i.user_id = u.id AND i.provider = 'github'
          WHERE u.id = ?
        `)
        .bind(session.id),
      db
        .prepare(`
          SELECT family, device, created_at AS createdAt, expires_at AS expiresAt
          FROM sessions
          WHERE user_id = ? AND audience = 'website' AND revoked_at IS NULL AND expires_at > ?
          ORDER BY created_at DESC
        `)
        .bind(session.id, now),
      db
        .prepare(`
          SELECT family, device, created_at AS createdAt, expires_at AS expiresAt, revoked_at AS revokedAt
          FROM sessions
          WHERE user_id = ? AND audience = 'website'
          ORDER BY created_at DESC
          LIMIT 10
        `)
        .bind(session.id),
      db
        .prepare(`
          SELECT access_expires AS accessExpires, refresh_expires AS refreshExpires
          FROM oauth_credentials
          WHERE user_id = ? AND provider = 'github'
        `)
        .bind(session.id),
    ]);
    const userRow = userRes.results[0];
    if (!userRow) return json({ error: "LOGIN_REQUIRED" }, 401);
    const passkeys = await listUserPasskeys(db, session.id);
    const identities = await listUserIdentities(env, session.id, now);
    const methods = await countAuthMethods(db, session.id);
    const oauth = oauthRes.results[0];
    const [emailStatus, pendingChange, pendingVerify] = await Promise.all([
      getEmailDeliveryStatus(env, now),
      findPendingOtpChallenge(env, { kind: "email_change", userId: session.id, now }),
      userRow.email && !userRow.emailVerifiedAt
        ? findPendingOtpChallenge(env, { kind: "email_verify", userId: session.id, now })
        : Promise.resolve(null),
    ]);
    const missingRequiredFields = getMissingRequiredFields(userRow);
    return json({
      user: serializeSelfUser(env, userRow, now),
      restriction: session.restriction,
      security: {
        hasPassword: Boolean(userRow.hasPassword),
        passwordUpdatedAt: userRow.passwordUpdatedAt ?? null,
        email: userRow.email || null,
        emailVerifiedAt: userRow.emailVerifiedAt ?? null,
        pendingEmail: pendingChange?.email || null,
        pendingEmailExpiresAt: pendingChange?.expiresAt || null,
        pendingVerifyExpiresAt: pendingVerify?.expiresAt || null,
        emailDeliveryMode: emailStatus.mode,
        emailDeliveryAvailable: emailStatus.available,
        emailQuotaPaused: emailStatus.quotaPaused,
        emailPausedUntil: emailStatus.pausedUntil,
        emailPauseReason: emailStatus.pauseReason,
        missingRequiredFields,
        needsOnboarding: missingRequiredFields.length > 0,
        needsBackupSecurity: needsBackupSecurity({ ...userRow, passkeyCount: passkeys.length }),
        authMethodCount: methods.total,
      },
      passkeys,
      identities,
      sessions: sessionsRes.results.map((item) => ({
        ...item,
        current: item.family === session.family,
      })),
      sessionHistory: historyRes.results.map((item) => ({
        device: item.device,
        createdAt: item.createdAt,
        expiresAt: item.expiresAt,
        revokedAt: item.revokedAt ?? null,
        current: item.family === session.family && !item.revokedAt && item.expiresAt > now,
        status: item.revokedAt ? "revoked" : item.expiresAt <= now ? "expired" : "active",
      })),
      oauth: oauth
        ? { connected: true, accessExpires: oauth.accessExpires, refreshExpires: oauth.refreshExpires }
        : { connected: false },
      limits: {
        usernameCooldownDays: USERNAME_COOLDOWN_DAYS,
        avatarMaxBytes: AVATAR_MAX_BYTES,
        avatarDailyLimit: AVATAR_DAILY_UPLOAD_LIMIT,
      },
    });
  }

  if (url.pathname === "/api/account/export") {
    if (request.method !== "GET") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    const [userRes, sessionsRes, oauthRes] = await db.batch([
      db
        .prepare(`
          SELECT ${SELF_USER_SELECT}
          FROM users u LEFT JOIN identities i ON i.user_id = u.id AND i.provider = 'github'
          WHERE u.id = ?
        `)
        .bind(session.id),
      db
        .prepare(`
          SELECT device, created_at AS createdAt, expires_at AS expiresAt
          FROM sessions
          WHERE user_id = ? AND audience = 'website' AND revoked_at IS NULL AND expires_at > ?
          ORDER BY created_at DESC
        `)
        .bind(session.id, now),
      db
        .prepare(`
          SELECT access_expires AS accessExpires, refresh_expires AS refreshExpires
          FROM oauth_credentials
          WHERE user_id = ? AND provider = 'github'
        `)
        .bind(session.id),
    ]);
    const userRow = userRes.results[0];
    if (!userRow) return json({ error: "LOGIN_REQUIRED" }, 401);
    const passkeys = await listUserPasskeys(db, session.id);
    const identities = await listUserIdentities(env, session.id, now);
    const syncState = await loadUserSyncStateExport(env, session.id, now);
    const serialized = serializeSelfUser(env, userRow, now);
    const slug = (serialized.username || serialized.login || (serialized.uid != null ? `uid-${serialized.uid}` : "account"))
      .replace(/[^a-zA-Z0-9_-]/g, "");
    const dateStamp = new Date(now).toISOString().slice(0, 10);
    const oauth = oauthRes.results[0];
    return json(
      {
        exportedAt: new Date(now).toISOString(),
        account: serialized,
        syncState,
        oauth: { connected: Boolean(oauth) },
        identities: identities.filter((item) => item.linked).map(({ provider, login }) => ({ provider, login })),
        passkeys: passkeys.map(({ name, deviceType, createdAt, lastUsedAt }) => ({
          name,
          deviceType,
          createdAt,
          lastUsedAt,
        })),
        activeSessions: sessionsRes.results,
      },
      200,
      {
        "Content-Disposition": `attachment; filename="mori-account-${slug}-${dateStamp}.json"`,
      },
    );
  }

  if (url.pathname === "/api/account/sessions/revoke-others") {
    if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    const [revoked] = await db.batch([
      db
        .prepare(`
          UPDATE sessions SET revoked_at = ?
          WHERE user_id = ? AND family != ? AND revoked_at IS NULL
          RETURNING family
        `)
        .bind(now, session.id, session.family),
      db
        .prepare(`
          DELETE FROM login_grants
          WHERE family IN (SELECT family FROM sessions WHERE user_id = ? AND family != ?)
        `)
        .bind(session.id, session.family),
    ]);
    const revokedCount = new Set(revoked.results.map((row) => row.family)).size;
    return json({ ok: true, revokedCount });
  }

  const sessionMatch = /^\/api\/account\/sessions\/([\w-]+)$/.exec(url.pathname);
  if (sessionMatch) {
    if (request.method !== "DELETE") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    const [, family] = sessionMatch;
    if (family === session.family) return json({ error: adminErrors.selfAction }, 403);
    const [revoked] = await db.batch([
      db
        .prepare(`
          UPDATE sessions SET revoked_at = ?
          WHERE user_id = ? AND family = ? AND revoked_at IS NULL
          RETURNING family
        `)
        .bind(now, session.id, family),
      db
        .prepare(`
          DELETE FROM login_grants
          WHERE family = ? AND EXISTS (SELECT 1 FROM sessions WHERE user_id = ? AND family = ?)
        `)
        .bind(family, session.id, family),
    ]);
    return revoked.results.length ? json({ ok: true }) : json({ error: "NOT_FOUND" }, 404);
  }

  if (session.restriction) {
    return json({ error: "ACCOUNT_DISABLED", ...session.restriction }, 403);
  }

  if (url.pathname === "/api/account/sync") {
    return handleAccountSync(env, request, session, input, now);
  }

  if (url.pathname === "/api/account/profile") {
    if (request.method !== "PATCH") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    const validated = validateProfilePatch(input, {
      isOwner: session.isOwner,
      allowedKeys: SELF_PROFILE_KEYS,
    });
    if (!validated.ok) return json({ error: validated.error }, 400);
    const target = await loadSelfUser(db, session.id);
    if (!target) return json({ error: "LOGIN_REQUIRED" }, 401);
    // All users must add or change login email through /api/account/email/change with OTP verification.
    if (Object.hasOwn(validated.fields, "email")) {
      const nextEmail = validated.fields.email || null;
      if ((nextEmail || "").toLowerCase() !== (target.email || "").toLowerCase()) {
        return json({ error: "EMAIL_CHANGE_REQUIRES_SECURITY" }, 400);
      }
      delete validated.fields.email;
    }
    // Once a user has a username, it cannot be cleared back to empty (cooldown still takes precedence).
    if (
      target.username &&
      Object.hasOwn(validated.fields, "username") &&
      !validated.fields.username
    ) {
      if (!session.isOwner) {
        const nextAvailableAt = usernameNextChangeAt(target, now);
        if (nextAvailableAt) {
          return json({ error: "USERNAME_COOLDOWN", nextAvailableAt }, 429);
        }
      }
      return json({ error: "INVALID_USERNAME" }, 400);
    }
    const outcome = await updateUserProfile(db, target, validated.fields, now, {
      enforceUsernameCooldown: !session.isOwner,
      recordUsernameCooldown: !session.isOwner,
    });
    if (!outcome.ok) {
      return json(
        {
          error: outcome.error,
          ...(outcome.nextAvailableAt && { nextAvailableAt: outcome.nextAvailableAt }),
        },
        outcome.status,
      );
    }
    const refreshed = await loadSelfUser(db, session.id);
    return json({ ok: true, user: serializeSelfUser(env, refreshed, now) });
  }

  const securityResponse = await handleAccountSecurity(env, request, session, url, input);
  if (securityResponse) return securityResponse;

  return json({ error: "NOT_FOUND" }, 404);
}

export async function setUserAvatar(env, token, url) {
  const session = await findSession(env, token, "website", { allowTempDisabled: true });
  if (!session) return null;
  if (session.restriction) return { ok: false, status: 403, error: "ACCOUNT_DISABLED", ...session.restriction };
  if (!avatarKeyFromUrl(url)) return { ok: false, error: "INVALID_AVATAR_URL" };
  const now = Date.now();
  await env.AUTH_DB
    .prepare("UPDATE users SET avatar_url = ?, avatar_source = 'custom', updated_at = ? WHERE id = ?")
    .bind(url, now, session.id)
    .run();
  return {
    ok: true,
    userId: session.id,
    avatarUrl: url,
    previousAvatarUrl: session.avatarUrl || "",
    avatarSource: "custom",
  };
}

export async function resetUserAvatar(env, token) {
  const session = await findSession(env, token, "website", { allowTempDisabled: true });
  if (!session) return null;
  if (session.restriction) return { ok: false, status: 403, error: "ACCOUNT_DISABLED", ...session.restriction };
  const now = Date.now();
  await env.AUTH_DB
    .prepare("UPDATE users SET avatar_url = '', oauth_avatar_url = '', avatar_source = 'oauth', updated_at = ? WHERE id = ?")
    .bind(now, session.id)
    .run();
  return {
    ok: true,
    userId: session.id,
    avatarUrl: "",
    previousAvatarUrl: session.avatarUrl || "",
    avatarSource: "oauth",
  };
}

export async function deleteAccount(env, token, input) {
  const session = await findSession(env, token, "website", { allowTempDisabled: true });
  if (!session) return { ok: false, status: 401, error: "LOGIN_REQUIRED" };
  if (session.restriction) {
    return { ok: false, status: 403, error: "ACCOUNT_DISABLED", ...session.restriction };
  }
  if (session.isOwner) return { ok: false, status: 403, error: "OWNER_CANNOT_DELETE" };

  const expected = (
    session.username ||
    session.login ||
    session.email ||
    (session.uid != null ? String(session.uid) : "")
  ).trim().toLowerCase();
  const provided = typeof input?.confirm === "string"
    ? input.confirm.trim().replace(/^@+/, "").toLowerCase()
    : "";
  if (!expected || provided !== expected) {
    return { ok: false, status: 400, error: "CONFIRMATION_MISMATCH" };
  }

  const db = env.AUTH_DB;
  await db.batch([
    db.prepare("DELETE FROM login_grants WHERE family IN (SELECT family FROM sessions WHERE user_id = ?)").bind(session.id),
    db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(session.id),
    db.prepare("DELETE FROM auth_challenges WHERE user_id = ?").bind(session.id),
    db.prepare("DELETE FROM passkeys WHERE user_id = ?").bind(session.id),
    db.prepare("DELETE FROM oauth_credentials WHERE user_id = ?").bind(session.id),
    db.prepare("DELETE FROM comment_requests WHERE user_id = ?").bind(session.id),
    db.prepare("DELETE FROM user_sync_state WHERE user_id = ?").bind(session.id),
    db.prepare("DELETE FROM identities WHERE user_id = ?").bind(session.id),
    db.prepare("DELETE FROM users WHERE id = ?").bind(session.id),
  ]);

  return {
    ok: true,
    userId: session.id,
    previousAvatarUrl: session.avatarUrl || "",
  };
}
