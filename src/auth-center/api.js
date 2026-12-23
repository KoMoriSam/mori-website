const basePath = import.meta.env.BASE_URL.replace(/\/+$/, "");
const PREFIX = basePath || (import.meta.env.DEV ? "/auth-center" : "");

const API_BASE = `${PREFIX}/api`;
const OAUTH_BASE = PREFIX;
export const DEV_OUTBOX_URL = `${PREFIX}/dev/outbox`;

export async function authRequest(path, { method = "GET", body, signal } = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    method,
    cache: "no-store",
    credentials: "same-origin",
    signal: signal || AbortSignal.timeout(15_000),
    ...(body !== undefined && {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    throw Object.assign(new Error(payload?.error || "REQUEST_FAILED"), {
      status: response.status,
      code: payload?.error || "REQUEST_FAILED",
      reason: payload?.reason || "",
      payload,
    });
  }
  return payload;
}

export async function uploadAuthAvatar(blob, fileName = "avatar.webp") {
  const response = await fetch(`${API_BASE}/avatar`, {
    method: "POST",
    cache: "no-store",
    credentials: "same-origin",
    signal: AbortSignal.timeout(20_000),
    headers: {
      "Content-Type": blob.type || "image/webp",
      "X-Media-Name": encodeURIComponent(fileName),
      "X-Media-Size": String(blob.size),
    },
    body: blob,
  });
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    throw Object.assign(new Error(payload?.error || "REQUEST_FAILED"), {
      status: response.status,
      code: payload?.error || "REQUEST_FAILED",
      payload,
    });
  }
  return payload;
}

export async function deleteAuthAvatar() {
  return authRequest("/avatar", { method: "DELETE" });
}

export function buildOAuthStartUrl(provider, { challenge, returnTo, switchAccount, reauthorize } = {}) {
  const params = new URLSearchParams();
  if (challenge) params.set("challenge", challenge);
  if (returnTo) params.set("return", returnTo);
  if (switchAccount) params.set("switch", "1");
  if (reauthorize) params.set("reauthorize", "1");
  return `${OAUTH_BASE}/oauth/${encodeURIComponent(provider)}/start?${params}`;
}

export function mapAuthErrorKey(code, reason = "") {
  if (code === "INVALID_PASSWORD") {
    if (reason === "too_weak") return "authCenter.errors.passwordTooWeak";
    if (reason === "needs_variety") return "authCenter.errors.passwordNeedsVariety";
    if (reason === "too_long") return "authCenter.errors.passwordTooLong";
    if (reason === "too_short") return "authCenter.errors.passwordTooShort";
    return "authCenter.errors.invalidPassword";
  }
  const map = {
    INVALID_CREDENTIALS: "authCenter.errors.invalidCredentials",
    ACCOUNT_DISABLED: "authCenter.errors.accountDisabled",
    AUTH_RATE_LIMITED: "authCenter.errors.rateLimited",
    INVALID_EMAIL: "authCenter.errors.invalidEmail",
    EMAIL_TAKEN: "authCenter.errors.emailTaken",
    EMAIL_REQUIRED: "authCenter.errors.emailRequired",
    INVALID_NICKNAME: "authCenter.errors.invalidNickname",
    INVALID_USERNAME: "authCenter.errors.invalidUsername",
    USERNAME_TAKEN: "authCenter.errors.usernameTaken",
    OTP_INVALID: "authCenter.errors.otpInvalid",
    OTP_EXPIRED: "authCenter.errors.otpExpired",
    OTP_COOLDOWN: "authCenter.errors.otpCooldown",
    EMAIL_DELIVERY_UNAVAILABLE: "authCenter.errors.emailDeliveryUnavailable",
    EMAIL_QUOTA_EXCEEDED: "authCenter.errors.emailQuotaExceeded",
    EMAIL_SEND_FAILED: "authCenter.errors.emailSendFailed",
    EMAIL_VERIFICATION_REQUIRED: "authCenter.errors.emailVerificationRequired",
    PASSKEY_CHALLENGE_EXPIRED: "authCenter.errors.passkeyExpired",
    PASSKEY_VERIFICATION_FAILED: "authCenter.errors.passkeyFailed",
    PASSKEY_NOT_FOUND: "authCenter.errors.passkeyNotFound",
    PASSKEY_ALREADY_REGISTERED: "authCenter.errors.passkeyAlreadyRegistered",
    PASSKEY_LIMIT_REACHED: "authCenter.errors.passkeyLimitReached",
    PASSKEY_CANCELLED: "authCenter.errors.passkeyCancelled",
    PASSKEY_UNSUPPORTED: "authCenter.errors.passkeyUnsupported",
    MEDIA_UNAVAILABLE: "account.errors.mediaUnavailable",
    MEDIA_TOO_LARGE: "account.errors.mediaTooLarge",
    MEDIA_UNSUPPORTED_TYPE: "account.errors.mediaUnsupportedType",
    MEDIA_INVALID_FILE: "account.errors.mediaInvalidFile",
    MEDIA_RATE_LIMITED: "account.errors.mediaRateLimited",
    LOGIN_REQUIRED: "authCenter.errors.sessionExpired",
    PROVIDER_ALREADY_LINKED: "authCenter.errors.providerAlreadyLinked",
    PENDING_OAUTH_EXPIRED: "authCenter.errors.pendingExpired",
    PROVIDER_UNSUPPORTED: "authCenter.errors.providerUnavailable",
    PROVIDER_NOT_CONFIGURED: "authCenter.errors.providerUnavailable",
    email_exists: "authCenter.errors.oauthEmailExists",
  };
  return map[code] || "authCenter.errors.generic";
}
