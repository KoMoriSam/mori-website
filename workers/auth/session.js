import { capabilitiesForRole, hasCapability, normalizeStoredRole } from "../../shared/roles.js";
import { OWNER_UID, parseStoredProfileMeta, resolveDisplayName } from "../../shared/users.js";
import { hash, randomToken } from "./crypto.js";
import { opaque, returnPath } from "./http.js";

export const SESSION_SECONDS = 30 * 86400;
export const GRANT_SECONDS = 60;

export function ownerIdentityIds(env) {
  if (env.MORI_ENV === "local" && env.MORI_ADMIN_GITHUB_IDS === "local-admin") {
    return ["local-admin"];
  }
  return (env.MORI_ADMIN_GITHUB_IDS || "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => /^[1-9]\d*$/.test(id));
}

export function isAdminIdentity(env, providerUserId) {
  if (providerUserId === "local-admin")
    return env.MORI_ENV === "local" && env.MORI_ADMIN_GITHUB_IDS === providerUserId;
  return /^[1-9]\d*$/.test(providerUserId || "") &&
    (env.MORI_ADMIN_GITHUB_IDS || "").split(",").some((id) => id.trim() === providerUserId);
}

export function resolveUserRole(env, providerUserId, storedRole, canReadNovel = 1) {
  if (isAdminIdentity(env, providerUserId)) return "owner";
  return normalizeStoredRole(storedRole, canReadNovel ? "member" : "user");
}

export async function findSession(env, token, audience = "website") {
  if (!opaque(token)) return null;
  const session = await env.AUTH_DB.prepare(`
    SELECT s.family, s.expires_at, u.id, u.uid, u.name, u.nickname, u.username,
      u.username_updated_at AS usernameUpdatedAt,
      u.avatar_url AS avatarUrl, u.avatar_source AS avatarSource, u.oauth_avatar_url AS oauthAvatarUrl,
      u.bio, u.website, u.location, u.locale, u.profile_meta AS profileMeta,
      u.created_at AS createdAt, u.role AS storedRole, u.can_read_novel AS canReadNovel,
      i.login, i.provider_user_id AS providerUserId
    FROM sessions s JOIN users u ON u.id = s.user_id
    LEFT JOIN identities i ON i.user_id = u.id AND i.provider = 'github'
    WHERE s.hash = ? AND s.audience = ? AND s.revoked_at IS NULL
      AND s.expires_at > ? AND u.status = 'active'
  `).bind(await hash(token), audience, Date.now()).first();
  if (!session) return null;
  if (session.uid == null && session.providerUserId && session.providerUserId === ownerIdentityIds(env)[0]) {
    const claimed = await env.AUTH_DB.prepare(`
      UPDATE users
      SET uid = ?, updated_at = CASE WHEN updated_at = 0 THEN created_at ELSE updated_at END
      WHERE id = ? AND uid IS NULL
        AND NOT EXISTS (SELECT 1 FROM users WHERE uid = ?)
      RETURNING uid
    `).bind(OWNER_UID, session.id, OWNER_UID).first();
    if (claimed?.uid) session.uid = claimed.uid;
  }
  const role = resolveUserRole(env, session.providerUserId, session.storedRole, session.canReadNovel);
  const capabilities = capabilitiesForRole(role);
  return {
    ...session,
    role,
    capabilities,
    canReadNovel: hasCapability(role, "novel.read") ? 1 : 0,
    isAdmin: hasCapability(role, "admin.access"),
    isOwner: role === "owner",
  };
}

export function profile(session) {
  const meta = parseStoredProfileMeta(session.profileMeta);
  return {
    id: session.id,
    uid: session.uid ?? null,
    login: session.login,
    username: session.username || null,
    nickname: session.nickname || null,
    name: resolveDisplayName(session),
    githubName: session.name,
    avatarUrl: session.avatarUrl,
    avatarSource: session.avatarSource || "oauth",
    bio: session.bio || "",
    website: session.website || "",
    location: session.location || "",
    locale: session.locale || null,
    preferences: meta.preferences,
    createdAt: session.createdAt,
    expiresAt: session.expires_at,
  };
}

export async function revokeFamily(env, session) {
  if (!session) return;
  await env.AUTH_DB.batch([
    env.AUTH_DB.prepare("UPDATE sessions SET revoked_at = ? WHERE family = ? AND revoked_at IS NULL")
      .bind(Date.now(), session.family),
    env.AUTH_DB.prepare("DELETE FROM login_grants WHERE family = ?").bind(session.family),
  ]);
}

export async function issueGrant(env, family, transaction, challenge, target) {
  const token = randomToken();
  await env.AUTH_DB.prepare(`
    INSERT INTO login_grants (hash, transaction_hash, website_challenge, family, return_to, audience, expires_at)
    VALUES (?, ?, ?, ?, ?, 'website', ?)
  `).bind(await hash(token), transaction, challenge, family, returnPath(target), Date.now() + GRANT_SECONDS * 1000).run();
  return token;
}

export async function redeemGrant(env, grant, browser, device, previous) {
  if (!opaque(grant) || !opaque(browser)) return null;
  const db = env.AUTH_DB;
  const now = Date.now();
  const match = await db.prepare(`
    DELETE FROM login_grants
    WHERE hash = ? AND website_challenge = ? AND audience = 'website' AND expires_at > ?
    RETURNING family, return_to
  `).bind(await hash(grant), await hash(browser), now).first();
  if (!match) return null;

  const token = randomToken();
  const result = await db.prepare(`
    INSERT INTO sessions (hash, user_id, family, audience, device, created_at, expires_at)
    SELECT ?, s.user_id, s.family, 'website', ?, ?, s.expires_at
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.family = ? AND s.audience = 'auth' AND s.revoked_at IS NULL
      AND s.expires_at > ? AND u.status = 'active'
    RETURNING expires_at
  `).bind(await hash(token), String(device || "").slice(0, 200), now, match.family, now).first();
  if (!result) return null;

  const old = await findSession(env, previous);
  if (old && old.family !== match.family) await revokeFamily(env, old);
  else if (old) {
    await db.prepare("UPDATE sessions SET revoked_at = ? WHERE hash = ?")
      .bind(now, await hash(previous)).run();
  }
  return { token, returnTo: match.return_to, maxAge: Math.floor((result.expires_at - now) / 1000) };
}
