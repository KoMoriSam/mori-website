const TEMPLATES = {
  "zh-CN": {
    brand: "远方之森（komori.cc）",
    verifySubject: "验证你的邮箱 · 远方之森（komori.cc）",
    resetSubject: "重置你的登录密码 · 远方之森（komori.cc）",
    changeSubject: "确认修改登录邮箱 · 远方之森（komori.cc）",
    verifyLead: "你正在验证远方之森账号邮箱，请在页面输入以下 6 位验证码：",
    resetLead:
      "你正在重置远方之森账号的登录密码，请在页面输入以下 6 位验证码：",
    changeLead:
      "你正在修改远方之森账号的登录邮箱，请在页面输入以下 6 位验证码：",
    expires:
      "验证码 10 分钟内有效，单次使用后立即失效，请不要将验证码泄露给他人。",
    ignore: "如果这不是你本人的操作，请忽略此邮件。",
  },
  en: {
    brand: "komori.cc",
    verifySubject: "Verify your email · komori.cc",
    resetSubject: "Reset your password · komori.cc",
    changeSubject: "Confirm your new email · komori.cc",
    verifyLead: "Use the 6-digit code below to verify your email address:",
    resetLead: "Use the 6-digit code below to reset your password:",
    changeLead: "Use the 6-digit code below to confirm your new email address:",
    expires:
      "This code expires in 10 minutes and can only be used once. DO NOT share this code with anyone.",
    ignore: "If you did not request this, you can safely ignore this email.",
  },
  fr: {
    brand: "komori.cc",
    verifySubject: "Vérifiez votre e-mail · komori.cc",
    resetSubject: "Réinitialisez votre mot de passe · komori.cc",
    changeSubject: "Confirmez votre nouvelle adresse e-mail · komori.cc",
    verifyLead:
      "Utilisez le code à 6 chiffres ci-dessous pour vérifier votre adresse e-mail :",
    resetLead:
      "Utilisez le code à 6 chiffres ci-dessous pour réinitialiser votre mot de passe :",
    changeLead:
      "Utilisez le code à 6 chiffres ci-dessous pour confirmer votre nouvelle adresse e-mail :",
    expires:
      "Ce code expire dans 10 minutes et n’est utilisable qu’une seule fois. NE PARTAGEZ PAS ce code avec qui que ce soit.",
    ignore:
      "Si vous n’êtes pas à l’origine de cette demande, ignorez cet e-mail.",
  },
  si: {
    brand: "komori.cc",
    verifySubject: "ඔබේ විද්‍යුත් තැපෑල තහවුරු කරන්න · komori.cc",
    resetSubject: "මුරපදය යළි සකසන්න · komori.cc",
    changeSubject: "නව විද්‍යුත් තැපෑල තහවුරු කරන්න · komori.cc",
    verifyLead:
      "ඔබේ විද්‍යුත් තැපෑල තහවුරු කිරීමට පහත අංක 6 කේතය භාවිතා කරන්න:",
    resetLead: "ඔබේ මුරපදය යළි සැකසීමට පහත අංක 6 කේතය භාවිතා කරන්න:",
    changeLead:
      "ඔබේ නව විද්‍යුත් තැපෑල තහවුරු කිරීමට පහත අංක 6 කේතය භාවිතා කරන්න:",
    expires:
      "මෙම කේතය මිනිත්තු 10 කින් කල් ඉකුත් වන අතර එක් වරක් පමණක් භාවිතා කළ හැකිය. මෙම කේතය සම්බන්ධතා නොදීමට කරුණාකර නොසලකා හරින්න.",
    ignore: "මෙය ඔබ විසින් සිදු නොකළ ඉල්ලීමක් නම් කරුණාකර නොසලකා හරින්න.",
  },
};

const QUOTA_SETTING_KEY = "email_quota_state";
export const DEFAULT_RESEND_DAILY_LIMIT = 100;
export const DEFAULT_RESEND_MONTHLY_LIMIT = 3000;

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function resolveTemplate(locale) {
  if (typeof locale === "string" && Object.hasOwn(TEMPLATES, locale)) {
    return TEMPLATES[locale];
  }
  if (typeof locale === "string" && locale.startsWith("zh"))
    return TEMPLATES["zh-CN"];
  return TEMPLATES.en;
}

function positiveLimit(raw, fallback) {
  const parsed = Number.parseInt(String(raw ?? ""), 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function nonNegativeInt(raw) {
  const parsed = Number.parseInt(String(raw ?? ""), 10);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function utcDayKey(now) {
  return new Date(now).toISOString().slice(0, 10);
}

function utcMonthKey(now) {
  return new Date(now).toISOString().slice(0, 7);
}

function nextUtcDayStart(now) {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}

function nextUtcMonthStart(now) {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
}

export function getEmailDeliveryMode(env) {
  if (
    env?.EMAIL &&
    typeof env.EMAIL.send === "function" &&
    env.MORI_EMAIL_FROM
  ) {
    return "cloudflare";
  }
  if (env?.RESEND_API_KEY && env.MORI_EMAIL_FROM) {
    return "resend";
  }
  if (env?.MORI_ENV === "local") {
    return "local";
  }
  return "none";
}

export function isEmailDeliveryConfigured(env) {
  return getEmailDeliveryMode(env) !== "none";
}

async function readQuotaState(env, now) {
  const day = utcDayKey(now);
  const month = utcMonthKey(now);
  const base = {
    day,
    dayUsed: 0,
    month,
    monthUsed: 0,
    pausedUntil: 0,
    pauseReason: null,
  };
  if (!env?.AUTH_DB) return base;
  const row = await env.AUTH_DB.prepare(
    "SELECT value FROM auth_settings WHERE key = ?",
  )
    .bind(QUOTA_SETTING_KEY)
    .first();
  if (!row?.value) return base;
  let parsed;
  try {
    parsed = JSON.parse(row.value);
  } catch {
    return base;
  }
  const dayUsed =
    parsed?.day === day ? (nonNegativeInt(parsed.dayUsed) ?? 0) : 0;
  const monthUsed =
    parsed?.month === month ? (nonNegativeInt(parsed.monthUsed) ?? 0) : 0;
  const pausedUntil =
    Number.isFinite(parsed?.pausedUntil) && parsed.pausedUntil > now
      ? parsed.pausedUntil
      : 0;
  const pauseReason = pausedUntil
    ? parsed?.pauseReason === "monthly"
      ? "monthly"
      : "daily"
    : null;
  return { day, dayUsed, month, monthUsed, pausedUntil, pauseReason };
}

async function writeQuotaState(env, state, now) {
  if (!env?.AUTH_DB) return;
  await env.AUTH_DB.prepare(
    `
    INSERT INTO auth_settings (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `,
  )
    .bind(QUOTA_SETTING_KEY, JSON.stringify(state), now)
    .run();
}

export async function getEmailDeliveryStatus(env, now = Date.now()) {
  const mode = getEmailDeliveryMode(env);
  if (mode !== "resend") {
    return {
      mode,
      configured: mode !== "none",
      available: mode !== "none",
      quotaPaused: false,
      pauseReason: null,
      pausedUntil: null,
    };
  }
  const dailyLimit = positiveLimit(
    env.MORI_EMAIL_DAILY_LIMIT,
    DEFAULT_RESEND_DAILY_LIMIT,
  );
  const monthlyLimit = positiveLimit(
    env.MORI_EMAIL_MONTHLY_LIMIT,
    DEFAULT_RESEND_MONTHLY_LIMIT,
  );
  const state = await readQuotaState(env, now);
  const monthlyExhausted =
    state.monthUsed >= monthlyLimit || state.pauseReason === "monthly";
  const dailyExhausted =
    state.dayUsed >= dailyLimit || state.pauseReason === "daily";
  const quotaPaused =
    monthlyExhausted || dailyExhausted || state.pausedUntil > now;
  const pauseReason = !quotaPaused
    ? null
    : monthlyExhausted
      ? "monthly"
      : "daily";
  const pausedUntil = !quotaPaused
    ? null
    : Math.max(
        state.pausedUntil || 0,
        monthlyExhausted ? nextUtcMonthStart(now) : nextUtcDayStart(now),
      );
  return {
    mode,
    configured: true,
    available: !quotaPaused,
    quotaPaused,
    pauseReason,
    pausedUntil,
    dailyUsed: state.dayUsed,
    dailyLimit,
    monthlyUsed: state.monthUsed,
    monthlyLimit,
  };
}

function quotaExceededError(pauseReason, pausedUntil) {
  return Object.assign(new Error("EMAIL_QUOTA_EXCEEDED"), {
    status: 503,
    code: "EMAIL_QUOTA_EXCEEDED",
    pauseReason,
    pausedUntil,
  });
}

function renderMessage(kind, code, locale) {
  const copy = resolveTemplate(locale);
  const subject =
    kind === "password_reset"
      ? copy.resetSubject
      : kind === "email_change"
        ? copy.changeSubject
        : copy.verifySubject;
  const lead =
    kind === "password_reset"
      ? copy.resetLead
      : kind === "email_change"
        ? copy.changeLead
        : copy.verifyLead;
  const text = `${lead}\n\n${code}\n\n${copy.expires}\n${copy.ignore}\n`;
  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#f5f5f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1c1917;">
    <div style="max-width:480px;margin:0 auto;background:#ffffff;border:1px solid #e7e5e4;border-radius:12px;padding:28px;">
      <p style="margin:0 0 12px;font-size:13px;color:#78716c;">${escapeHtml(copy.brand)}</p>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.6;">${escapeHtml(lead)}</p>
      <div style="margin:0 0 20px;padding:16px;border-radius:8px;background:#fafaf9;border:1px solid #e7e5e4;text-align:center;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:28px;font-weight:700;letter-spacing:0.28em;color:#0c0a09;">
        ${escapeHtml(code)}
      </div>
      <p style="margin:0 0 8px;font-size:13px;color:#57534e;">${escapeHtml(copy.expires)}</p>
      <p style="margin:0;font-size:12px;color:#78716c;">${escapeHtml(copy.ignore)}</p>
    </div>
  </body>
</html>`;
  return { subject, text, html, brand: copy.brand };
}

export async function sendAuthEmail(
  env,
  { to, kind, code, locale = "zh-CN", now = Date.now() },
) {
  const mode = getEmailDeliveryMode(env);
  if (mode === "none") return { sent: false, mode };
  const message = renderMessage(kind, code, locale);

  if (mode === "local") {
    console.log(`[mori-auth:local-email] to=${to} kind=${kind} code=${code}`);
    return { sent: true, mode, code };
  }

  if (mode === "cloudflare") {
    await env.EMAIL.send({
      to,
      from: {
        email: env.MORI_EMAIL_FROM,
        name: env.MORI_EMAIL_FROM_NAME || message.brand,
      },
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
    return { sent: true, mode };
  }

  const status = await getEmailDeliveryStatus(env, now);
  if (status.quotaPaused) {
    throw quotaExceededError(status.pauseReason, status.pausedUntil);
  }

  const fromName = env.MORI_EMAIL_FROM_NAME || message.brand;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    signal: AbortSignal.timeout(10_000),
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: `${fromName} <${env.MORI_EMAIL_FROM}>`,
      to: [to],
      subject: message.subject,
      text: message.text,
      html: message.html,
    }),
  });

  const headerDaily = nonNegativeInt(
    response.headers.get("x-resend-daily-quota"),
  );
  const headerMonthly = nonNegativeInt(
    response.headers.get("x-resend-monthly-quota"),
  );

  if (!response.ok) {
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    const errName = String(payload?.name || "").toLowerCase();
    const errMsg = String(payload?.message || "").toLowerCase();
    const isMonthlyQuota =
      response.status === 429 &&
      (errName === "monthly_quota_exceeded" || errMsg.includes("monthly"));
    const isDailyQuota =
      response.status === 429 &&
      (errName === "daily_quota_exceeded" || errMsg.includes("daily"));

    if (isMonthlyQuota || isDailyQuota) {
      const pauseReason = isMonthlyQuota ? "monthly" : "daily";
      const pausedUntil = isMonthlyQuota
        ? nextUtcMonthStart(now)
        : nextUtcDayStart(now);
      await writeQuotaState(
        env,
        {
          day: utcDayKey(now),
          dayUsed: isDailyQuota
            ? status.dailyLimit
            : Math.max(status.dailyUsed, headerDaily ?? 0),
          month: utcMonthKey(now),
          monthUsed: isMonthlyQuota
            ? status.monthlyLimit
            : Math.max(status.monthlyUsed, headerMonthly ?? 0),
          pausedUntil,
          pauseReason,
        },
        now,
      );
      console.warn(
        JSON.stringify({
          event: "resend_quota_paused",
          reason: pauseReason,
          pausedUntil,
        }),
      );
      throw quotaExceededError(pauseReason, pausedUntil);
    }

    console.error(
      JSON.stringify({
        event: "resend_email_failed",
        status: response.status,
        name: payload?.name || "",
        message: payload?.message || "",
      }),
    );
    throw Object.assign(new Error("EMAIL_SEND_FAILED"), {
      status: 502,
      code: "EMAIL_SEND_FAILED",
    });
  }

  const nextDayUsed = Math.max(status.dailyUsed + 1, headerDaily ?? 0);
  const nextMonthUsed = Math.max(status.monthlyUsed + 1, headerMonthly ?? 0);
  const reachedMonthly = nextMonthUsed >= status.monthlyLimit;
  const reachedDaily = nextDayUsed >= status.dailyLimit;
  await writeQuotaState(
    env,
    {
      day: utcDayKey(now),
      dayUsed: nextDayUsed,
      month: utcMonthKey(now),
      monthUsed: nextMonthUsed,
      pausedUntil: reachedMonthly
        ? nextUtcMonthStart(now)
        : reachedDaily
          ? nextUtcDayStart(now)
          : 0,
      pauseReason: reachedMonthly ? "monthly" : reachedDaily ? "daily" : null,
    },
    now,
  );
  return { sent: true, mode };
}
