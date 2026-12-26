import { isValidOtpCode } from "../../shared/auth-providers.js";
import { validatePassword } from "../../shared/password.js";
import { normalizeEmail, normalizeNickname, normalizeUsername } from "../../shared/users.js";
import {
  consumeOtpChallenge,
  createOpaqueChallenge,
  invalidateOtpChallenge,
  issueOtpChallenge,
  readOpaqueChallenge,
  updateOpaqueChallengeMetadata,
} from "./challenges.js";
import { decrypt, encrypt } from "./crypto.js";
import { randomToken } from "../lib/crypto.js";
import { getEmailDeliveryStatus, sendAuthEmail } from "./email.js";
import {
  authenticatePassword,
  disabledAccountPayload,
  enforcePasswordRateLimit,
  finishOrComplete,
  finishWithGrant,
  jsonWithCookies,
  loadCompletionState,
  loadDisabledUserMeta,
  suggestUsernameFromLogin,
} from "./first-party-session.js";
import { credentials } from "./github.js";
import { COOKIE, json, readCookie, sessionCookie } from "../lib/auth-http.js";
import { beginPasskeyAuthentication, finishPasskeyAuthentication } from "./passkey.js";
import { hashPassword } from "./password.js";
import { createCenterSession, isAdminIdentity, resolveCenterVault, upsertCenterVault } from "./session.js";
import { createUserWithUid, ensureOwnerUid, isUniqueConstraintError } from "./uid.js";

const PENDING_KIND = "oauth_pending";
const EMAIL_KIND = "pending_oauth_email";
const PENDING_SECONDS = 30 * 60;

export async function createPendingOAuth(env, { access, ...payload }) {
  const id = crypto.randomUUID();
  const secret = randomToken();
  const encrypted = access ? await encrypt(env.TOKEN_ENCRYPTION_KEY, id, access) : null;
  await createOpaqueChallenge(env, {
    id, kind: PENDING_KIND, secret, ttlMs: PENDING_SECONDS * 1000,
    metadata: { ...payload, encrypted, issuedAt: Date.now() },
  });
  return { id, cookie: sessionCookie(COOKIE.pending, secret, PENDING_SECONDS) };
}

const expired = () => json({ error: "PENDING_OAUTH_EXPIRED" }, 410);
const alreadyLinked = () => json({ error: "PROVIDER_ALREADY_LINKED" }, 409);
const emailTaken = () => json({ error: "EMAIL_TAKEN" }, 409);

function findEmail(db, email) {
  return db.prepare("SELECT 1 FROM users WHERE lower(email) = lower(?)").bind(email).first();
}

export async function readPendingOAuth(request, env, id) {
  const secret = readCookie(request, COOKIE.pending);
  if (!secret || typeof id !== "string" || id.length !== 36) return null;
  const pending = await readOpaqueChallenge(env, { id, kind: PENDING_KIND, secret });
  if (!pending) return null;
  const { provider, identityId, login, name, nickname, avatarUrl, email, verifiedEmail } = pending.metadata;
  const emailCollision = Boolean(email && await findEmail(env.AUTH_DB, email));
  const isOwner = provider === "github" && isAdminIdentity(env, identityId);
  return {
    ...pending,
    summary: {
      provider, login, name, avatarUrl, email, emailCollision,
      nickname: normalizeNickname(nickname || name).value || "",
      verifiedEmail: verifiedEmail || null,
      suggestedUsername: suggestUsernameFromLogin(login, { isOwner }),
    },
  };
}

async function credentialStatement(env, pending, userId, guard, bindings) {
  const { provider, encrypted, issuedAt } = pending.metadata;
  if (!encrypted) return [];
  const access = await decrypt(env.TOKEN_ENCRYPTION_KEY, pending.id, encrypted);
  const stored = await credentials(env, userId, access, issuedAt);
  return [env.AUTH_DB.prepare(`
    INSERT INTO oauth_credentials (user_id, provider, encrypted, access_expires, refresh_expires, generation)
    SELECT ?, ?, ?, ?, ?, ? WHERE ${guard}
  `).bind(userId, provider, ...stored, ...bindings)];
}

async function finish(request, env, pending, userId, { issueGrant = true, entry, linkedProvider } = {}) {
  const { challenge, returnTo } = pending.metadata;
  const center = entry
    ? { token: entry.token, family: entry.session.family }
    : await createCenterSession(env, userId, request.headers.get("User-Agent") || "");
  if (!center) {
    const disabled = await loadDisabledUserMeta(env, userId);
    return json(disabledAccountPayload(disabled), 403);
  }
  const { cookie } = await upsertCenterVault(env, request, center.token, userId);
  let redirectTo;
  if (issueGrant) {
    if (linkedProvider) {
      const user = await loadCompletionState(env, userId);
      ({ redirectTo } = await finishOrComplete(env, user, center.family, challenge, returnTo, { linkedProvider }));
    } else {
      redirectTo = await finishWithGrant(env, center.family, challenge, returnTo);
    }
  }
  return jsonWithCookies({ ok: true, ...(redirectTo && { redirectTo }) }, 200, [
    cookie, sessionCookie(COOKIE.pending),
  ]);
}

async function bindExisting(request, env, pending, userId, entry) {
  const existingDisabled = await loadDisabledUserMeta(env, userId);
  if (existingDisabled) {
    return json(disabledAccountPayload(existingDisabled), 403);
  }
  const db = env.AUTH_DB;
  const { provider, identityId, login } = pending.metadata;
  const claim = randomToken();
  const claimed = `EXISTS (SELECT 1 FROM auth_challenges
    WHERE id = ? AND json_extract(metadata, '$.claim') = ?)`;
  const saveCredentials = await credentialStatement(env, pending, userId, claimed, [pending.id, claim]);
  const now = Date.now();
  let inserted;
  try {
    [, inserted] = await db.batch([
      db.prepare(`
        UPDATE auth_challenges SET used_at = ?, metadata = json_object('claim', ?)
        WHERE id = ? AND kind = 'oauth_pending' AND used_at IS NULL AND expires_at > ?
          AND EXISTS (SELECT 1 FROM users WHERE id = ? AND status = 'active')
      `).bind(now, claim, pending.id, now, userId),
      db.prepare(`
        INSERT INTO identities (provider, provider_user_id, user_id, login)
        SELECT ?, ?, ?, ? WHERE ${claimed}
        RETURNING user_id
      `).bind(provider, identityId, userId, login, pending.id, claim),
      ...saveCredentials,
    ]);
  } catch (error) {
    if (isUniqueConstraintError(error, "identities.")) return alreadyLinked();
    throw error;
  }
  if (!inserted.results.length) {
    const stillPending = await readPendingOAuth(request, env, pending.id);
    if (!stillPending) return expired();
    const disabled = await loadDisabledUserMeta(env, userId);
    return json(disabledAccountPayload(disabled), 403);
  }
  if (provider === "github") await ensureOwnerUid(env, userId, identityId);
  return finish(request, env, pending, userId, { entry, linkedProvider: provider });
}

async function verifyEmail(env, pending, input, sending) {
  const email = normalizeEmail(input.email).value;
  if (!email) return json({ error: "INVALID_EMAIL" }, 400);
  if (await findEmail(env.AUTH_DB, email)) return emailTaken();
  if (!sending) {
    if (!isValidOtpCode(input.code)) return json({ error: "OTP_INVALID" }, 400);
    const result = await consumeOtpChallenge(env, {
      kind: EMAIL_KIND, email, code: input.code, pendingId: pending.id,
    });
    if (!result.ok) return json({ error: result.error }, 400);
    const saved = await updateOpaqueChallengeMetadata(env, {
      id: pending.id, kind: PENDING_KIND, metadata: { verifiedEmail: email },
    });
    return saved ? json({ ok: true, verifiedEmail: email }) : expired();
  }

  const delivery = await getEmailDeliveryStatus(env);
  if (!delivery.available) {
    return json({ error: delivery.quotaPaused ? "EMAIL_QUOTA_EXCEEDED" : "EMAIL_DELIVERY_UNAVAILABLE" }, 503);
  }
  const otp = await issueOtpChallenge(env, {
    kind: EMAIL_KIND, email, metadata: { pendingId: pending.id },
  });
  if (!otp.ok) {
    return json({ error: otp.error, retryAfter: otp.retryAfter }, 429, {
      "Retry-After": String(otp.retryAfter),
    });
  }
  try {
    await sendAuthEmail(env, { to: email, kind: "email_verify", code: otp.code, locale: input.locale });
  } catch (error) {
    await invalidateOtpChallenge(env, otp.id);
    return json({ error: error.code || "EMAIL_SEND_FAILED" }, error.status || 502);
  }
  return json({ ok: true, email, expiresAt: otp.expiresAt }, 202);
}

async function createAccount(request, env, pending, input) {
  const { provider, identityId, login, avatarUrl, profileSnapshot, role, canReadNovel } = pending.metadata;
  const isOwner = provider === "github" && isAdminIdentity(env, identityId);
  const username = normalizeUsername(input.username, { isOwner });
  if (!username.ok || !username.value) {
    return json({ error: "INVALID_USERNAME", reason: username.reason || "required" }, 400);
  }
  const nickname = normalizeNickname(input.nickname ?? null);
  if (!nickname.ok) return json({ error: "INVALID_NICKNAME" }, 400);

  const { verifiedEmail } = pending.metadata;
  let email = null;
  if (input.emailChoice !== "skip") {
    if (input.emailChoice !== "verified" || !verifiedEmail || input.email !== verifiedEmail)
      return json({ error: "EMAIL_VERIFICATION_REQUIRED" }, 400);
    email = verifiedEmail;
  }
  if (email && await findEmail(env.AUTH_DB, email)) return emailTaken();

  let passwordHash = null;
  if (input.password !== undefined && typeof input.password !== "string")
    return json({ error: "INVALID_PASSWORD" }, 400);
  if (input.password) {
    if (!email) return json({ error: "EMAIL_VERIFICATION_REQUIRED" }, 400);
    const check = validatePassword(input.password, {
      email,
      username: username.value,
      nickname: nickname.value,
      login,
    });
    if (!check.ok) return json({ error: "INVALID_PASSWORD", reason: check.reason }, 400);
    passwordHash = await hashPassword(input.password, env);
  }

  const db = env.AUTH_DB;
  const id = crypto.randomUUID();
  const userExists = "EXISTS (SELECT 1 FROM users WHERE id = ?)";
  const saveCredentials = await credentialStatement(env, pending, id, userExists, [id]);
  const now = Date.now();
  const consume = db.prepare(`
    UPDATE auth_challenges SET used_at = ?, metadata = '{}' WHERE id = ? AND used_at IS NULL AND ${userExists}
  `).bind(now, pending.id, id);
  let created;
  try {
    ({ created } = await createUserWithUid(env, {
      id, provider, providerUserId: identityId, login, now, role, canReadNovel,
      username: username.value, name: nickname.value || username.value, nickname: nickname.value,
      email, emailVerifiedAt: email ? now : null, passwordHash,
      passwordUpdatedAt: passwordHash ? now : null,
      avatarUrl: input.clearImportedAvatar === true ? "" : avatarUrl,
      bio: profileSnapshot?.bio || "",
      website: profileSnapshot?.website || "",
      location: profileSnapshot?.location || "",
      pendingOAuthId: pending.id,
      afterInsert: [...saveCredentials, consume],
    }));
  } catch (error) {
    if (isUniqueConstraintError(error, "email")) return emailTaken();
    if (isUniqueConstraintError(error, "username")) return json({ error: "USERNAME_TAKEN" }, 409);
    throw error;
  }
  if (!created) return await readPendingOAuth(request, env, pending.id) ? alreadyLinked() : expired();
  return finish(request, env, pending, id, { issueGrant: input.issueGrant !== false });
}

export async function handlePendingOAuth(request, env, action, input) {
  const limited = await enforcePasswordRateLimit(request, env, `pending-oauth:${action}`);
  if (limited) return limited;
  const pending = await readPendingOAuth(request, env, input.pendingId);
  if (!pending) return expired();

  switch (action) {
    case "bind-password": {
      const authResult = await authenticatePassword(env, input, { allowTempDisabled: false });
      if (authResult.error) {
        return json(
          authResult.error === "ACCOUNT_DISABLED"
            ? disabledAccountPayload(authResult)
            : { error: authResult.error },
          authResult.status,
        );
      }
      return bindExisting(request, env, pending, authResult.userId);
    }
    case "bind-passkey/options": {
      const options = await beginPasskeyAuthentication(env, { pendingId: pending.id });
      return json(options);
    }
    case "bind-passkey/verify": {
      const verified = await finishPasskeyAuthentication(env, { ...input, pendingId: pending.id });
      return verified.ok
        ? bindExisting(request, env, pending, verified.userId)
        : json(
            verified.error === "ACCOUNT_DISABLED"
              ? disabledAccountPayload(verified)
              : { error: verified.error },
            verified.status,
          );
    }
    case "bind-session": {
      const { entries } = await resolveCenterVault(env, request);
      const entry = entries.find(({ session }) => session.id === input.userId);
      return entry ? bindExisting(request, env, pending, entry.session.id, entry) : json({ error: "LOGIN_REQUIRED" }, 401);
    }
    case "email/send":
    case "email/verify":
      return verifyEmail(env, pending, input, action === "email/send");
    case "create":
      return createAccount(request, env, pending, input);
    default:
      return json({ error: "NOT_FOUND" }, 404);
  }
}
