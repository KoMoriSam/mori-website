import {
  GAME_PROFILE_SOURCES,
  normalizeGameProfileSource,
} from "./games/identity.js";

export const OWNER_UID = 1;
export const RESERVED_UID_MIN = 2;
export const RESERVED_UID_MAX = 50;
export const AUTO_UID_START = 51;
export const MAX_MANUAL_UID = 999_999_999;

export const USERNAME_COOLDOWN_DAYS = 30;
export const USERNAME_COOLDOWN_MS = USERNAME_COOLDOWN_DAYS * 86_400_000;
export const PROFILE_META_MAX_BYTES = 4096;
export const MAX_SOCIAL_LINKS = 4;
export const DISABLED_REASON_MAX_LENGTH = 200;
export const DISABLED_DURATION_MIN_MS = 60_000;
export const DISABLED_DURATION_MAX_MS = 5 * 365 * 86_400_000;
export const DISABLED_DURATION_PRESETS = Object.freeze([
  { id: "1h", ms: 3_600_000 },
  { id: "1d", ms: 86_400_000 },
  { id: "3d", ms: 3 * 86_400_000 },
  { id: "7d", ms: 7 * 86_400_000 },
  { id: "30d", ms: 30 * 86_400_000 },
]);
const CLOUD_THEME_VALUES = Object.freeze([
  "system",
  "lemonade",
  "forest",
  "corporate",
  "dim",
]);
export const CLOUD_READER_FONTS = Object.freeze([
  "font-sans",
  "font-serif",
  "font-kai",
  "font-song",
  "font-hei",
  "font-fang",
]);
const CLOUD_READING_MODES = Object.freeze(["paged", "scroll"]);
const CLOUD_SINHALA_IME_MODES = Object.freeze(["off", "singlish", "wijesekara"]);
const CLOUD_GAME_PROFILE_SOURCES = GAME_PROFILE_SOURCES;

export const SELF_PROFILE_KEYS = Object.freeze([
  "nickname",
  "username",
  "email",
  "bio",
  "website",
  "location",
  "locale",
  "profileMeta",
]);

const USER_LOCALES = ["zh-CN", "en", "fr", "si"];
const AVATAR_SOURCES = ["oauth", "custom"];

const USERNAME_PATTERN =
  /^[a-zA-Z0-9](?:[a-zA-Z0-9_-]{1,30}[a-zA-Z0-9])?$/;
export const USERNAME_INPUT_PATTERN =
  "[a-zA-Z0-9][a-zA-Z0-9_\\-]{1,30}[a-zA-Z0-9]";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const MULTILINE_CONTROL_PATTERN =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

// Pure technical/serialization sentinels blocked for all accounts.
const TECHNICAL_RESERVED_USERNAMES = new Set([
  "null",
  "undefined",
  "nan",
  "true",
  "false",
  "constructor",
  "prototype",
]);

// Site brand, official role, and sensitive path names:
// blocked for ordinary accounts to prevent impersonation, freely usable by the site owner.
const PROTECTED_USERNAMES = new Set([
  "admin",
  "administrator",
  "owner",
  "root",
  "system",
  "staff",
  "moderator",
  "mod",
  "support",
  "official",
  "mori",
  "komori",
  "komorisam",
  "guest",
  "anonymous",
  "me",
  "self",
  "api",
  "auth",
  "login",
  "logout",
  "register",
  "signup",
  "signin",
  "settings",
  "profile",
  "account",
  "accounts",
  "u",
  "user",
  "users",
  "blog",
  "novel",
  "novels",
  "games",
  "tools",
  "announcements",
  "changelog",
  "about",
  "help",
]);

export function isValidUid(value) {
  return (
    Number.isSafeInteger(value) && value >= OWNER_UID && value <= MAX_MANUAL_UID
  );
}

export function uidTier(uid) {
  if (!isValidUid(uid)) return "unassigned";
  if (uid === OWNER_UID) return "owner";
  if (uid >= RESERVED_UID_MIN && uid <= RESERVED_UID_MAX) return "reserved";
  return "standard";
}

export function formatUid(uid) {
  return isValidUid(uid) ? `#${uid}` : "";
}

export function parseUidQuery(raw) {
  if (typeof raw !== "string") return null;
  const match = /^(?:uid[:\s#-]*|#)?([1-9]\d{0,8})$/i.exec(raw.trim());
  if (!match) return null;
  const parsed = Number(match[1]);
  return isValidUid(parsed) ? parsed : null;
}

export function resolveDisplayName(user) {
  return (
    (user?.nickname || "").trim() ||
    (user?.name || "").trim() ||
    (user?.username || "").trim() ||
    (user?.login || "").trim()
  );
}

export function normalizeUsername(raw, { isOwner = false } = {}) {
  if (raw === null || raw === "") return { ok: true, value: null };
  if (typeof raw !== "string")
    return { ok: false, error: "INVALID_USERNAME", reason: "format" };
  const value = raw.trim().replace(/^@+/, "");
  if (!value) return { ok: true, value: null };
  if (value.length < 3 || value.length > 32)
    return { ok: false, error: "INVALID_USERNAME", reason: "length" };
  if (!USERNAME_PATTERN.test(value))
    return { ok: false, error: "INVALID_USERNAME", reason: "format" };
  const lower = value.toLowerCase();
  if (TECHNICAL_RESERVED_USERNAMES.has(lower))
    return { ok: false, error: "INVALID_USERNAME", reason: "unavailable" };
  if (!isOwner && PROTECTED_USERNAMES.has(lower))
    return { ok: false, error: "INVALID_USERNAME", reason: "unavailable" };
  return { ok: true, value };
}

export function normalizeDisabledReason(raw) {
  if (raw === undefined || raw === null || raw === "") {
    return { ok: true, value: "" };
  }
  if (typeof raw !== "string") {
    return { ok: false, error: "INVALID_USER_UPDATE" };
  }
  const value = raw.replace(/\r\n?/g, "\n").trim();
  if (!value) return { ok: true, value: "" };
  if (value.length > DISABLED_REASON_MAX_LENGTH || MULTILINE_CONTROL_PATTERN.test(value)) {
    return { ok: false, error: "INVALID_USER_UPDATE" };
  }
  return { ok: true, value };
}

export function normalizeDisabledUntil(raw, now = Date.now()) {
  if (raw === undefined || raw === null || raw === "") {
    return { ok: true, value: null };
  }
  if (typeof raw !== "number" || !Number.isSafeInteger(raw)) {
    return { ok: false, error: "INVALID_DISABLED_UNTIL", reason: "format" };
  }
  if (raw < now + DISABLED_DURATION_MIN_MS) {
    return { ok: false, error: "INVALID_DISABLED_UNTIL", reason: "too_soon" };
  }
  if (raw > now + DISABLED_DURATION_MAX_MS) {
    return { ok: false, error: "INVALID_DISABLED_UNTIL", reason: "too_far" };
  }
  return { ok: true, value: raw };
}

export function isDisableExpired(user, now = Date.now()) {
  return (
    user?.status === "disabled" &&
    typeof user.disabledUntil === "number" &&
    Number.isFinite(user.disabledUntil) &&
    user.disabledUntil <= now
  );
}

export function isTemporarilyDisabled(user, now = Date.now()) {
  return (
    user?.status === "disabled" &&
    typeof user.disabledUntil === "number" &&
    Number.isFinite(user.disabledUntil) &&
    user.disabledUntil > now
  );
}

function normalizeSingleLine(raw, maxLength, { nullable = false } = {}) {
  if (raw === null) return { ok: true, value: nullable ? null : "" };
  if (typeof raw !== "string") return { ok: false, error: "INVALID_PROFILE" };
  const value = raw.trim();
  if (!value) return { ok: true, value: nullable ? null : "" };
  if (value.length > maxLength || CONTROL_CHAR_PATTERN.test(value)) {
    return { ok: false, error: "INVALID_PROFILE" };
  }
  return { ok: true, value };
}

function normalizeMultiLine(raw, maxLength) {
  if (raw === null) return { ok: true, value: "" };
  if (typeof raw !== "string") return { ok: false, error: "INVALID_PROFILE" };
  const value = raw.replace(/\r\n?/g, "\n").trim();
  if (value.length > maxLength || MULTILINE_CONTROL_PATTERN.test(value)) {
    return { ok: false, error: "INVALID_PROFILE" };
  }
  return { ok: true, value };
}

export function normalizeNickname(raw) {
  return normalizeSingleLine(raw, 40, { nullable: true });
}

export function normalizeEmail(raw) {
  if (raw === null || raw === "") return { ok: true, value: null };
  if (typeof raw !== "string") return { ok: false, error: "INVALID_PROFILE" };
  const value = raw.trim().toLowerCase();
  if (!value) return { ok: true, value: null };
  if (value.length > 254 || !EMAIL_PATTERN.test(value))
    return { ok: false, error: "INVALID_PROFILE" };
  return { ok: true, value };
}

export function normalizeBio(raw) {
  return normalizeMultiLine(raw, 300);
}

export function normalizeWebsite(raw) {
  if (raw === null || raw === "") return { ok: true, value: "" };
  if (typeof raw !== "string") return { ok: false, error: "INVALID_PROFILE" };
  const value = raw.trim();
  if (!value) return { ok: true, value: "" };
  if (value.length > 200 || CONTROL_CHAR_PATTERN.test(value))
    return { ok: false, error: "INVALID_PROFILE" };
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return { ok: false, error: "INVALID_PROFILE" };
  }
  if (!["http:", "https:"].includes(parsed.protocol))
    return { ok: false, error: "INVALID_PROFILE" };
  return { ok: true, value: parsed.href };
}

export function normalizeLocation(raw) {
  return normalizeSingleLine(raw, 80);
}

function normalizeUserLocale(raw) {
  if (raw === null || raw === "") return { ok: true, value: null };
  if (typeof raw !== "string") return { ok: false, error: "INVALID_PROFILE" };
  const value = raw.trim();
  if (!value) return { ok: true, value: null };
  if (!USER_LOCALES.includes(value))
    return { ok: false, error: "INVALID_PROFILE" };
  return { ok: true, value };
}

function normalizeAdminNote(raw) {
  return normalizeMultiLine(raw, 500);
}

const isPlainObject = (value) =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const PROFILE_META_KEYS = new Set(["links", "preferences", "emailPublic"]);
const PREFERENCE_KEYS = new Set([
  "theme",
  "followSystem",
  "commentMonospace",
  "gameAudio",
  "gameProfileSource",
  "analyticsConsent",
  "adminSidebarCollapsed",
  "sinhalaIme",
  "reader",
]);
const SINHALA_IME_PREF_KEYS = new Set(["unicodeMode", "legacyMode", "fuzzy"]);
const READER_PREF_KEYS = new Set([
  "fontStyle",
  "fontSize",
  "lineHeight",
  "mobileReadingMode",
]);

function normalizeSocialLinks(raw) {
  if (!Array.isArray(raw)) return { ok: false, error: "INVALID_PROFILE" };
  const links = [];
  const seen = new Set();
  for (const item of raw) {
    const rawUrl = typeof item === "string" ? item : item?.url;
    if (typeof rawUrl !== "string")
      return { ok: false, error: "INVALID_PROFILE" };
    if (!rawUrl.trim()) continue;
    const normalized = normalizeWebsite(rawUrl);
    if (!normalized.ok || !normalized.value) {
      return { ok: false, error: "INVALID_PROFILE" };
    }
    const key = normalized.value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    links.push({ url: normalized.value });
    if (links.length > MAX_SOCIAL_LINKS) {
      return { ok: false, error: "INVALID_PROFILE" };
    }
  }
  return { ok: true, value: links };
}

function normalizeCloudReaderPrefs(raw) {
  if (!isPlainObject(raw)) return { ok: false, error: "INVALID_PROFILE" };
  const reader = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!READER_PREF_KEYS.has(key))
      return { ok: false, error: "INVALID_PROFILE" };
    if (key === "fontStyle") {
      if (!CLOUD_READER_FONTS.includes(value))
        return { ok: false, error: "INVALID_PROFILE" };
      reader.fontStyle = value;
    } else if (key === "fontSize") {
      if (!Number.isInteger(value) || value < 16 || value > 32) {
        return { ok: false, error: "INVALID_PROFILE" };
      }
      reader.fontSize = value;
    } else if (key === "lineHeight") {
      if (
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        value < 1 ||
        value > 3
      ) {
        return { ok: false, error: "INVALID_PROFILE" };
      }
      reader.lineHeight = Number(value.toFixed(2));
    } else if (key === "mobileReadingMode") {
      if (!CLOUD_READING_MODES.includes(value))
        return { ok: false, error: "INVALID_PROFILE" };
      reader.mobileReadingMode = value;
    }
  }
  return { ok: true, value: reader };
}

function normalizeCloudSinhalaImePrefs(raw) {
  if (!isPlainObject(raw)) return { ok: false, error: "INVALID_PROFILE" };
  const ime = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!SINHALA_IME_PREF_KEYS.has(key))
      return { ok: false, error: "INVALID_PROFILE" };
    if (key === "unicodeMode" || key === "legacyMode") {
      if (!CLOUD_SINHALA_IME_MODES.includes(value))
        return { ok: false, error: "INVALID_PROFILE" };
      ime[key] = value;
    } else if (key === "fuzzy") {
      if (typeof value !== "boolean")
        return { ok: false, error: "INVALID_PROFILE" };
      ime.fuzzy = value;
    }
  }
  return { ok: true, value: ime };
}

function normalizeCloudPreferences(raw, { tolerateLegacy = false } = {}) {
  if (!isPlainObject(raw)) return { ok: false, error: "INVALID_PROFILE" };
  const prefs = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key === "gameNickname" && tolerateLegacy) continue;
    if (!PREFERENCE_KEYS.has(key))
      return { ok: false, error: "INVALID_PROFILE" };
    if (key === "theme") {
      const normalizedTheme = value === "default" ? "system" : value;
      if (!CLOUD_THEME_VALUES.includes(normalizedTheme))
        return { ok: false, error: "INVALID_PROFILE" };
      prefs.theme = normalizedTheme;
    } else if (
      key === "followSystem" ||
      key === "commentMonospace" ||
      key === "gameAudio" ||
      key === "analyticsConsent" ||
      key === "adminSidebarCollapsed"
    ) {
      if (typeof value !== "boolean")
        return { ok: false, error: "INVALID_PROFILE" };
      prefs[key] = value;
    } else if (key === "gameProfileSource") {
      const normalized = normalizeGameProfileSource(value, "");
      if (!normalized) {
        return { ok: false, error: "INVALID_PROFILE" };
      }
      prefs.gameProfileSource = normalized;
    } else if (key === "sinhalaIme") {
      const checked = normalizeCloudSinhalaImePrefs(value);
      if (!checked.ok) return checked;
      prefs.sinhalaIme = checked.value;
    } else if (key === "reader") {
      const checked = normalizeCloudReaderPrefs(value);
      if (!checked.ok) return checked;
      prefs.reader = checked.value;
    }
  }
  return { ok: true, value: prefs };
}

function normalizeProfileMeta(raw) {
  if (raw === null) return { ok: true, value: {} };
  if (!isPlainObject(raw)) return { ok: false, error: "INVALID_PROFILE" };
  const meta = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!PROFILE_META_KEYS.has(key))
      return { ok: false, error: "INVALID_PROFILE" };
    if (key === "links") {
      const checked = normalizeSocialLinks(value);
      if (!checked.ok) return checked;
      meta.links = checked.value;
    } else if (key === "preferences") {
      const checked = normalizeCloudPreferences(value);
      if (!checked.ok) return checked;
      meta.preferences = checked.value;
    } else if (key === "emailPublic") {
      if (typeof value !== "boolean")
        return { ok: false, error: "INVALID_PROFILE" };
      meta.emailPublic = value;
    }
  }
  if (JSON.stringify(meta).length > PROFILE_META_MAX_BYTES) {
    return { ok: false, error: "INVALID_PROFILE" };
  }
  return { ok: true, value: meta };
}

export function parseStoredProfileMeta(raw) {
  if (!raw) return { links: [], preferences: null, emailPublic: false };
  let parsed = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { links: [], preferences: null, emailPublic: false };
    }
  }
  if (!isPlainObject(parsed))
    return { links: [], preferences: null, emailPublic: false };
  const linksRes = Array.isArray(parsed.links)
    ? normalizeSocialLinks(parsed.links)
    : null;
  const prefsRes = isPlainObject(parsed.preferences)
    ? normalizeCloudPreferences(parsed.preferences, { tolerateLegacy: true })
    : null;
  return {
    links: linksRes?.ok ? linksRes.value : [],
    preferences:
      prefsRes?.ok && Object.keys(prefsRes.value).length
        ? prefsRes.value
        : null,
    emailPublic: parsed.emailPublic === true,
  };
}

const PROFILE_VALIDATORS = {
  nickname: (value) => normalizeNickname(value),
  username: (value, options) => normalizeUsername(value, options),
  email: (value) => normalizeEmail(value),
  bio: (value) => normalizeBio(value),
  website: (value) => normalizeWebsite(value),
  location: (value) => normalizeLocation(value),
  locale: (value) => normalizeUserLocale(value),
  adminNote: (value) => normalizeAdminNote(value),
  profileMeta: (value) => normalizeProfileMeta(value),
};

export function usernameNextChangeAt(user, now = Date.now()) {
  const updatedAt = user?.usernameUpdatedAt;
  if (!Number.isFinite(updatedAt) || updatedAt <= 0) return null;
  const next = updatedAt + USERNAME_COOLDOWN_MS;
  return next > now ? next : null;
}

export function validateProfilePatch(input, options = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "INVALID_PROFILE" };
  }
  const allowed = options.allowedKeys ? new Set(options.allowedKeys) : null;
  if (allowed) {
    for (const key of Object.keys(input)) {
      if (input[key] !== undefined && !allowed.has(key)) {
        return { ok: false, error: "INVALID_PROFILE" };
      }
    }
  }
  const fields = {};
  let count = 0;
  for (const [key, validator] of Object.entries(PROFILE_VALIDATORS)) {
    if (allowed && !allowed.has(key)) continue;
    if (!Object.hasOwn(input, key) || input[key] === undefined) continue;
    const result = validator(input[key], options);
    if (!result.ok) return result;
    fields[key] = result.value;
    count++;
  }
  if (!count) return { ok: false, error: "INVALID_PROFILE" };
  return { ok: true, fields };
}
