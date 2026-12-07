import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  evaluatePasswordStrength,
  validatePassword,
} from "./password.js";

export {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  evaluatePasswordStrength,
  validatePassword,
};

export const AUTH_PROVIDERS = Object.freeze([
  Object.freeze({
    id: "github",
    icon: "ri-github-fill",
    brandBg: "#24292f",
    brandFg: "#ffffff",
    brandBorder: "#30363d",
    implemented: true,
    storesCredentials: true,
    callbackMethod: "GET",
    handlePrefix: "@",
    supportsComments: true,
  }),
  Object.freeze({
    id: "google",
    icon: "ri-google-fill",
    brandBg: "#4285f4",
    brandFg: "#ffffff",
    brandBorder: "#3b78e7",
    implemented: true,
    storesCredentials: false,
    callbackMethod: "GET",
    handlePrefix: "",
    supportsComments: false,
  }),
  Object.freeze({
    id: "discord",
    icon: "ri-discord-fill",
    brandBg: "#5865f2",
    brandFg: "#ffffff",
    brandBorder: "#4752c4",
    implemented: true,
    storesCredentials: false,
    callbackMethod: "GET",
    handlePrefix: "@",
    supportsComments: false,
  }),
  Object.freeze({
    id: "apple",
    icon: "ri-apple-fill",
    brandBg: "#000000",
    brandFg: "#ffffff",
    brandBorder: "#333333",
    implemented: true,
    storesCredentials: false,
    callbackMethod: "POST",
    handlePrefix: "",
    supportsComments: false,
  }),
  Object.freeze({
    id: "microsoft",
    icon: "ri-microsoft-fill",
    brandBg: "#2f2f2f",
    brandFg: "#ffffff",
    brandBorder: "#454545",
    implemented: true,
    storesCredentials: false,
    callbackMethod: "GET",
    handlePrefix: "",
    supportsComments: false,
  }),
  Object.freeze({
    id: "qq",
    icon: "ri-qq-fill",
    brandBg: "#12b7f5",
    brandFg: "#ffffff",
    brandBorder: "#0da3dc",
    implemented: true,
    storesCredentials: false,
    callbackMethod: "GET",
    handlePrefix: "",
    supportsComments: false,
  }),
  Object.freeze({
    id: "wechat",
    icon: "ri-wechat-fill",
    brandBg: "#07c160",
    brandFg: "#ffffff",
    brandBorder: "#06ad56",
    implemented: true,
    storesCredentials: false,
    callbackMethod: "GET",
    handlePrefix: "",
    supportsComments: false,
  }),
]);

export const AUTH_PROVIDER_MAP = Object.freeze(
  Object.fromEntries(AUTH_PROVIDERS.map((provider) => [provider.id, provider])),
);

export function findAuthProvider(id) {
  return typeof id === "string" && Object.hasOwn(AUTH_PROVIDER_MAP, id)
    ? AUTH_PROVIDER_MAP[id]
    : null;
}

export function isImplementedProvider(id) {
  return Boolean(findAuthProvider(id)?.implemented);
}

export const OPTIONAL_OAUTH_SECRETS = Object.freeze([
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "DISCORD_CLIENT_ID",
  "DISCORD_CLIENT_SECRET",
  "APPLE_CLIENT_ID",
  "APPLE_TEAM_ID",
  "APPLE_KEY_ID",
  "APPLE_PRIVATE_KEY",
  "MICROSOFT_CLIENT_ID",
  "MICROSOFT_CLIENT_SECRET",
  "QQ_CLIENT_ID",
  "QQ_CLIENT_SECRET",
  "WECHAT_CLIENT_ID",
  "WECHAT_CLIENT_SECRET",
]);

export const OTP_LENGTH = 6;
export const OTP_INPUT_PATTERN = "[0-9]{6}";
export const PASSKEY_NAME_MAX_LENGTH = 64;

export function isValidOtpCode(value) {
  return typeof value === "string" && /^\d{6}$/.test(value.trim());
}

export function normalizePasskeyName(value) {
  if (typeof value !== "string") return { ok: false, value: "" };
  const cleaned = value.trim().replace(/\s+/g, " ");
  if (!cleaned || cleaned.length > PASSKEY_NAME_MAX_LENGTH) {
    return { ok: false, value: "" };
  }
  return { ok: true, value: cleaned };
}
