import { isValidOtpCode } from "../../shared/auth-providers.js";
import { validatePassword } from "../../shared/password.js";
import { normalizeEmail, normalizeNickname, normalizeUsername } from "../../shared/users.js";
import { consumeOtpChallenge, invalidateOtpChallenge, issueOtpChallenge } from "./challenges.js";
import { getEmailDeliveryStatus, sendAuthEmail } from "./email.js";
import { enforcePasswordRateLimit, finishWithGrant } from "./first-party-session.js";
import { json } from "../lib/auth-http.js";
import { hashPassword } from "./password.js";
import { resolveCenterVault } from "./session.js";
import { isUniqueConstraintError } from "./uid.js";

async function sendCompletionCode(env, session, email, locale) {
  const status = await getEmailDeliveryStatus(env);
  if (status.quotaPaused) {
    return json({
      error: "EMAIL_QUOTA_EXCEEDED", reason: status.pauseReason, pausedUntil: status.pausedUntil,
    }, 503);
  }
  if (!status.configured) return json({ error: "EMAIL_DELIVERY_UNAVAILABLE" }, 503);
  const otp = await issueOtpChallenge(env, { kind: "email_change", userId: session.id, email });
  if (!otp.ok) {
    return json({ error: otp.error, retryAfter: otp.retryAfter }, 429, {
      "Retry-After": String(otp.retryAfter),
    });
  }
  try {
    await sendAuthEmail(env, { to: email, kind: "email_verify", code: otp.code, locale: locale || session.locale });
  } catch (error) {
    await invalidateOtpChallenge(env, otp.id);
    if (error.code === "EMAIL_QUOTA_EXCEEDED") {
      return json({
        error: error.code, reason: error.pauseReason, pausedUntil: error.pausedUntil,
      }, 503);
    }
    return json({ error: error.code || "EMAIL_SEND_FAILED" }, error.status || 502);
  }
  return json({ ok: true, verificationRequired: true, email, expiresAt: otp.expiresAt }, 202);
}

export async function handleCompleteOnboarding(request, env, input) {
  const limited = await enforcePasswordRateLimit(request, env, "complete");
  if (limited) return limited;
  const { active: central } = await resolveCenterVault(env, request);
  if (!central) return json({ error: "LOGIN_REQUIRED" }, 401);
  if (central.restriction) {
    return json({ error: "ACCOUNT_DISABLED", ...central.restriction }, 403);
  }

  const now = Date.now();
  const db = env.AUTH_DB;
  const assignments = [];
  const bindings = [];

  let targetUsername = central.username || null;
  if (typeof input.username === "string" && input.username.trim()) {
    const check = normalizeUsername(input.username, { isOwner: central.isOwner });
    if (!check.ok || !check.value) return json({ error: "INVALID_USERNAME", reason: check.reason || "format" }, 400);
    if (check.value.toLowerCase() !== (central.username || "").toLowerCase()) {
      const taken = await db.prepare(
        "SELECT id FROM users WHERE lower(username) = lower(?) AND id != ?",
      ).bind(check.value, central.id).first();
      if (taken) return json({ error: "USERNAME_TAKEN" }, 409);
      assignments.push("username = ?");
      bindings.push(check.value);
    }
    targetUsername = check.value;
  }

  let effectiveNickname = central.nickname || "";
  if (Object.hasOwn(input, "nickname")) {
    if (input.nickname !== null && typeof input.nickname !== "string") {
      return json({ error: "INVALID_NICKNAME" }, 400);
    }
    const check = normalizeNickname(input.nickname);
    if (!check.ok) return json({ error: "INVALID_NICKNAME" }, 400);
    const nextNickname = check.value || null;
    if (nextNickname !== (central.nickname || null)) {
      assignments.push("nickname = ?");
      bindings.push(nextNickname);
    }
    if (nextNickname === null && targetUsername && central.name !== targetUsername) {
      assignments.push("name = ?");
      bindings.push(targetUsername);
    }
    effectiveNickname = nextNickname || "";
  }

  if (!targetUsername) return json({ error: "INVALID_USERNAME", reason: "required" }, 400);

  const emailInput = input.email === undefined ? null : normalizeEmail(input.email);
  if (emailInput && !emailInput.value) return json({ error: "INVALID_EMAIL" }, 400);
  const targetEmail = emailInput?.value ?? central.email;
  const verifyEmail = Boolean(emailInput && (targetEmail !== central.email?.toLowerCase() || !central.emailVerifiedAt));
  if (input.password !== undefined && typeof input.password !== "string")
    return json({ error: "INVALID_PASSWORD" }, 400);
  if (input.password) {
    if (!targetEmail || (!central.emailVerifiedAt && !verifyEmail))
      return json({ error: "EMAIL_VERIFICATION_REQUIRED" }, 400);
    const check = validatePassword(input.password, {
      email: targetEmail,
      username: targetUsername,
      nickname: effectiveNickname,
      login: central.login,
    });
    if (!check.ok) return json({ error: "INVALID_PASSWORD", reason: check.reason }, 400);
  }

  if (verifyEmail) {
    const taken = await db.prepare("SELECT 1 FROM users WHERE lower(email) = ? AND id != ?")
      .bind(targetEmail, central.id).first();
    if (taken) return json({ error: "EMAIL_TAKEN" }, 409);
    if (!input.code) return sendCompletionCode(env, central, targetEmail, input.locale);
    if (!isValidOtpCode(input.code)) return json({ error: "OTP_INVALID" }, 400);
    const outcome = await consumeOtpChallenge(env, {
      kind: "email_change", userId: central.id, email: targetEmail, code: input.code, now,
    });
    if (!outcome.ok) return json({ error: outcome.error }, 400);
    assignments.push("email = ?", "email_verified_at = ?");
    bindings.push(targetEmail, now);
  }

  if (input.password) {
    assignments.push("password_hash = ?", "password_updated_at = ?");
    bindings.push(await hashPassword(input.password, env), now);
  }

  if (assignments.length) {
    assignments.push("updated_at = ?");
    bindings.push(now, central.id);
    const emailGuard = input.password && !verifyEmail ? " AND email = ? AND email_verified_at IS NOT NULL" : "";
    if (emailGuard) bindings.push(central.email);
    try {
      const updated = await db.prepare(`
        UPDATE users SET ${assignments.join(", ")} WHERE id = ?${emailGuard} RETURNING id
      `).bind(...bindings).first();
      if (!updated && input.password) return json({ error: "EMAIL_VERIFICATION_REQUIRED" }, 400);
    } catch (error) {
      if (isUniqueConstraintError(error, "email")) return json({ error: "EMAIL_TAKEN" }, 409);
      if (isUniqueConstraintError(error, "username")) return json({ error: "USERNAME_TAKEN" }, 409);
      throw error;
    }
  }

  const redirectTo = input.issueGrant === false
    ? null
    : await finishWithGrant(env, central.family, input.challenge, input.returnTo);
  return json({ ok: true, ...(redirectTo && { redirectTo }) });
}

