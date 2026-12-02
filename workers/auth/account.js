import { adminErrors } from "../../shared/admin.js";
import { AVATAR_DAILY_UPLOAD_LIMIT, AVATAR_MAX_BYTES, avatarKeyFromUrl } from "../../shared/media.js";
import { hasCapability } from "../../shared/roles.js";
import {
  SELF_PROFILE_KEYS,
  USERNAME_COOLDOWN_DAYS,
  normalizeBio,
  normalizeLocation,
  normalizeNickname,
  normalizeWebsite,
  parseStoredProfileMeta,
  resolveDisplayName,
  usernameNextChangeAt,
  validateProfilePatch,
} from "../../shared/users.js";
import { normalizeGithubImageUrl } from "../lib/http.js";
import { userGithubProfile } from "./github.js";
import { json } from "./http.js";
import { updateUserProfile } from "./profile.js";
import { findSession, resolveUserRole } from "./session.js";

const SELF_USER_SELECT = `
  u.id, u.uid, u.name, u.nickname, u.username, u.username_updated_at AS usernameUpdatedAt,
  u.email, u.email_verified_at AS emailVerifiedAt,
  u.bio, u.website, u.location, u.locale, u.profile_meta AS profileMeta,
  u.avatar_url AS avatarUrl, u.avatar_source AS avatarSource, u.oauth_avatar_url AS oauthAvatarUrl,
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
  const role = resolveUserRole(env, row.providerUserId, row.storedRole, row.canReadNovel);
  const usernameUpdatedAt = row.usernameUpdatedAt ?? null;
  return {
    id: row.id,
    uid: row.uid ?? null,
    name: row.name,
    nickname: row.nickname || null,
    username: row.username || null,
    usernameUpdatedAt,
    usernameNextChangeAt: usernameNextChangeAt({ usernameUpdatedAt }, now),
    displayName: resolveDisplayName(row),
    login: row.login || null,
    email: row.email || null,
    emailVerifiedAt: row.emailVerifiedAt ?? null,
    bio: row.bio || "",
    website: row.website || "",
    location: row.location || "",
    locale: row.locale || null,
    profileMeta: parseStoredProfileMeta(row.profileMeta),
    avatarUrl: row.avatarUrl || "",
    avatarSource: row.avatarSource || "oauth",
    hasOauthAvatar: Boolean(row.oauthAvatarUrl),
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
  const session = await findSession(env, token);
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
    const oauth = oauthRes.results[0];
    return json({
      user: serializeSelfUser(env, userRow, now),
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
    const serialized = serializeSelfUser(env, userRow, now);
    const slug = (serialized.username || serialized.login || (serialized.uid != null ? `uid-${serialized.uid}` : "account"))
      .replace(/[^a-zA-Z0-9_-]/g, "");
    const dateStamp = new Date(now).toISOString().slice(0, 10);
    const oauth = oauthRes.results[0];
    return json(
      {
        exportedAt: new Date(now).toISOString(),
        account: serialized,
        oauth: { connected: Boolean(oauth) },
        activeSessions: sessionsRes.results,
      },
      200,
      {
        "Content-Disposition": `attachment; filename="mori-account-${slug}-${dateStamp}.json"`,
      },
    );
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
    const outcome = await updateUserProfile(db, target, validated.fields, now, {
      enforceUsernameCooldown: true,
      recordUsernameCooldown: true,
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

  if (url.pathname === "/api/account/profile/sync-github") {
    if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    const github = await userGithubProfile(env, session.id);
    if (!github.data) {
      return json(
        { error: github.error || "GITHUB_REAUTHORIZE" },
        github.status || 409,
      );
    }
    const rawBlog = typeof github.data.blog === "string" ? github.data.blog.trim() : "";
    const candidateWebsite =
      rawBlog && !/^https?:\/\//i.test(rawBlog) ? `https://${rawBlog}` : rawBlog;
    const website = candidateWebsite ? normalizeWebsite(candidateWebsite) : { ok: true, value: "" };
    const nickname = normalizeNickname(github.data.name ?? null);
    const bio = normalizeBio(github.data.bio ?? "");
    const location = normalizeLocation(github.data.location ?? "");
    return json({
      ok: true,
      profile: {
        nickname: nickname.ok ? nickname.value || "" : "",
        bio: bio.ok ? bio.value : "",
        website: website.ok ? website.value : "",
        location: location.ok ? location.value : "",
      },
    });
  }

  if (url.pathname === "/api/account/oauth/github") {
    if (request.method !== "DELETE") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    await db
      .prepare("DELETE FROM oauth_credentials WHERE user_id = ? AND provider = 'github'")
      .bind(session.id)
      .run();
    return json({ ok: true });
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

  return json({ error: "NOT_FOUND" }, 404);
}

export async function setUserAvatar(env, token, url) {
  const session = await findSession(env, token);
  if (!session) return null;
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
  const session = await findSession(env, token);
  if (!session) return null;
  const now = Date.now();
  const nextUrl = session.oauthAvatarUrl || "";
  await env.AUTH_DB
    .prepare("UPDATE users SET avatar_url = ?, avatar_source = 'oauth', updated_at = ? WHERE id = ?")
    .bind(nextUrl, now, session.id)
    .run();
  return {
    ok: true,
    userId: session.id,
    avatarUrl: nextUrl,
    previousAvatarUrl: session.avatarUrl || "",
    avatarSource: "oauth",
  };
}

export async function syncGithubAvatar(env, token) {
  const session = await findSession(env, token);
  if (!session) return { ok: false, status: 401, error: "LOGIN_REQUIRED" };
  const now = Date.now();
  const github = await userGithubProfile(env, session.id);

  if (!github.data) {
    if (env.MORI_ENV === "local" && session.oauthAvatarUrl) {
      await env.AUTH_DB
        .prepare("UPDATE users SET avatar_url = ?, avatar_source = 'oauth', updated_at = ? WHERE id = ?")
        .bind(session.oauthAvatarUrl, now, session.id)
        .run();
      return {
        ok: true,
        userId: session.id,
        avatarUrl: session.oauthAvatarUrl,
        previousAvatarUrl: session.avatarUrl || "",
        avatarSource: "oauth",
        login: session.login || null,
        name: session.name,
      };
    }
    return {
      ok: false,
      status: github.status || 409,
      error: github.error || "GITHUB_REAUTHORIZE",
    };
  }

  const avatarUrl = normalizeGithubImageUrl(github.data.avatar_url);
  if (!avatarUrl) return { ok: false, status: 502, error: "GITHUB_UNAVAILABLE" };
  const login = typeof github.data.login === "string" && github.data.login.trim()
    ? github.data.login.trim().slice(0, 120)
    : session.login;
  const name = String(github.data.name || login || session.name).slice(0, 160);

  const statements = [
    env.AUTH_DB
      .prepare(`
        UPDATE users
        SET avatar_url = ?, oauth_avatar_url = ?, avatar_source = 'oauth', name = ?, updated_at = ?
        WHERE id = ?
      `)
      .bind(avatarUrl, avatarUrl, name, now, session.id),
  ];
  if (login) {
    statements.push(
      env.AUTH_DB
        .prepare("UPDATE identities SET login = ? WHERE provider = 'github' AND user_id = ?")
        .bind(login, session.id),
    );
  }
  await env.AUTH_DB.batch(statements);

  return {
    ok: true,
    userId: session.id,
    avatarUrl,
    previousAvatarUrl: session.avatarUrl || "",
    avatarSource: "oauth",
    login: login || null,
    name,
  };
}

export async function deleteAccount(env, token, input) {
  const session = await findSession(env, token);
  if (!session) return { ok: false, status: 401, error: "LOGIN_REQUIRED" };
  if (session.isOwner) return { ok: false, status: 403, error: "OWNER_CANNOT_DELETE" };

  const expected = (session.username || session.login || "").trim().toLowerCase();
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
    db.prepare("DELETE FROM oauth_credentials WHERE user_id = ?").bind(session.id),
    db.prepare("DELETE FROM comment_requests WHERE user_id = ?").bind(session.id),
    db.prepare("DELETE FROM identities WHERE user_id = ?").bind(session.id),
    db.prepare("DELETE FROM users WHERE id = ?").bind(session.id),
  ]);

  return {
    ok: true,
    userId: session.id,
    previousAvatarUrl: session.avatarUrl || "",
  };
}
