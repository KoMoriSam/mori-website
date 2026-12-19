import { AUTH_PROVIDERS } from "../../shared/auth-providers.js";
import { capabilitiesForRole, hasCapability, normalizeStoredRole } from "../../shared/roles.js";
import {
  OWNER_UID,
  isDisableExpired,
  isTemporarilyDisabled,
  parseStoredProfileMeta,
  resolveDisplayName,
} from "../../shared/users.js";
import { hash, randomToken } from "../lib/crypto.js";
import { MAX_CENTER_ACCOUNTS, MAX_FLOW_TOKENS, centerCookie, opaque, readCenterTokens, returnPath, siteOrigin } from "../lib/auth-http.js";
import { isProviderConfigured } from "./providers.js";

export const SESSION_SECONDS = 30 * 86400;
const GRANT_SECONDS = 60;

const SESSION_SELECT_COLUMNS = `
  s.family, s.expires_at, u.id, u.uid, u.name, u.nickname, u.username,
  u.username_updated_at AS usernameUpdatedAt,
  u.email, u.email_verified_at AS emailVerifiedAt,
  u.password_hash IS NOT NULL AS hasPassword,
  u.password_updated_at AS passwordUpdatedAt,
  u.is_owner AS isOwnerFlag,
  u.onboarding_dismissed_at AS onboardingDismissedAt,
  (SELECT count(*) FROM passkeys p WHERE p.user_id = u.id) AS passkeyCount,
  u.avatar_url AS avatarUrl, u.avatar_source AS avatarSource, u.oauth_avatar_url AS oauthAvatarUrl,
  u.bio, u.website, u.location, u.locale, u.profile_meta AS profileMeta,
  u.status, u.disabled_at AS disabledAt, u.disabled_until AS disabledUntil, u.disabled_reason AS disabledReason,
  u.created_at AS createdAt, u.role AS storedRole, u.can_read_novel AS canReadNovel,
  i.login, i.provider_user_id AS providerUserId
`;

export async function releaseExpiredUserDisable(db, userId, now = Date.now()) {
  if (!userId) return false;
  const released = await db.prepare(`
    UPDATE users
    SET status = 'active', disabled_at = NULL, disabled_until = NULL, disabled_reason = '', updated_at = ?
    WHERE id = ? AND status = 'disabled' AND disabled_until IS NOT NULL AND disabled_until <= ?
    RETURNING id
  `).bind(now, userId, now).first();
  return Boolean(released);
}

export async function releaseAllExpiredDisables(db, now = Date.now()) {
  const result = await db.prepare(`
    UPDATE users
    SET status = 'active', disabled_at = NULL, disabled_until = NULL, disabled_reason = '', updated_at = ?
    WHERE status = 'disabled' AND disabled_until IS NOT NULL AND disabled_until <= ?
    RETURNING id
  `).bind(now, now).all();
  return result?.results?.length || 0;
}

function buildRestriction(row) {
  return {
    disabledAt: row.disabledAt ?? null,
    disabledUntil: row.disabledUntil ?? null,
    disabledReason: row.disabledReason || "",
  };
}

export function ownerIdentityIds(env) {
  if (env.MORI_ENV === "local" && env.MORI_ADMIN_GITHUB_IDS === "local-admin") {
    return ["local-admin"];
  }
  return (env.MORI_ADMIN_GITHUB_IDS || "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => /^[1-9]\d*$/.test(id));
}

export function ownerUserIds(env) {
  return (env.MORI_OWNER_USER_IDS || "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => /^[\w-]+$/.test(id));
}

export function isAdminIdentity(env, providerUserId) {
  if (providerUserId === "local-admin") {
    return env.MORI_ENV === "local" && env.MORI_ADMIN_GITHUB_IDS === providerUserId;
  }
  return /^[1-9]\d*$/.test(providerUserId || "") &&
    (env.MORI_ADMIN_GITHUB_IDS || "").split(",").some((id) => id.trim() === providerUserId);
}

export function resolveUserRole(env, providerUserId, storedRole, canReadNovel = 1, isOwnerFlag = 0, userId = null) {
  if (Number(isOwnerFlag) === 1 || isAdminIdentity(env, providerUserId) || (userId && ownerUserIds(env).includes(userId))) {
    return "owner";
  }
  return normalizeStoredRole(storedRole, canReadNovel ? "member" : "user");
}

async function hydrateSessionRow(env, row, now = Date.now()) {
  const { sessionHash: _ignored, ...session } = row;
  if (isDisableExpired(session, now)) {
    await releaseExpiredUserDisable(env.AUTH_DB, session.id, now);
    session.status = "active";
    session.disabledAt = null;
    session.disabledUntil = null;
    session.disabledReason = "";
  }
  const temporarilyDisabled = isTemporarilyDisabled(session, now);
  const matchedOwnerIdentity = isAdminIdentity(env, session.providerUserId);
  if (!temporarilyDisabled && matchedOwnerIdentity && !session.isOwnerFlag) {
    await env.AUTH_DB.prepare("UPDATE users SET is_owner = 1 WHERE id = ?").bind(session.id).run();
    session.isOwnerFlag = 1;
  }
  if (!temporarilyDisabled && session.uid == null && session.providerUserId && session.providerUserId === ownerIdentityIds(env)[0]) {
    const claimed = await env.AUTH_DB.prepare(`
      UPDATE users
      SET uid = ?, updated_at = CASE WHEN updated_at = 0 THEN created_at ELSE updated_at END
      WHERE id = ? AND uid IS NULL
        AND NOT EXISTS (SELECT 1 FROM users WHERE uid = ?)
      RETURNING uid
    `).bind(OWNER_UID, session.id, OWNER_UID).first();
    if (claimed?.uid) session.uid = claimed.uid;
  }

  const resolvedRole = resolveUserRole(
    env,
    session.providerUserId,
    session.storedRole,
    session.canReadNovel,
    session.isOwnerFlag,
    session.id,
  );
  const role = temporarilyDisabled ? "user" : resolvedRole;
  const capabilities = temporarilyDisabled ? [] : capabilitiesForRole(role);
  const primaryIdentityId = ownerIdentityIds(env)[0];
  return {
    ...session,
    hasPassword: Boolean(session.hasPassword),
    passkeyCount: Number(session.passkeyCount || 0),
    role,
    capabilities,
    canReadNovel: !temporarilyDisabled && hasCapability(role, "novel.read") ? 1 : 0,
    isAdmin: !temporarilyDisabled && hasCapability(role, "admin.access"),
    isOwner: !temporarilyDisabled && role === "owner",
    isPrimaryOwner: !temporarilyDisabled && role === "owner" && (session.uid === OWNER_UID ||
      (primaryIdentityId ? session.providerUserId === primaryIdentityId : session.id === ownerUserIds(env)[0])),
    restriction: temporarilyDisabled ? buildRestriction(session) : null,
  };
}

export async function findSession(env, token, audience = "website", { allowTempDisabled = false } = {}) {
  if (!opaque(token)) return null;
  const now = Date.now();
  const session = await env.AUTH_DB.prepare(`
    SELECT ${SESSION_SELECT_COLUMNS}
    FROM sessions s JOIN users u ON u.id = s.user_id
    LEFT JOIN identities i ON i.user_id = u.id AND i.provider = 'github'
    WHERE s.hash = ? AND s.audience = ? AND s.revoked_at IS NULL
      AND s.expires_at > ? AND (u.status = 'active' OR u.disabled_until IS NOT NULL)
  `).bind(await hash(token), audience, now).first();
  if (!session) return null;
  const hydrated = await hydrateSessionRow(env, session, now);
  if (!allowTempDisabled && hydrated.restriction) return null;
  return hydrated;
}

export function serializeDisabledAccount(env, row, { absoluteAvatar = true } = {}) {
  if (!row) return null;
  const rawAvatar = row.avatarUrl || "";
  const avatarUrl = rawAvatar && absoluteAvatar && rawAvatar.startsWith("/")
    ? `${siteOrigin(env)}${rawAvatar}`
    : rawAvatar;
  return {
    uid: row.uid ?? null,
    displayName: resolveDisplayName(row),
    username: row.username || null,
    login: row.login || null,
    email: row.email || null,
    avatarUrl,
  };
}

export async function findDisabledSession(env, token, audience = "website") {
  if (!opaque(token)) return null;
  const now = Date.now();
  const row = await env.AUTH_DB.prepare(`
    SELECT u.id, u.status, u.disabled_at AS disabledAt, u.disabled_until AS disabledUntil,
      u.disabled_reason AS disabledReason,
      u.uid, u.name, u.nickname, u.username, u.email, u.avatar_url AS avatarUrl,
      i.login
    FROM sessions s JOIN users u ON u.id = s.user_id
    LEFT JOIN identities i ON i.user_id = u.id AND i.provider = 'github'
    WHERE s.hash = ? AND s.audience = ? AND s.expires_at > ? AND u.status = 'disabled'
  `).bind(await hash(token), audience, now).first();
  if (!row) return null;
  if (isDisableExpired(row, now)) {
    await releaseExpiredUserDisable(env.AUTH_DB, row.id, now);
    return null;
  }
  return {
    disabledAt: row.disabledAt ?? null,
    disabledUntil: row.disabledUntil ?? null,
    disabledReason: row.disabledReason || "",
    account: serializeDisabledAccount(env, row, { absoluteAvatar: audience === "auth" }),
  };
}

export async function resolveCenterVault(env, request) {
  const parsed = readCenterTokens(request);
  if (!parsed.tokens.length) {
    return { active: null, activeToken: null, entries: [], dirty: parsed.dirty, disabledNotice: null };
  }
  const now = Date.now();
  const hashes = await Promise.all(parsed.tokens.map(hash));
  const placeholders = hashes.map(() => "?").join(", ");
  const result = await env.AUTH_DB.prepare(`
    SELECT s.hash AS sessionHash, ${SESSION_SELECT_COLUMNS}
    FROM sessions s JOIN users u ON u.id = s.user_id
    LEFT JOIN identities i ON i.user_id = u.id AND i.provider = 'github'
    WHERE s.hash IN (${placeholders}) AND s.audience = 'auth' AND s.revoked_at IS NULL
      AND s.expires_at > ? AND (u.status = 'active' OR u.disabled_until IS NOT NULL)
  `).bind(...hashes, now).all();

  const byHash = new Map((result.results || []).map((row) => [row.sessionHash, row]));
  const seenUsers = new Set();
  const entries = [];
  let dirty = parsed.dirty;

  for (let index = 0; index < parsed.tokens.length; index++) {
    const token = parsed.tokens[index];
    const row = byHash.get(hashes[index]);
    if (!row || seenUsers.has(row.id)) {
      dirty = true;
      continue;
    }
    seenUsers.add(row.id);
    entries.push({ token, session: await hydrateSessionRow(env, row, now) });
  }

  const activeEntry = parsed.activeToken
    ? entries.find((entry) => entry.token === parsed.activeToken) || null
    : null;
  let disabledNotice = null;
  if (parsed.activeToken && !activeEntry) {
    dirty = true;
    disabledNotice = await findDisabledSession(env, parsed.activeToken, "auth");
  }

  return {
    active: activeEntry?.session || null,
    activeToken: activeEntry?.token || null,
    entries,
    dirty,
    disabledNotice,
  };
}

export async function upsertCenterVault(
  env,
  request,
  newToken,
  userId,
  { maxAge = SESSION_SECONDS } = {},
) {
  const vault = await resolveCenterVault(env, request);
  const sameUser = [];
  const others = [];
  for (const entry of vault.entries) {
    if (entry.session.id !== userId) others.push(entry);
    else if (entry.token !== newToken) sameUser.push(entry);
  }
  const keptOthers = others.slice(0, MAX_CENTER_ACCOUNTS - 1);
  const evicted = others.slice(MAX_CENTER_ACCOUNTS - 1);
  for (const entry of [...sameUser, ...evicted]) {
    await revokeFamily(env, entry.session);
  }
  const tokens = [newToken, ...keptOthers.map((entry) => entry.token)];
  return {
    cookie: centerCookie(tokens, { hasActive: true, maxAge }),
    tokens,
    vault,
  };
}

export const getMissingRequiredFields = (user) => user?.username ? [] : ["username"];

export const needsBackupSecurity = ({ email, emailVerifiedAt, hasPassword, passkeyCount }) =>
  !(email && emailVerifiedAt) && !hasPassword && !passkeyCount;

export function profile(session, { emailAvailable = true, emailDeliveryMode } = {}) {
  const meta = parseStoredProfileMeta(session.profileMeta);
  const hasPassword = Boolean(session.hasPassword);
  const passkeyCount = Number(session.passkeyCount || 0);
  const restricted = Boolean(session.restriction);
  const missingRequiredFields = restricted ? [] : getMissingRequiredFields(session);
  return {
    id: session.id,
    uid: session.uid ?? null,
    login: session.login || null,
    githubLinked: Boolean(session.login),
    username: session.username || null,
    nickname: session.nickname || null,
    email: session.email || null,
    emailVerified: Boolean(session.email && session.emailVerifiedAt),
    emailPublic: meta.emailPublic === true,
    hasPassword,
    passkeyCount,
    missingRequiredFields,
    needsOnboarding: missingRequiredFields.length > 0,
    canCompleteOnboarding: !restricted,
    emailDeliveryAvailable: Boolean(emailAvailable),
    emailDeliveryMode,
    isPrimaryOwner: session.isPrimaryOwner,
    needsBackupSecurity: needsBackupSecurity(session),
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

export async function countAuthMethods(db, userId) {
  const row = await db.prepare(`
    SELECT
      (SELECT CASE WHEN password_hash IS NOT NULL THEN 1 ELSE 0 END FROM users WHERE id = ?) AS passwordCount,
      (SELECT count(*) FROM passkeys WHERE user_id = ?) AS passkeyCount,
      (SELECT count(*) FROM identities WHERE user_id = ?) AS identityCount
  `).bind(userId, userId, userId).first();
  if (!row) return { total: 0, password: 0, passkeys: 0, identities: 0 };
  const password = Number(row.passwordCount || 0);
  const passkeys = Number(row.passkeyCount || 0);
  const identities = Number(row.identityCount || 0);
  return { total: password + passkeys + identities, password, passkeys, identities };
}

export async function listUserIdentities(env, userId, now = Date.now()) {
  const db = env.AUTH_DB;
  const [identitiesRes, credsRes] = await db.batch([
    db.prepare(`
      SELECT provider, provider_user_id AS providerUserId, login
      FROM identities
      WHERE user_id = ?
    `).bind(userId),
    db.prepare(`
      SELECT provider, access_expires AS accessExpires, refresh_expires AS refreshExpires
      FROM oauth_credentials
      WHERE user_id = ?
    `).bind(userId),
  ]);
  const linked = new Map(identitiesRes.results.map((row) => [row.provider, row]));
  const creds = new Map(credsRes.results.map((row) => [row.provider, row]));
  return AUTH_PROVIDERS.map((provider) => {
    const identity = linked.get(provider.id) || null;
    const cred = creds.get(provider.id) || null;
    const storesCredentials = Boolean(provider.storesCredentials);
    return {
      provider: provider.id,
      implemented: provider.implemented,
      configured: isProviderConfigured(env, provider.id),
      storesCredentials,
      linked: Boolean(identity),
      login: identity?.login || null,
      providerUserId: identity?.providerUserId || null,
      authorized: identity ? (storesCredentials ? Boolean(cred && cred.refreshExpires > now) : true) : false,
      accessExpires: cred?.accessExpires ?? null,
      refreshExpires: cred?.refreshExpires ?? null,
    };
  });
}

export async function createCenterSession(env, userId, device = "", now = Date.now()) {
  await releaseExpiredUserDisable(env.AUTH_DB, userId, now);
  const token = randomToken();
  const family = crypto.randomUUID();
  const inserted = await env.AUTH_DB.prepare(`
    INSERT INTO sessions (hash, user_id, family, audience, device, created_at, expires_at)
    SELECT ?, id, ?, 'auth', ?, ?, ? FROM users
    WHERE id = ? AND (status = 'active' OR disabled_until IS NOT NULL)
    RETURNING hash
  `).bind(
    await hash(token),
    family,
    String(device || "").slice(0, 200),
    now,
    now + SESSION_SECONDS * 1000,
    userId,
  ).first();
  if (!inserted) return null;
  await env.AUTH_DB.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").bind(now, userId).run();
  return { token, family };
}

export async function revokeFamily(env, session) {
  if (!session) return;
  await env.AUTH_DB.batch([
    env.AUTH_DB.prepare("UPDATE sessions SET revoked_at = ? WHERE family = ? AND revoked_at IS NULL")
      .bind(Date.now(), session.family),
    env.AUTH_DB.prepare("DELETE FROM login_grants WHERE family = ?").bind(session.family),
  ]);
}

export async function revokeAllUserSessions(db, userId, { exceptFamily = null, now = Date.now() } = {}) {
  if (exceptFamily) {
    await db.batch([
      db.prepare(`
        UPDATE sessions SET revoked_at = ?
        WHERE user_id = ? AND family != ? AND revoked_at IS NULL
      `).bind(now, userId, exceptFamily),
      db.prepare(`
        DELETE FROM login_grants
        WHERE family IN (SELECT family FROM sessions WHERE user_id = ? AND family != ?)
      `).bind(userId, exceptFamily),
    ]);
    return;
  }
  await db.batch([
    db.prepare(`
      UPDATE sessions SET revoked_at = ?
      WHERE user_id = ? AND revoked_at IS NULL
    `).bind(now, userId),
    db.prepare(`
      DELETE FROM login_grants
      WHERE family IN (SELECT family FROM sessions WHERE user_id = ?)
    `).bind(userId),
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

export async function redeemGrant(env, grant, browsers, device, previous) {
  if (!opaque(grant)) {
    console.warn(JSON.stringify({ event: "mori_grant_redeem_failed", reason: "missing_grant" }));
    return null;
  }
  const rawList = Array.isArray(browsers) ? browsers : (browsers ? [browsers] : []);
  const candidates = [];
  const seen = new Set();
  for (const item of rawList) {
    if (!opaque(item) || seen.has(item)) continue;
    seen.add(item);
    candidates.push(item);
    if (candidates.length >= MAX_FLOW_TOKENS) break;
  }
  if (!candidates.length) {
    console.warn(JSON.stringify({ event: "mori_grant_redeem_failed", reason: "missing_flow" }));
    return null;
  }

  const db = env.AUTH_DB;
  const now = Date.now();
  const challengeHashes = await Promise.all(candidates.map(hash));
  const placeholders = challengeHashes.map(() => "?").join(", ");
  const match = await db.prepare(`
    DELETE FROM login_grants
    WHERE hash = ? AND website_challenge IN (${placeholders}) AND audience = 'website' AND expires_at > ?
    RETURNING family, return_to, website_challenge
  `).bind(await hash(grant), ...challengeHashes, now).first();
  if (!match) {
    console.warn(JSON.stringify({ event: "mori_grant_redeem_failed", reason: "grant_mismatch_or_expired" }));
    return null;
  }
  const matchedIndex = challengeHashes.indexOf(match.website_challenge);
  const consumedFlow = matchedIndex >= 0 ? candidates[matchedIndex] : null;

  const token = randomToken();
  const result = await db.prepare(`
    INSERT INTO sessions (hash, user_id, family, audience, device, created_at, expires_at)
    SELECT ?, s.user_id, s.family, 'website', ?, ?, s.expires_at
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.family = ? AND s.audience = 'auth' AND s.revoked_at IS NULL
      AND s.expires_at > ? AND (u.status = 'active' OR u.disabled_until IS NOT NULL)
    RETURNING expires_at
  `).bind(await hash(token), String(device || "").slice(0, 200), now, match.family, now).first();
  if (!result) {
    console.warn(JSON.stringify({ event: "mori_grant_redeem_failed", reason: "session_inactive" }));
    return null;
  }

  const old = await findSession(env, previous, "website", { allowTempDisabled: true });
  if (old) {
    await db.prepare(
      "UPDATE sessions SET revoked_at = ? WHERE hash = ? AND audience = 'website' AND revoked_at IS NULL",
    ).bind(now, await hash(previous)).run();
  }
  return {
    token,
    returnTo: match.return_to,
    maxAge: Math.floor((result.expires_at - now) / 1000),
    consumedFlow,
  };
}
