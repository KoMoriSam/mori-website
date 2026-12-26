import {
  findAuthProvider,
  isValidOtpCode,
  normalizePasskeyName,
} from "../../shared/auth-providers.js";
import { validatePassword } from "../../shared/password.js";
import { normalizeEmail } from "../../shared/users.js";
import {
  clearPendingOtpChallenges,
  consumeOtpChallenge,
  findPendingOtpChallenge,
  invalidateOtpChallenge,
  issueOtpChallenge,
} from "./challenges.js";
import { getEmailDeliveryStatus, sendAuthEmail } from "./email.js";
import { json } from "../lib/auth-http.js";
import {
  beginPasskeyRegistration,
  finishPasskeyRegistration,
} from "./passkey.js";
import { hashPassword, verifyPassword } from "./password.js";
import {
  revokeAllUserSessions,
} from "./session.js";
import { isUniqueConstraintError } from "./uid.js";

async function enforceSecurityRateLimit(request, env, bucket) {
  if (!env.AUTH_PASSWORD_LIMIT) return null;
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const result = await env.AUTH_PASSWORD_LIMIT.limit({ key: `${bucket}:${ip}` });
  if (!result.success) {
    return json({ error: "AUTH_RATE_LIMITED" }, 429, { "Retry-After": "60" });
  }
  return null;
}

export async function handleAccountSecurity(env, request, session, url, input) {
  const db = env.AUTH_DB;
  const now = Date.now();
  const payload = input && typeof input === "object" ? input : {};

  if (url.pathname === "/api/account/password") {
    if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    const limited = await enforceSecurityRateLimit(request, env, "account-password");
    if (limited) return limited;

    const row = await db.prepare(
      "SELECT email, email_verified_at AS emailVerifiedAt, username, nickname, password_hash AS passwordHash FROM users WHERE id = ?",
    ).bind(session.id).first();
    if (!row) return json({ error: "LOGIN_REQUIRED" }, 401);

    if (row.passwordHash) {
      const matched = await verifyPassword(String(payload.currentPassword || ""), row.passwordHash, env);
      if (!matched) return json({ error: "INVALID_CURRENT_PASSWORD" }, 400);
    }

    if (!row.email) return json({ error: "EMAIL_REQUIRED" }, 400);
    if (!row.emailVerifiedAt) return json({ error: "EMAIL_VERIFICATION_REQUIRED" }, 400);

    const identRows = await db.prepare(
      "SELECT login FROM identities WHERE user_id = ?",
    ).bind(session.id).all();
    const passwordCheck = validatePassword(payload.newPassword, {
      email: row.email,
      username: row.username,
      nickname: row.nickname,
      logins: (identRows?.results || []).map((item) => item.login),
    });
    if (!passwordCheck.ok) {
      return json({ error: "INVALID_PASSWORD", reason: passwordCheck.reason }, 400);
    }

    const passwordHash = await hashPassword(payload.newPassword, env);
    const updated = await db.prepare(`
      UPDATE users
      SET password_hash = ?,
          password_updated_at = ?,
          onboarding_dismissed_at = NULL,
          updated_at = ?
      WHERE id = ? AND email = ? AND email_verified_at IS NOT NULL
      RETURNING id
    `).bind(passwordHash, now, now, session.id, row.email).first();
    if (!updated) return json({ error: "EMAIL_VERIFICATION_REQUIRED" }, 400);

    if (row.passwordHash) {
      await revokeAllUserSessions(db, session.id, { exceptFamily: session.family, now });
    }
    return json({ ok: true, email: row.email, passwordUpdatedAt: now });
  }

  if (url.pathname === "/api/account/email/change") {
    if (request.method === "DELETE") {
      await clearPendingOtpChallenges(env, { kind: "email_change", userId: session.id, now });
      return json({ ok: true });
    }
    if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    const limited = await enforceSecurityRateLimit(request, env, "account-email-change");
    if (limited) return limited;

    const emailCheck = normalizeEmail(payload.email);
    if (!emailCheck.ok || !emailCheck.value) return json({ error: "INVALID_EMAIL" }, 400);

    const row = await db.prepare(
      "SELECT email, email_verified_at AS emailVerifiedAt, password_hash AS passwordHash FROM users WHERE id = ?",
    ).bind(session.id).first();
    if (!row) return json({ error: "LOGIN_REQUIRED" }, 401);
    if (row.passwordHash) {
      const matched = await verifyPassword(String(payload.currentPassword || ""), row.passwordHash, env);
      if (!matched) return json({ error: "INVALID_CURRENT_PASSWORD" }, 400);
    }

    if (
      row.email &&
      row.emailVerifiedAt &&
      row.email.toLowerCase() === emailCheck.value.toLowerCase()
    ) {
      return json({ ok: true, email: row.email, unchanged: true });
    }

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

    const taken = await db.prepare(
      "SELECT id FROM users WHERE lower(email) = lower(?) AND id != ?",
    ).bind(emailCheck.value, session.id).first();
    if (taken) return json({ error: "EMAIL_TAKEN" }, 409);

    const otp = await issueOtpChallenge(env, {
      kind: "email_change",
      userId: session.id,
      email: emailCheck.value,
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
        kind: "email_change",
        code: otp.code,
        locale: payload.locale || session.locale || "zh-CN",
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

    return json({
      ok: true,
      pendingEmail: emailCheck.value,
      verificationSent: true,
      expiresAt: otp.expiresAt,
    });
  }

  if (url.pathname === "/api/account/email/verify/send") {
    if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    const limited = await enforceSecurityRateLimit(request, env, "account-email-verify");
    if (limited) return limited;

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

    const targetPending =
      payload.target === "pending" ||
      (payload.target !== "current" && Boolean(session.emailVerifiedAt || !session.email));
    if (targetPending) {
      const pending = await findPendingOtpChallenge(env, {
        kind: "email_change",
        userId: session.id,
        now,
      });
      if (!pending) return json({ error: "OTP_EXPIRED" }, 400);
      const otp = await issueOtpChallenge(env, {
        kind: "email_change",
        userId: session.id,
        email: pending.email,
        now,
      });
      if (!otp.ok) {
        return json({ error: otp.error, retryAfter: otp.retryAfter }, 429, {
          "Retry-After": String(otp.retryAfter),
        });
      }
      try {
        await sendAuthEmail(env, {
          to: pending.email,
          kind: "email_change",
          code: otp.code,
          locale: payload.locale || session.locale || "zh-CN",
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
      return json({ ok: true, pendingEmail: pending.email, expiresAt: otp.expiresAt });
    }

    if (!session.email) return json({ error: "EMAIL_REQUIRED" }, 400);
    if (session.emailVerifiedAt) return json({ ok: true, alreadyVerified: true });

    const otp = await issueOtpChallenge(env, {
      kind: "email_verify",
      userId: session.id,
      email: session.email,
      now,
    });
    if (!otp.ok) {
      return json({ error: otp.error, retryAfter: otp.retryAfter }, 429, {
        "Retry-After": String(otp.retryAfter),
      });
    }
    try {
      await sendAuthEmail(env, {
        to: session.email,
        kind: "email_verify",
        code: otp.code,
        locale: payload.locale || session.locale || "zh-CN",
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

  if (url.pathname === "/api/account/email/verify/confirm") {
    if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    const limited = await enforceSecurityRateLimit(request, env, "account-email-confirm");
    if (limited) return limited;
    if (!isValidOtpCode(payload.code)) return json({ error: "OTP_INVALID" }, 400);

    const pending =
      payload.target !== "current"
        ? await findPendingOtpChallenge(env, { kind: "email_change", userId: session.id, now })
        : null;
    if (pending) {
      const outcome = await consumeOtpChallenge(env, {
        kind: "email_change",
        userId: session.id,
        email: pending.email,
        code: payload.code,
        now,
      });
      if (!outcome.ok) return json({ error: outcome.error }, 400);

      const taken = await db.prepare(
        "SELECT id FROM users WHERE lower(email) = lower(?) AND id != ?",
      ).bind(pending.email, session.id).first();
      if (taken) return json({ error: "EMAIL_TAKEN" }, 409);

      try {
        await db.prepare(
          "UPDATE users SET email = ?, email_verified_at = ?, updated_at = ? WHERE id = ?",
        ).bind(pending.email, now, now, session.id).run();
      } catch (error) {
        if (isUniqueConstraintError(error, "email")) return json({ error: "EMAIL_TAKEN" }, 409);
        throw error;
      }
      await clearPendingOtpChallenges(env, { kind: "email_change", userId: session.id, now });
      return json({ ok: true, email: pending.email, emailVerifiedAt: now, changed: true });
    }

    if (!session.email) return json({ error: "EMAIL_REQUIRED" }, 400);

    const outcome = await consumeOtpChallenge(env, {
      kind: "email_verify",
      userId: session.id,
      email: session.email,
      code: payload.code,
      now,
    });
    if (!outcome.ok) return json({ error: outcome.error }, 400);

    const updated = await db.prepare(
      "UPDATE users SET email_verified_at = ?, updated_at = ? WHERE id = ? AND email = ? RETURNING id",
    ).bind(now, now, session.id, session.email).first();
    if (!updated) return json({ error: "OTP_INVALID" }, 400);
    return json({ ok: true, email: session.email, emailVerifiedAt: now, changed: false });
  }

  if (url.pathname === "/api/account/passkeys/register/options") {
    if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    const result = await beginPasskeyRegistration(env, session);
    if (!result.ok) return json({ error: result.error }, result.status);
    return json({ ok: true, challengeId: result.challengeId, options: result.options });
  }

  if (url.pathname === "/api/account/passkeys/register/verify") {
    if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    const result = await finishPasskeyRegistration(env, session, {
      challengeId: payload.challengeId,
      response: payload.response,
      name: payload.name,
      userAgent: request.headers.get("User-Agent") || "",
    });
    if (!result.ok) return json({ error: result.error }, result.status);
    await db.prepare(
      "UPDATE users SET onboarding_dismissed_at = NULL, updated_at = ? WHERE id = ?",
    ).bind(now, session.id).run();
    return json({ ok: true, passkey: result.passkey }, 201);
  }

  const passkeyMatch = /^\/api\/account\/passkeys\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
  if (passkeyMatch) {
    const [, passkeyId] = passkeyMatch;
    if (request.method === "PATCH") {
      const normalized = normalizePasskeyName(payload.name);
      if (!normalized.ok) return json({ error: "INVALID_PASSKEY_NAME" }, 400);
      const updated = await db.prepare(
        "UPDATE passkeys SET name = ? WHERE id = ? AND user_id = ? RETURNING id, name",
      ).bind(normalized.value, passkeyId, session.id).first();
      return updated ? json({ ok: true, passkey: updated }) : json({ error: "NOT_FOUND" }, 404);
    }
    if (request.method === "DELETE") {
      const deleted = await db.prepare(`
        DELETE FROM passkeys WHERE id = ? AND user_id = ?
          AND EXISTS (
            SELECT 1 FROM users u WHERE u.id = passkeys.user_id AND (
              u.password_hash IS NOT NULL
              OR EXISTS (SELECT 1 FROM identities i WHERE i.user_id = u.id)
              OR EXISTS (SELECT 1 FROM passkeys p WHERE p.user_id = u.id AND p.id != ?)
            )
          )
        RETURNING id
      `).bind(passkeyId, session.id, passkeyId).first();
      if (deleted) return json({ ok: true });
      const existing = await db.prepare("SELECT 1 FROM passkeys WHERE id = ? AND user_id = ?")
        .bind(passkeyId, session.id).first();
      return existing ? json({ error: "LAST_AUTH_METHOD" }, 409) : json({ error: "NOT_FOUND" }, 404);
    }
    return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  }

  const identityMatch = /^\/api\/account\/identities\/([a-z0-9_-]+)$/.exec(url.pathname);
  if (identityMatch) {
    if (request.method !== "DELETE") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    const [, provider] = identityMatch;
    if (!findAuthProvider(provider)) return json({ error: "NOT_FOUND" }, 404);

    const canUnlink = `EXISTS (
      SELECT 1 FROM users u WHERE u.id = ?
        AND (
          EXISTS (SELECT 1 FROM identities i WHERE i.user_id = u.id AND i.provider != ?)
          OR (u.email != '' AND u.email_verified_at IS NOT NULL
            AND (u.password_hash IS NOT NULL OR EXISTS (SELECT 1 FROM passkeys p WHERE p.user_id = u.id)))
        )
    )`;
    const statements = [
      db.prepare(`
        SELECT u.email, u.email_verified_at AS emailVerifiedAt
        FROM identities i JOIN users u ON u.id = i.user_id
        WHERE i.user_id = ? AND i.provider = ?
      `).bind(session.id, provider),
      db.prepare(`DELETE FROM oauth_credentials WHERE user_id = ? AND provider = ? AND ${canUnlink}`)
        .bind(session.id, provider, session.id, provider),
    ];
    if (provider === "github") {
      statements.push(
        db.prepare(`
          UPDATE users
          SET oauth_avatar_url = '',
              avatar_url = CASE WHEN avatar_source = 'oauth' THEN '' ELSE avatar_url END,
              updated_at = ?
          WHERE id = ? AND ${canUnlink}
            AND EXISTS (SELECT 1 FROM identities WHERE user_id = users.id AND provider = 'github')
        `).bind(now, session.id, session.id, provider),
      );
    }
    statements.push(db.prepare(`
      DELETE FROM identities WHERE user_id = ? AND provider = ? AND ${canUnlink} RETURNING provider
    `).bind(session.id, provider, session.id, provider));
    const results = await db.batch(statements);
    const existing = results[0];
    const deleted = results.at(-1);
    if (!deleted.results.length) {
      const row = existing.results[0];
      if (!row) return json({ error: "NOT_FOUND" }, 404);
      if (!row.email || !row.emailVerifiedAt)
        return json({ error: "UNLINK_LAST_IDENTITY_REQUIRES_EMAIL" }, 409);
      return json({ error: "LAST_AUTH_METHOD" }, 409);
    }
    return json({ ok: true });
  }

  if (url.pathname === "/api/account/oauth/github") {
    if (request.method !== "DELETE") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    await db
      .prepare("DELETE FROM oauth_credentials WHERE user_id = ? AND provider = 'github'")
      .bind(session.id)
      .run();
    return json({ ok: true });
  }

  return null;
}
