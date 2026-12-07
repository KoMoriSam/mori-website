import { PASSWORD_MAX_LENGTH } from "../../shared/auth-providers.js";
import { normalizeUsername } from "../../shared/users.js";
import { randomToken } from "../lib/crypto.js";
import { authUiUrl, json, opaque, privateHeaders, returnPath, siteOrigin, siteReturnUrl } from "../lib/auth-http.js";
import { verifyDummyPassword, verifyPassword } from "./password.js";
import { getMissingRequiredFields, issueGrant } from "./session.js";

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

export async function authenticatePassword(env, input) {
  const rawIdentifier = typeof input.identifier === "string" ? input.identifier.trim() : "";
  const password = typeof input.password === "string" ? input.password : "";
  if (!rawIdentifier || !password || password.length > PASSWORD_MAX_LENGTH) {
    return { error: "INVALID_CREDENTIALS", status: 401 };
  }

  const lookup = rawIdentifier.replace(/^@+/, "");
  const user = await env.AUTH_DB.prepare(`
    SELECT id, status, password_hash AS passwordHash
    FROM users
    WHERE lower(email) = lower(?) OR lower(username) = lower(?)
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
  if (user.status !== "active") {
    return { error: "ACCOUNT_DISABLED", status: 403 };
  }

  return { userId: user.id };
}

export async function loadCompletionState(env, userId) {
  return env.AUTH_DB.prepare("SELECT username FROM users WHERE id = ?").bind(userId).first();
}

export async function finishOrComplete(env, userState, family, challenge, target, { linkedProvider } = {}) {
  const safeTarget = returnPath(target);
  const missingRequiredFields = getMissingRequiredFields(userState);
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

