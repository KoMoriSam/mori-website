import {
  authenticatePassword,
  consumeDisabledNotice,
  disabledAccountPayload,
  enforcePasswordRateLimit,
  finishOrComplete,
  jsonWithCookies,
  loadCompletionState,
  loadDisabledUserMeta,
  suggestUsernameFromLogin,
} from "./first-party-session.js";
import { handlePendingOAuth, readPendingOAuth } from "./oauth-onboarding.js";
import {
  AUTH_PROVIDERS,
  isValidOtpCode,
} from "../../shared/auth-providers.js";
import { validatePassword } from "../../shared/password.js";
import {
  isDisableExpired,
  normalizeEmail,
  normalizeNickname,
  normalizeUsername,
  resolveDisplayName,
} from "../../shared/users.js";
import {
  avatarUserHash,
  cleanupStaleAvatarObjects,
  parseAvatarUploadRequest,
  purgeAllUserAvatarObjects,
  putUserAvatarObject,
} from "../lib/avatar-storage.js";
import { readJsonObject } from "../lib/http.js";
import {
  consumeOtpChallenge,
  findPendingOtpChallenge,
  invalidateOtpChallenge,
  issueOtpChallenge,
  listLocalOutbox,
} from "./challenges.js";
import { handleCompleteOnboarding } from "./account-completion.js";
import { getEmailDeliveryStatus, sendAuthEmail } from "./email.js";
import {
  authOrigin,
  MAX_CENTER_ACCOUNTS,
  siteOrigin,
  centerCookie,
  json,
  opaque,
} from "../lib/auth-http.js";
import { isProviderConfigured } from "./providers.js";
import {
  beginPasskeyAuthentication,
  beginPasskeyRegistration,
  finishPasskeyAuthentication,
  finishPasskeyRegistration,
} from "./passkey.js";
import { hashPassword } from "./password.js";
import {
  createCenterSession,
  getMissingRequiredFields,
  releaseExpiredUserDisable,
  resolveCenterVault,
  revokeAllUserSessions,
  revokeFamily,
  SESSION_SECONDS,
  upsertCenterVault,
} from "./session.js";
import { createUserWithUid, isUniqueConstraintError } from "./uid.js";

async function readBody(request) {
  try {
    return { ok: true, data: await readJsonObject(request, { maxBytes: 16_384, requireJsonContentType: true }) };
  } catch (error) {
    if (error.status && error.status < 500) return { ok: false, response: json({ error: error.code }, error.status) };
    throw error;
  }
}

async function resolveSuggestedUsername(env, central) {
  if (central.username) return central.username;
  const options = { isOwner: central.isOwner };
  const fromPrimary = suggestUsernameFromLogin(central.login, options);
  if (fromPrimary) return fromPrimary;
  const identities = await env.AUTH_DB.prepare(
    "SELECT login FROM identities WHERE user_id = ? ORDER BY rowid ASC",
  ).bind(central.id).all();
  for (const row of identities.results || []) {
    const candidate = suggestUsernameFromLogin(row.login, options);
    if (candidate) return candidate;
  }
  return suggestUsernameFromLogin(central.email, options);
}

function resolveAvatarUrlForCenter(env, avatarUrl) {
  if (!avatarUrl) return "";
  if (avatarUrl.startsWith("/")) return `${siteOrigin(env)}${avatarUrl}`;
  return avatarUrl;
}

function serializeBootstrapAccount(env, session, { current = false } = {}) {
  const missingRequiredFields = getMissingRequiredFields(session);
  const suggestedNickname =
    session.nickname ??
    (session.name && session.name !== session.login && session.name !== session.username
      ? session.name
      : "");
  return {
    id: session.id,
    uid: session.uid ?? null,
    role: session.role,
    displayName: resolveDisplayName(session),
    nickname: suggestedNickname,
    username: session.username || "",
    email: session.email || "",
    emailVerified: Boolean(session.email && session.emailVerifiedAt),
    login: session.login || null,
    avatarUrl: resolveAvatarUrlForCenter(env, session.avatarUrl || ""),
    avatarSource: session.avatarSource || "oauth",
    hasPassword: session.hasPassword,
    passkeyCount: session.passkeyCount,
    current,
    disabledUntil: session.restriction?.disabledUntil ?? null,
    missingRequiredFields,
    needsOnboarding: session.restriction ? false : missingRequiredFields.length > 0,
    canCompleteOnboarding: !session.restriction,
  };
}

async function handleBootstrap(request, env, url) {
  const challenge = url.searchParams.get("challenge") || "";
  const disabledId = url.searchParams.get("disabled") || "";
  const [vault, emailStatus, pending, explicitDisabled] = await Promise.all([
    resolveCenterVault(env, request),
    getEmailDeliveryStatus(env),
    readPendingOAuth(request, env, url.searchParams.get("pending")),
    consumeDisabledNotice(env, disabledId),
  ]);
  const disabledNotice = explicitDisabled || vault.disabledNotice || null;
  const accounts = vault.entries.map((entry) =>
    serializeBootstrapAccount(env, entry.session, {
      current: entry.token === vault.activeToken,
    }),
  );
  let onboardingUser = null;
  if (vault.active) {
    const activeSummary = accounts.find((item) => item.current);
    onboardingUser = {
      ...activeSummary,
      suggestedUsername: await resolveSuggestedUsername(env, vault.active),
    };
  }
  const body = {
    siteOrigin: siteOrigin(env),
    challengeValid: opaque(challenge),
    avatarUploadAvailable: Boolean(env.MEDIA_BUCKET),
    emailDeliveryMode: emailStatus.mode,
    emailDeliveryAvailable: emailStatus.available,
    emailQuotaPaused: emailStatus.quotaPaused,
    emailPausedUntil: emailStatus.pausedUntil,
    emailPauseReason: emailStatus.pauseReason,
    maxAccounts: MAX_CENTER_ACCOUNTS,
    providers: AUTH_PROVIDERS.map(({ id, icon, implemented }) => ({
      id,
      icon,
      implemented,
      configured: isProviderConfigured(env, id),
    })),
    pendingOAuth: pending?.summary ?? null,
    disabledNotice,
    contactEmail: typeof env.MORI_FEEDBACK_EMAIL === "string" && env.MORI_FEEDBACK_EMAIL.trim()
      ? env.MORI_FEEDBACK_EMAIL.trim()
      : typeof env.MORI_CONTACT_EMAIL === "string"
        ? env.MORI_CONTACT_EMAIL.trim()
        : "",
    session: onboardingUser,
    accounts,
  };
  if (vault.dirty) {
    return jsonWithCookies(body, 200, [
      centerCookie(
        vault.entries.map((entry) => entry.token),
        { hasActive: Boolean(vault.activeToken), maxAge: SESSION_SECONDS },
      ),
    ]);
  }
  return json(body);
}

async function handleSessionContinue(request, env, input) {
  const vault = await resolveCenterVault(env, request);
  if (!vault.active) return json({ error: "LOGIN_REQUIRED" }, 401);
  const next = await finishOrComplete(env, vault.active, vault.active.family, input.challenge, input.returnTo);
  return json({ ok: true, ...next });
}

async function handleSessionSwitch(request, env, input) {
  const userId = typeof input.userId === "string" ? input.userId.trim() : "";
  if (!userId) return json({ error: "INVALID_ACCOUNT" }, 400);
  const vault = await resolveCenterVault(env, request);
  const target = vault.entries.find((entry) => entry.session.id === userId);
  if (!target) return json({ error: "LOGIN_REQUIRED" }, 401);

  const tokens = [
    target.token,
    ...vault.entries.filter((entry) => entry.token !== target.token).map((entry) => entry.token),
  ];
  const next = await finishOrComplete(env, target.session, target.session.family, input.challenge, input.returnTo);
  return jsonWithCookies({ ok: true, ...next }, 200, [
    centerCookie(tokens, { hasActive: true, maxAge: SESSION_SECONDS }),
  ]);
}

async function handleSessionRemove(request, env, input) {
  const userId = typeof input.userId === "string" ? input.userId.trim() : "";
  if (!userId) return json({ error: "INVALID_ACCOUNT" }, 400);
  const vault = await resolveCenterVault(env, request);
  const target = vault.entries.find((entry) => entry.session.id === userId);
  if (!target) return json({ error: "NOT_FOUND" }, 404);

  await revokeFamily(env, target.session);
  const remaining = vault.entries.filter((entry) => entry.token !== target.token);
  const hasActive = Boolean(vault.activeToken && target.token !== vault.activeToken && remaining.length > 0);
  return jsonWithCookies({ ok: true, remainingCount: remaining.length }, 200, [
    centerCookie(
      remaining.map((entry) => entry.token),
      { hasActive, maxAge: SESSION_SECONDS },
    ),
  ]);
}

async function handleSessionLogoutAll(request, env) {
  const vault = await resolveCenterVault(env, request);
  for (const entry of vault.entries) {
    await revokeFamily(env, entry.session);
  }
  return jsonWithCookies({ ok: true, remainingCount: 0 }, 200, [centerCookie([])]);
}

async function handlePasswordLogin(request, env, input) {
  const limited = await enforcePasswordRateLimit(request, env, "login");
  if (limited) return limited;
  const authResult = await authenticatePassword(env, input);
  if (authResult.error) {
    return json(
      authResult.error === "ACCOUNT_DISABLED"
        ? disabledAccountPayload(authResult)
        : { error: authResult.error },
      authResult.status,
    );
  }
  const { userId } = authResult;

  const created = await createCenterSession(env, userId, request.headers.get("User-Agent") || "");
  if (!created) {
    const disabled = await loadDisabledUserMeta(env, userId);
    return json(disabledAccountPayload(disabled), 403);
  }
  const { cookie } = await upsertCenterVault(env, request, created.token, userId);

  const state = await loadCompletionState(env, userId);
  const next = await finishOrComplete(env, state, created.family, input.challenge, input.returnTo);
  return jsonWithCookies({ ok: true, ...next }, 200, [cookie]);
}

async function handleRegister(request, env, input) {
  const limited = await enforcePasswordRateLimit(request, env, "register");
  if (limited) return limited;

  const now = Date.now();
  const emailStatus = await getEmailDeliveryStatus(env, now);
  if (emailStatus.quotaPaused) {
    return json(
      {
        error: "EMAIL_QUOTA_EXCEEDED",
        reason: emailStatus.pauseReason,
        pausedUntil: emailStatus.pausedUntil,
      },
      503,
    );
  }
  if (!emailStatus.configured) {
    return json({ error: "EMAIL_DELIVERY_UNAVAILABLE" }, 503);
  }

  const emailCheck = normalizeEmail(input.email);
  if (!emailCheck.ok || !emailCheck.value) {
    return json({ error: "INVALID_EMAIL" }, 400);
  }

  let nickname = null;
  if (typeof input.nickname === "string" && input.nickname.trim()) {
    const check = normalizeNickname(input.nickname);
    if (!check.ok) return json({ error: "INVALID_NICKNAME" }, 400);
    nickname = check.value;
  }

  const rawUsername = typeof input.username === "string" ? input.username.trim() : "";
  if (!rawUsername) {
    return json({ error: "INVALID_USERNAME", reason: "required" }, 400);
  }
  const usernameCheck = normalizeUsername(rawUsername);
  if (!usernameCheck.ok || !usernameCheck.value) {
    return json({ error: "INVALID_USERNAME", reason: usernameCheck.reason || "format" }, 400);
  }
  const username = usernameCheck.value;

  const passwordCheck = validatePassword(input.password, {
    email: emailCheck.value,
    username,
    nickname,
  });
  if (!passwordCheck.ok) {
    return json({ error: "INVALID_PASSWORD", reason: passwordCheck.reason }, 400);
  }

  const db = env.AUTH_DB;
  const emailTaken = await db.prepare("SELECT id FROM users WHERE lower(email) = lower(?)").bind(emailCheck.value).first();
  if (emailTaken) return json({ error: "EMAIL_TAKEN" }, 409);
  const usernameTaken = await db.prepare("SELECT id FROM users WHERE lower(username) = lower(?)").bind(username).first();
  if (usernameTaken) return json({ error: "USERNAME_TAKEN" }, 409);

  const passwordHash = await hashPassword(input.password, env);
  const locale = typeof input.locale === "string" && input.locale ? input.locale : "zh-CN";
  const otp = await issueOtpChallenge(env, {
    kind: "register",
    email: emailCheck.value,
    metadata: { passwordHash, nickname, username, locale },
    now,
  });
  if (!otp.ok) {
    return json({ error: otp.error, retryAfter: otp.retryAfter }, 429, {
      "Retry-After": String(otp.retryAfter),
    });
  }

  try {
    await sendAuthEmail(env, {
      to: emailCheck.value,
      kind: "email_verify",
      code: otp.code,
      locale,
      now,
    });
  } catch (error) {
    await invalidateOtpChallenge(env, otp.id, now);
    if (error?.code === "EMAIL_QUOTA_EXCEEDED") {
      return json(
        { error: "EMAIL_QUOTA_EXCEEDED", reason: error.pauseReason, pausedUntil: error.pausedUntil },
        503,
      );
    }
    return json({ error: error?.code || "EMAIL_SEND_FAILED" }, error?.status || 502);
  }

  return json(
    {
      ok: true,
      verificationRequired: true,
      email: emailCheck.value,
      expiresAt: otp.expiresAt,
      emailDeliveryMode: emailStatus.mode,
    },
    202,
  );
}

async function handleResendRegisterEmail(request, env, input) {
  const limited = await enforcePasswordRateLimit(request, env, "register-resend");
  if (limited) return limited;

  const emailCheck = normalizeEmail(input.email);
  if (!emailCheck.ok || !emailCheck.value) return json({ error: "INVALID_EMAIL" }, 400);

  const now = Date.now();
  const emailStatus = await getEmailDeliveryStatus(env, now);
  if (emailStatus.quotaPaused) {
    return json(
      {
        error: "EMAIL_QUOTA_EXCEEDED",
        reason: emailStatus.pauseReason,
        pausedUntil: emailStatus.pausedUntil,
      },
      503,
    );
  }
  if (!emailStatus.configured) {
    return json({ error: "EMAIL_DELIVERY_UNAVAILABLE" }, 503);
  }

  const pending = await findPendingOtpChallenge(env, {
    kind: "register",
    email: emailCheck.value,
    now,
  });
  if (!pending?.metadata?.passwordHash) {
    return json({ error: "OTP_EXPIRED" }, 400);
  }

  const locale =
    typeof input.locale === "string" && input.locale
      ? input.locale
      : pending.metadata.locale || "zh-CN";
  const otp = await issueOtpChallenge(env, {
    kind: "register",
    email: emailCheck.value,
    metadata: {
      passwordHash: pending.metadata.passwordHash,
      nickname: pending.metadata.nickname ?? null,
      username: pending.metadata.username ?? null,
      locale,
    },
    now,
  });
  if (!otp.ok) {
    return json({ error: otp.error, retryAfter: otp.retryAfter }, 429, {
      "Retry-After": String(otp.retryAfter),
    });
  }

  try {
    await sendAuthEmail(env, {
      to: emailCheck.value,
      kind: "email_verify",
      code: otp.code,
      locale,
      now,
    });
  } catch (error) {
    await invalidateOtpChallenge(env, otp.id, now);
    if (error?.code === "EMAIL_QUOTA_EXCEEDED") {
      return json(
        { error: "EMAIL_QUOTA_EXCEEDED", reason: error.pauseReason, pausedUntil: error.pausedUntil },
        503,
      );
    }
    return json({ error: error?.code || "EMAIL_SEND_FAILED" }, error?.status || 502);
  }

  return json({ ok: true, expiresAt: otp.expiresAt });
}

async function handleVerifyRegister(request, env, input) {
  const limited = await enforcePasswordRateLimit(request, env, "register-verify");
  if (limited) return limited;

  const emailCheck = normalizeEmail(input.email);
  if (!emailCheck.ok || !emailCheck.value) return json({ error: "INVALID_EMAIL" }, 400);
  if (!isValidOtpCode(input.code)) return json({ error: "OTP_INVALID" }, 400);

  const now = Date.now();
  const outcome = await consumeOtpChallenge(env, {
    kind: "register",
    email: emailCheck.value,
    code: input.code,
    now,
  });
  if (!outcome.ok) return json({ error: outcome.error }, 400);

  const meta = outcome.metadata || {};
  if (!meta.passwordHash || !meta.username) return json({ error: "OTP_EXPIRED" }, 400);

  const db = env.AUTH_DB;
  const emailTaken = await db.prepare("SELECT id FROM users WHERE lower(email) = lower(?)").bind(emailCheck.value).first();
  if (emailTaken) return json({ error: "EMAIL_TAKEN" }, 409);
  const usernameTaken = await db.prepare("SELECT id FROM users WHERE lower(username) = lower(?)").bind(meta.username).first();
  if (usernameTaken) return json({ error: "USERNAME_TAKEN" }, 409);

  const fallbackName = meta.nickname || meta.username;

  let userId;
  let uid;
  try {
    const createdUser = await createUserWithUid(env, {
      id: crypto.randomUUID(),
      name: fallbackName,
      nickname: meta.nickname ?? null,
      username: meta.username ?? null,
      email: emailCheck.value,
      emailVerifiedAt: now,
      passwordHash: meta.passwordHash,
      passwordUpdatedAt: now,
      avatarUrl: "",
      provider: null,
      now,
    });
    userId = createdUser.userId;
    uid = createdUser.uid;
  } catch (error) {
    if (isUniqueConstraintError(error, "email")) return json({ error: "EMAIL_TAKEN" }, 409);
    if (isUniqueConstraintError(error, "username")) return json({ error: "USERNAME_TAKEN" }, 409);
    throw error;
  }

  const session = await createCenterSession(env, userId, request.headers.get("User-Agent") || "", now);
  if (!session) return json({ error: "SESSION_FAILED" }, 500);
  const { cookie } = await upsertCenterVault(env, request, session.token, userId);

  return jsonWithCookies(
    {
      ok: true,
      user: {
        id: userId,
        uid,
        email: emailCheck.value,
        emailVerifiedAt: now,
        displayName: meta.nickname || fallbackName,
        username: meta.username ?? null,
      },
    },
    201,
    [cookie],
  );
}

async function handleSendVerifyEmail(request, env, input) {
  const limited = await enforcePasswordRateLimit(request, env, "verify-send");
  if (limited) return limited;
  const { active: central } = await resolveCenterVault(env, request);
  if (!central) return json({ error: "LOGIN_REQUIRED" }, 401);
  if (central.restriction) return json({ error: "ACCOUNT_DISABLED", ...central.restriction }, 403);
  if (!central.email) return json({ error: "EMAIL_REQUIRED" }, 400);
  if (central.emailVerifiedAt) return json({ ok: true, alreadyVerified: true });
  const now = Date.now();
  const emailStatus = await getEmailDeliveryStatus(env, now);
  if (emailStatus.quotaPaused) {
    return json(
      {
        error: "EMAIL_QUOTA_EXCEEDED",
        reason: emailStatus.pauseReason,
        pausedUntil: emailStatus.pausedUntil,
      },
      503,
    );
  }
  if (!emailStatus.configured) return json({ error: "EMAIL_DELIVERY_UNAVAILABLE" }, 503);

  const otp = await issueOtpChallenge(env, {
    kind: "email_verify",
    userId: central.id,
    email: central.email,
    now,
  });
  if (!otp.ok) {
    return json({ error: otp.error, retryAfter: otp.retryAfter }, 429, {
      "Retry-After": String(otp.retryAfter),
    });
  }
  try {
    await sendAuthEmail(env, {
      to: central.email,
      kind: "email_verify",
      code: otp.code,
      locale: input.locale || central.locale || "zh-CN",
      now,
    });
  } catch (error) {
    await invalidateOtpChallenge(env, otp.id, now);
    if (error?.code === "EMAIL_QUOTA_EXCEEDED") {
      return json(
        { error: "EMAIL_QUOTA_EXCEEDED", reason: error.pauseReason, pausedUntil: error.pausedUntil },
        503,
      );
    }
    return json({ error: error?.code || "EMAIL_SEND_FAILED" }, error?.status || 502);
  }
  return json({ ok: true, expiresAt: otp.expiresAt });
}

async function handleConfirmVerifyEmail(request, env, input) {
  const limited = await enforcePasswordRateLimit(request, env, "verify-confirm");
  if (limited) return limited;
  const { active: central } = await resolveCenterVault(env, request);
  if (!central) return json({ error: "LOGIN_REQUIRED" }, 401);
  if (central.restriction) return json({ error: "ACCOUNT_DISABLED", ...central.restriction }, 403);
  if (!central.email) return json({ error: "EMAIL_REQUIRED" }, 400);
  if (!isValidOtpCode(input.code)) return json({ error: "OTP_INVALID" }, 400);

  const outcome = await consumeOtpChallenge(env, {
    kind: "email_verify",
    userId: central.id,
    email: central.email,
    code: input.code,
  });
  if (!outcome.ok) return json({ error: outcome.error }, 400);

  const now = Date.now();
  const updated = await env.AUTH_DB.prepare(
    "UPDATE users SET email_verified_at = ?, updated_at = ? WHERE id = ? AND email = ? RETURNING id",
  ).bind(now, now, central.id, central.email).first();
  return updated ? json({ ok: true, emailVerifiedAt: now }) : json({ error: "OTP_INVALID" }, 400);
}

async function handleForgotPassword(request, env, input) {
  const limited = await enforcePasswordRateLimit(request, env, "forgot");
  if (limited) return limited;
  const now = Date.now();
  const emailStatus = await getEmailDeliveryStatus(env, now);
  if (emailStatus.quotaPaused) {
    return json(
      {
        error: "EMAIL_QUOTA_EXCEEDED",
        reason: emailStatus.pauseReason,
        pausedUntil: emailStatus.pausedUntil,
      },
      503,
    );
  }
  if (!emailStatus.configured) return json({ error: "EMAIL_DELIVERY_UNAVAILABLE" }, 503);

  const emailCheck = normalizeEmail(input.email);
  if (!emailCheck.ok || !emailCheck.value) return json({ error: "INVALID_EMAIL" }, 400);

  const candidate = await env.AUTH_DB.prepare(
    "SELECT id, locale, status, disabled_until AS disabledUntil FROM users WHERE lower(email) = lower(?) AND email_verified_at IS NOT NULL",
  ).bind(emailCheck.value).first();
  if (candidate && isDisableExpired(candidate, now)) {
    await releaseExpiredUserDisable(env.AUTH_DB, candidate.id, now);
    candidate.status = "active";
  }
  const user = candidate?.status === "active" ? candidate : null;

  if (user) {
    const otp = await issueOtpChallenge(env, {
      kind: "password_reset",
      userId: user.id,
      email: emailCheck.value,
      now,
    });
    if (otp.ok) {
      try {
        await sendAuthEmail(env, {
          to: emailCheck.value,
          kind: "password_reset",
          code: otp.code,
          locale: input.locale || user.locale || "zh-CN",
          now,
        });
      } catch (error) {
        await invalidateOtpChallenge(env, otp.id, now);
        if (error?.code === "EMAIL_QUOTA_EXCEEDED") {
          return json(
            {
              error: "EMAIL_QUOTA_EXCEEDED",
              reason: error.pauseReason,
              pausedUntil: error.pausedUntil,
            },
            503,
          );
        }
        return json({ error: error?.code || "EMAIL_SEND_FAILED" }, error?.status || 502);
      }
    }
  }
  // Uniform response prevents probing which email addresses are registered.
  return json({ ok: true });
}

async function handleResetPassword(request, env, input) {
  const limited = await enforcePasswordRateLimit(request, env, "reset");
  if (limited) return limited;

  const emailCheck = normalizeEmail(input.email);
  if (!emailCheck.ok || !emailCheck.value) return json({ error: "INVALID_EMAIL" }, 400);
  if (!isValidOtpCode(input.code)) return json({ error: "OTP_INVALID" }, 400);
  const passwordCheck = validatePassword(input.password, { email: emailCheck.value });
  if (!passwordCheck.ok) {
    return json({ error: "INVALID_PASSWORD", reason: passwordCheck.reason }, 400);
  }

  const outcome = await consumeOtpChallenge(env, {
    kind: "password_reset",
    email: emailCheck.value,
    code: input.code,
    beforeConsume: async ({ userId }) => {
      if (!userId) return null;
      const user = await env.AUTH_DB.prepare(
        "SELECT username, nickname FROM users WHERE id = ?",
      ).bind(userId).first();
      const identRows = await env.AUTH_DB.prepare(
        "SELECT login FROM identities WHERE user_id = ?",
      ).bind(userId).all();
      const check = validatePassword(input.password, {
        email: emailCheck.value,
        username: user?.username,
        nickname: user?.nickname,
        logins: (identRows?.results || []).map((item) => item.login),
      });
      return check.ok ? null : { error: "INVALID_PASSWORD", reason: check.reason };
    },
  });
  if (!outcome.ok || !outcome.userId) {
    return json(
      { error: outcome.error || "OTP_INVALID", ...(outcome.reason && { reason: outcome.reason }) },
      400,
    );
  }

  const now = Date.now();
  const disabledBeforeReset = await loadDisabledUserMeta(env, outcome.userId);
  if (disabledBeforeReset) {
    return json(disabledAccountPayload(disabledBeforeReset), 403);
  }
  const passwordHash = await hashPassword(input.password, env);
  const updated = await env.AUTH_DB.prepare(`
    UPDATE users
    SET password_hash = ?, password_updated_at = ?, updated_at = ?
    WHERE id = ? AND status = 'active' AND lower(email) = ? AND email_verified_at IS NOT NULL
    RETURNING id
  `).bind(passwordHash, now, now, outcome.userId, emailCheck.value).first();
  if (!updated) {
    const disabled = await loadDisabledUserMeta(env, outcome.userId);
    if (disabled) return json(disabledAccountPayload(disabled), 403);
    return json({ error: "OTP_INVALID" }, 400);
  }
  await revokeAllUserSessions(env.AUTH_DB, outcome.userId, { now });

  const created = await createCenterSession(env, outcome.userId, request.headers.get("User-Agent") || "", now);
  if (!created) {
    const disabled = await loadDisabledUserMeta(env, outcome.userId);
    return json(disabledAccountPayload(disabled), 403);
  }
  const { cookie } = await upsertCenterVault(env, request, created.token, outcome.userId);
  const state = await loadCompletionState(env, outcome.userId);
  const next = await finishOrComplete(env, state, created.family, input.challenge, input.returnTo);
  return jsonWithCookies({ ok: true, ...next }, 200, [cookie]);
}

async function handlePasskeyLoginOptions(request, env, input) {
  const limited = await enforcePasswordRateLimit(request, env, "passkey-login-opt");
  if (limited) return limited;
  const result = await beginPasskeyAuthentication(env, { identifier: input.identifier || "" });
  return json({ ok: true, challengeId: result.challengeId, options: result.options });
}

async function handlePasskeyLoginVerify(request, env, input) {
  const limited = await enforcePasswordRateLimit(request, env, "passkey-login-ver");
  if (limited) return limited;
  const verified = await finishPasskeyAuthentication(env, {
    challengeId: input.challengeId,
    response: input.response,
  });
  if (!verified.ok) {
    return json(
      verified.error === "ACCOUNT_DISABLED"
        ? disabledAccountPayload(verified)
        : { error: verified.error },
      verified.status,
    );
  }

  const created = await createCenterSession(env, verified.userId, request.headers.get("User-Agent") || "");
  if (!created) {
    const disabled = await loadDisabledUserMeta(env, verified.userId);
    return json(disabledAccountPayload(disabled), 403);
  }
  const { cookie } = await upsertCenterVault(env, request, created.token, verified.userId);

  const state = await loadCompletionState(env, verified.userId);
  const next = await finishOrComplete(env, state, created.family, input.challenge, input.returnTo);
  return jsonWithCookies({ ok: true, ...next }, 200, [cookie]);
}

async function handlePasskeyRegisterOptions(request, env) {
  const { active: central } = await resolveCenterVault(env, request);
  if (!central) return json({ error: "LOGIN_REQUIRED" }, 401);
  if (central.restriction) return json({ error: "ACCOUNT_DISABLED", ...central.restriction }, 403);
  const result = await beginPasskeyRegistration(env, central);
  if (!result.ok) return json({ error: result.error }, result.status);
  return json({ ok: true, challengeId: result.challengeId, options: result.options });
}

async function handlePasskeyRegisterVerify(request, env, input) {
  const { active: central } = await resolveCenterVault(env, request);
  if (!central) return json({ error: "LOGIN_REQUIRED" }, 401);
  if (central.restriction) return json({ error: "ACCOUNT_DISABLED", ...central.restriction }, 403);
  const result = await finishPasskeyRegistration(env, central, {
    challengeId: input.challengeId,
    response: input.response,
    name: input.name,
    userAgent: request.headers.get("User-Agent") || "",
  });
  if (!result.ok) return json({ error: result.error }, result.status);
  await env.AUTH_DB.prepare(
    "UPDATE users SET onboarding_dismissed_at = NULL, updated_at = ? WHERE id = ?",
  ).bind(Date.now(), central.id).run();
  return json({ ok: true, passkey: result.passkey }, 201);
}

async function handleFirstPartyAvatar(request, env) {
  if (request.headers.get("Origin") !== authOrigin(env)) {
    return json({ error: "INVALID_ORIGIN" }, 403);
  }
  const { active: central } = await resolveCenterVault(env, request);
  if (!central) return json({ error: "LOGIN_REQUIRED" }, 401);
  if (central.restriction) return json({ error: "ACCOUNT_DISABLED", ...central.restriction }, 403);

  if (request.method === "DELETE") {
    const row = await env.AUTH_DB.prepare(
      "SELECT avatar_url AS avatarUrl FROM users WHERE id = ?",
    ).bind(central.id).first();
    if (!row) return json({ error: "LOGIN_REQUIRED" }, 401);
    await env.AUTH_DB.prepare(
      "UPDATE users SET avatar_url = '', oauth_avatar_url = '', avatar_source = 'oauth', updated_at = ? WHERE id = ?",
    ).bind(Date.now(), central.id).run();
    await purgeAllUserAvatarObjects(env.MEDIA_BUCKET, central.id, row.avatarUrl || "");
    return json({
      ok: true,
      avatarUrl: "",
      previewUrl: "",
      avatarSource: "oauth",
    });
  }

  if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  const limited = await enforcePasswordRateLimit(request, env, "avatar");
  if (limited) return limited;
  if (!env.MEDIA_BUCKET) return json({ error: "MEDIA_UNAVAILABLE" }, 503);

  const parsed = await parseAvatarUploadRequest(request);
  if (!parsed.ok) return json({ error: parsed.error }, parsed.status);

  const userHash = await avatarUserHash(central.id);
  const { key, url, prefix, existing } = await putUserAvatarObject(
    env.MEDIA_BUCKET,
    userHash,
    parsed.type,
    parsed.bytes,
  );
  await env.AUTH_DB.prepare(
    "UPDATE users SET avatar_url = ?, avatar_source = 'custom', updated_at = ? WHERE id = ?",
  ).bind(url, Date.now(), central.id).run();
  await cleanupStaleAvatarObjects(env.MEDIA_BUCKET, prefix, key);

  return json(
    {
      ok: true,
      avatarUrl: url,
      previewUrl: resolveAvatarUrlForCenter(env, url),
      avatarSource: "custom",
    },
    existing ? 200 : 201,
  );
}

export async function handleFirstPartyApi(request, env, url) {
  if (url.pathname === "/dev/outbox" && request.method === "GET") {
    if (env.MORI_ENV !== "local") return json({ error: "NOT_FOUND" }, 404);
    return json({ items: await listLocalOutbox(env) });
  }

  if (url.pathname === "/api/bootstrap" && request.method === "GET") {
    return handleBootstrap(request, env, url);
  }

  if (url.pathname === "/api/avatar") {
    return handleFirstPartyAvatar(request, env);
  }

  if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  if (request.headers.get("Origin") !== authOrigin(env)) {
    return json({ error: "INVALID_ORIGIN" }, 403);
  }

  const parsed = await readBody(request);
  if (!parsed.ok) return parsed.response;
  const input = parsed.data;

  if (url.pathname.startsWith("/api/pending-oauth/")) {
    return handlePendingOAuth(request, env, url.pathname.slice("/api/pending-oauth/".length), input);
  }

  switch (url.pathname) {
    case "/api/session/continue":
      return handleSessionContinue(request, env, input);
    case "/api/session/switch":
      return handleSessionSwitch(request, env, input);
    case "/api/session/remove":
      return handleSessionRemove(request, env, input);
    case "/api/session/logout-all":
      return handleSessionLogoutAll(request, env);
    case "/api/login":
      return handlePasswordLogin(request, env, input);
    case "/api/register":
      return handleRegister(request, env, input);
    case "/api/register/verify":
      return handleVerifyRegister(request, env, input);
    case "/api/register/resend":
      return handleResendRegisterEmail(request, env, input);
    case "/api/verify-email/send":
      return handleSendVerifyEmail(request, env, input);
    case "/api/verify-email/confirm":
      return handleConfirmVerifyEmail(request, env, input);
    case "/api/forgot-password":
      return handleForgotPassword(request, env, input);
    case "/api/reset-password":
      return handleResetPassword(request, env, input);
    case "/api/complete":
      return handleCompleteOnboarding(request, env, input);
    case "/api/passkeys/login/options":
      return handlePasskeyLoginOptions(request, env, input);
    case "/api/passkeys/login/verify":
      return handlePasskeyLoginVerify(request, env, input);
    case "/api/passkeys/register/options":
      return handlePasskeyRegisterOptions(request, env);
    case "/api/passkeys/register/verify":
      return handlePasskeyRegisterVerify(request, env, input);
    default:
      return json({ error: "NOT_FOUND" }, 404);
  }
}
