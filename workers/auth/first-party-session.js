import { PASSWORD_MAX_LENGTH } from "../../shared/auth-providers.js";
import {
  isDisableExpired,
  isTemporarilyDisabled,
  normalizeUsername,
} from "../../shared/users.js";
import { randomToken } from "../lib/crypto.js";
import { authUiUrl, json, opaque, privateHeaders, returnPath, siteOrigin, siteReturnUrl } from "../lib/auth-http.js";
import { consumeOpaqueChallenge, createOpaqueChallenge } from "./challenges.js";
import { verifyDummyPassword, verifyPassword } from "./password.js";
import {
  getMissingRequiredFields,
  issueGrant,
  releaseExpiredUserDisable,
  serializeDisabledAccount,
} from "./session.js";

const DISABLED_NOTICE_KIND = "disabled_notice";
const DISABLED_NOTICE_TTL_MS = 5 * 60_000;

export function disabledAccountPayload(user) {
  return {
    error: "ACCOUNT_DISABLED",
    disabledAt: user?.disabledAt ?? null,
    disabledUntil: user?.disabledUntil ?? null,
    disabledReason: user?.disabledReason || "",
    account: user?.account ?? null,
  };
}

export async function loadDisabledUserMeta(env, userId, { absoluteAvatar = true } = {}) {
  const now = Date.now();
  const row = await env.AUTH_DB.prepare(`
    SELECT u.status, u.disabled_at AS disabledAt, u.disabled_until AS disabledUntil,
      u.disabled_reason AS disabledReason,
      u.uid, u.name, u.nickname, u.username, u.email, u.avatar_url AS avatarUrl,
      i.login
    FROM users u
    LEFT JOIN identities i ON i.user_id = u.id AND i.provider = 'github'
    WHERE u.id = ?
  `).bind(userId).first();
  if (!row || row.status !== "disabled") return null;
  if (isDisableExpired(row, now)) {
    await releaseExpiredUserDisable(env.AUTH_DB, userId, now);
    return null;
  }
  return {
    disabledAt: row.disabledAt ?? null,
    disabledUntil: row.disabledUntil ?? null,
    disabledReason: row.disabledReason || "",
    account: serializeDisabledAccount(env, row, { absoluteAvatar }),
  };
}

export async function createDisabledNotice(
  env,
  { userId, disabledAt = null, disabledUntil = null, disabledReason = "", account = null },
) {
  const { id } = await createOpaqueChallenge(env, {
    kind: DISABLED_NOTICE_KIND,
    userId,
    secret: randomToken(),
    metadata: { disabledAt, disabledUntil, disabledReason, account },
    ttlMs: DISABLED_NOTICE_TTL_MS,
  });
  return id;
}

export async function consumeDisabledNotice(env, id) {
  if (typeof id !== "string" || !id) return null;
  const consumed = await consumeOpaqueChallenge(env, { id, kind: DISABLED_NOTICE_KIND });
  if (!consumed) return null;
  return {
    disabledAt: consumed.metadata?.disabledAt ?? null,
    disabledUntil: consumed.metadata?.disabledUntil ?? null,
    disabledReason: consumed.metadata?.disabledReason || "",
    account: consumed.metadata?.account ?? null,
  };
}

export function jsonWithCookies(body, status = 200, cookies = []) {
  const headers = new Headers(privateHeaders);
  headers.set("Content-Type", "application/json; charset=utf-8");
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(JSON.stringify(body), { status, headers });
}

export async function enforcePasswordRateLimit(request, env, bucket = "auth") {
  if (!env.AUTH_PASSWORD_LIMIT) return null;
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const result = await env.AUTH_PASSWORD_LIMIT.limit({ key: `${bucket}:${ip}` });
  if (!result.success) {
    return json({ error: "AUTH_RATE_LIMITED" }, 429, { "Retry-After": "60" });
  }
  return null;
}

export async function finishWithGrant(env, family, challenge, target) {
  const safeTarget = returnPath(target);
  if (!opaque(challenge)) {
    return `${siteOrigin(env)}/auth/login?${new URLSearchParams({ return: safeTarget })}`;
  }
  const grant = await issueGrant(env, family, randomToken(), challenge, safeTarget);
  return `${siteOrigin(env)}/auth/complete?grant=${grant}`;
}

export function suggestUsernameFromLogin(login, { isOwner = false } = {}) {
  if (typeof login !== "string" || !login.trim()) return "";
  const trimmed = login.trim();
  const raw = trimmed.includes("@") ? trimmed.split("@")[0] : trimmed;
  const candidate = raw
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .replace(/^[_-]+|[_-]+$/g, "")
    .slice(0, 32);
  return normalizeUsername(candidate, { isOwner }).ok ? candidate : "";
}

export async function authenticatePassword(env, input, { allowTempDisabled = true } = {}) {
  const rawIdentifier = typeof input.identifier === "string" ? input.identifier.trim() : "";
  const password = typeof input.password === "string" ? input.password : "";
  if (!rawIdentifier || !password || password.length > PASSWORD_MAX_LENGTH) {
    return { error: "INVALID_CREDENTIALS", status: 401 };
  }

  const lookup = rawIdentifier.replace(/^@+/, "");
  const user = await env.AUTH_DB.prepare(`
    SELECT u.id, u.status, u.disabled_at AS disabledAt, u.disabled_until AS disabledUntil,
      u.disabled_reason AS disabledReason,
      u.uid, u.name, u.nickname, u.username, u.email, u.avatar_url AS avatarUrl,
      u.password_hash AS passwordHash, i.login
    FROM users u
    LEFT JOIN identities i ON i.user_id = u.id AND i.provider = 'github'
    WHERE lower(u.email) = lower(?) OR lower(u.username) = lower(?)
    LIMIT 1
  `).bind(lookup, lookup).first();

  if (!user || !user.passwordHash) {
    await verifyDummyPassword(password, env);
    return { error: "INVALID_CREDENTIALS", status: 401 };
  }

  const matched = await verifyPassword(password, user.passwordHash, env);
  if (!matched) {
    return { error: "INVALID_CREDENTIALS", status: 401 };
  }
  const now = Date.now();
  if (isDisableExpired(user, now)) {
    await releaseExpiredUserDisable(env.AUTH_DB, user.id, now);
    return { userId: user.id };
  }
  if (user.status !== "active") {
    if (allowTempDisabled && isTemporarilyDisabled(user, now)) {
      return { userId: user.id };
    }
    return {
      ...disabledAccountPayload({
        disabledAt: user.disabledAt,
        disabledUntil: user.disabledUntil,
        disabledReason: user.disabledReason,
        account: serializeDisabledAccount(env, user),
      }),
      status: 403,
    };
  }

  return { userId: user.id };
}

export async function loadCompletionState(env, userId) {
  return env.AUTH_DB.prepare(
    "SELECT username, status, disabled_until AS disabledUntil FROM users WHERE id = ?",
  ).bind(userId).first();
}

export async function finishOrComplete(env, userState, family, challenge, target, { linkedProvider } = {}) {
  const safeTarget = returnPath(target);
  const restricted = Boolean(userState?.restriction || isTemporarilyDisabled(userState));
  const missingRequiredFields = restricted ? [] : getMissingRequiredFields(userState);
  const needsComplete = Boolean(missingRequiredFields.length && env.ASSETS);
  const notice = linkedProvider ? { auth_linked: linkedProvider } : {};
  if (needsComplete) {
    const redirectTo = authUiUrl(env, "/complete", {
      ...(opaque(challenge) && { challenge }), return: safeTarget, ...notice,
    });
    return { needsComplete, missingRequiredFields, redirectTo };
  }
  const destination = siteReturnUrl(env, safeTarget, notice);
  const redirectTo = await finishWithGrant(env, family, challenge, destination.pathname + destination.search + destination.hash);
  return { needsComplete, missingRequiredFields, redirectTo };
}

