const mib = 1024 * 1024;

export const MEDIA_PUBLIC_PREFIX = "/api/media/";
export const MEDIA_SLIDES_PREFIX = "slides/";
export const MEDIA_AVATARS_PREFIX = "avatars/";
export const MEDIA_MAX_BYTES = 5 * mib;
export const MEDIA_MAX_SLIDE_OBJECTS = 200;
export const AVATAR_MAX_BYTES = 512 * 1024;
export const AVATAR_TARGET_SIZE = 512;
export const AVATAR_DAILY_UPLOAD_LIMIT = 5;
export const SLIDE_LOCALES = Object.freeze(["zh-CN", "en", "fr", "si"]);
export const SLIDE_SCALE_MIN = 100;
export const SLIDE_SCALE_MAX = 250;
export const SLIDE_DATE_PATTERN = /^\d{4}(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?$/;
export const SLIDE_DATE_INPUT_PATTERN =
  "(?:19\\d{2}|20\\d{2}|2100)(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\\d|3[01]))?)?";
export const SLIDE_SRC_INPUT_PATTERN =
  "/(?!/)(?!.*\\.\\.)[^\\s\\\\]+|https://[^\\s\\\\\\/@:?#]+(?:\\.[^\\s\\\\\\/@:?#]+)+(?::\\d{1,5})?(?:[\\/?#][^\\s\\\\]*)?";

export const PUBLIC_MEDIA_TYPES = Object.freeze({
  webp: { ext: "webp", mime: "image/webp" },
  jpg: { ext: "jpg", mime: "image/jpeg" },
  jpeg: { ext: "jpg", mime: "image/jpeg" },
  png: { ext: "png", mime: "image/png" },
  avif: { ext: "avif", mime: "image/avif" },
});

export const PUBLIC_MEDIA_ACCEPT = ".webp,.jpg,.jpeg,.png,.avif,image/webp,image/jpeg,image/png,image/avif";
export const MEDIA_KEY_PATTERN = /^slides\/[a-z0-9][a-z0-9_-]{1,79}\.(?:webp|jpg|jpeg|png|avif)$/;
export const HASHED_MEDIA_KEY_PATTERN = /^slides\/[a-f0-9]{24}\.(?:webp|jpg|png|avif)$/;
export const AVATAR_KEY_PATTERN = /^avatars\/[a-f0-9]{16}\/[a-f0-9]{16}\.(?:webp|jpg|png)$/;
export const AVATAR_UPLOAD_EXTS = Object.freeze(["webp", "jpg", "png"]);

export const DEFAULT_HOME_SLIDES_META = Object.freeze([
  { id: "ginkgo", legacyFile: "ginkgo_leaves.jpg", sourceFile: "ginkgo.jpg", captionKey: "home.hero.photos.ginkgo", shotDate: "2023" },
  { id: "bell-tower", legacyFile: "bell_tower.jpg", sourceFile: "bell-tower.jpg", captionKey: "home.hero.photos.bellTower", shotDate: "2023" },
  { id: "pavilion", legacyFile: "pavilion.jpg", sourceFile: "pavilion.jpg", captionKey: "home.hero.photos.pavilion", shotDate: "2023" },
  { id: "observatory", legacyFile: "observatory.jpg", sourceFile: "observatory.jpg", captionKey: "home.hero.photos.observatory", shotDate: "2023" },
  { id: "lake-side", legacyFile: "lake_side.jpg", sourceFile: "lake-side.jpg", captionKey: "home.hero.photos.lakeSide", shotDate: "2023" },
  { id: "playground-lawn", legacyFile: "playground_lawn.jpg", sourceFile: "playground-lawn.jpg", captionKey: "home.hero.photos.playgroundLawn", shotDate: "2023" },
  { id: "university-road", legacyFile: "university_road.jpg", sourceFile: "university-road.jpg", captionKey: "home.hero.photos.universityRoad", shotDate: "2023" },
  { id: "zhongshan-park", legacyFile: "a_corner_of_zhongshan_park.jpg", sourceFile: "zhongshan-park.jpg", captionKey: "home.hero.photos.zhongshanPark", shotDate: "2024" },
  { id: "beijing-hutong", legacyFile: "beijing_hutong.jpg", sourceFile: "beijing-hutong.jpg", captionKey: "home.hero.photos.beijingHutong", shotDate: "2024" },
  { id: "bfsu-library", legacyFile: "bfsu_library.jpg", sourceFile: "bfsu-library.jpg", captionKey: "home.hero.photos.bfsuLibrary", shotDate: "2026" },
  { id: "beihai-boating", legacyFile: "boating_in_beihai_park.jpg", sourceFile: "beihai-boating.jpg", captionKey: "home.hero.photos.beihaiBoating", shotDate: "2024" },
  { id: "jingshan-pavilion", legacyFile: "pavilion_in_jingshan_park.jpg", sourceFile: "jingshan-pavilion.jpg", captionKey: "home.hero.photos.jingshanPavilion", shotDate: "2024" },
  { id: "tiananmen-slogans", legacyFile: "tiananmen_slogans.jpg", sourceFile: "tiananmen-slogans.jpg", captionKey: "home.hero.photos.tiananmenSlogans", shotDate: "2024" },
  { id: "beihai-pagoda", legacyFile: "white_pagoda_in_beihai_park.jpg", sourceFile: "beihai-pagoda.jpg", captionKey: "home.hero.photos.beihaiPagoda", shotDate: "2024" },
]);

export const DEFAULT_SLIDE_MEDIA_KEYS = Object.freeze(
  DEFAULT_HOME_SLIDES_META.map((item) => `${MEDIA_SLIDES_PREFIX}${item.id}.webp`),
);

export const LEGACY_HOME_SLIDE_URLS = Object.freeze(
  Object.fromEntries(
    DEFAULT_HOME_SLIDES_META.map((item) => [
      `/assets/images/banners/${item.legacyFile}`,
      `${MEDIA_PUBLIC_PREFIX}${MEDIA_SLIDES_PREFIX}${item.id}.webp`,
    ]),
  ),
);

export function normalizeSlideSrc(value) {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  return Object.hasOwn(LEGACY_HOME_SLIDE_URLS, trimmed)
    ? LEGACY_HOME_SLIDE_URLS[trimmed]
    : trimmed;
}

export function mediaKeyFromUrl(src) {
  const normalized = normalizeSlideSrc(src);
  if (typeof normalized !== "string" || !normalized.startsWith(MEDIA_PUBLIC_PREFIX)) return null;
  const key = normalized.slice(MEDIA_PUBLIC_PREFIX.length);
  return MEDIA_KEY_PATTERN.test(key) ? key : null;
}

export function avatarKeyFromUrl(src) {
  if (typeof src !== "string" || !src.startsWith(MEDIA_PUBLIC_PREFIX)) return null;
  const key = src.slice(MEDIA_PUBLIC_PREFIX.length);
  return AVATAR_KEY_PATTERN.test(key) ? key : null;
}

export function normalizeAccountAvatarUrl(value) {
  if (value === null || value === undefined || value === "") {
    return { ok: true, value: null };
  }
  if (typeof value !== "string") return { ok: false, value: null };
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, value: null };
  if (trimmed.length > 512) return { ok: false, value: null };

  if (avatarKeyFromUrl(trimmed)) {
    return { ok: true, value: trimmed };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, value: null };
  }
  if (
    parsed.protocol !== "https:" ||
    parsed.port ||
    parsed.username ||
    parsed.password ||
    parsed.hash
  ) {
    return { ok: false, value: null };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === "avatars.githubusercontent.com" &&
    /^\/(?:u|in)\/\d+$/.test(parsed.pathname)
  ) {
    return { ok: true, value: parsed.href };
  }
  if (/^[a-z0-9-]+\.googleusercontent\.com$/.test(host)) {
    return { ok: true, value: parsed.href };
  }
  if (host === "cdn.discordapp.com") {
    return { ok: true, value: parsed.href };
  }
  if (/^(?:[a-z0-9-]+\.)?qlogo\.cn$/.test(host)) {
    return { ok: true, value: parsed.href };
  }
  return { ok: false, value: null };
}

export function isPublicMediaKey(key) {
  return typeof key === "string" && (MEDIA_KEY_PATTERN.test(key) || AVATAR_KEY_PATTERN.test(key));
}

export function isImmutableMediaKey(key) {
  return typeof key === "string" && (HASHED_MEDIA_KEY_PATTERN.test(key) || AVATAR_KEY_PATTERN.test(key));
}

export function mediaUrlForKey(key) {
  return `${MEDIA_PUBLIC_PREFIX}${key}`;
}

export function resolvePublicMediaType(name, contentType = "") {
  const ext = typeof name === "string" ? name.split(".").at(-1)?.toLowerCase() : "";
  const byExt = ext && Object.hasOwn(PUBLIC_MEDIA_TYPES, ext) ? PUBLIC_MEDIA_TYPES[ext] : null;
  const mime = String(contentType || "").split(";", 1)[0].trim().toLowerCase();
  if (byExt) {
    if (!mime || mime === "application/octet-stream" || mime === byExt.mime) return byExt;
    return null;
  }
  return Object.values(PUBLIC_MEDIA_TYPES).find((entry) => entry.mime === mime) ?? null;
}

export function matchesPublicImageSignature(ext, bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 12) return false;
  const ascii = (start, end) => String.fromCharCode(...bytes.subarray(start, end));
  switch (ext) {
    case "png":
      return ascii(0, 8) === "\x89PNG\r\n\x1a\n";
    case "jpg":
    case "jpeg":
      return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case "webp":
      return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP";
    case "avif": {
      if (ascii(4, 8) !== "ftyp") return false;
      const boxLength = Math.min(bytes.length, 64);
      const brands = ascii(8, boxLength);
      return brands.includes("avif") || brands.includes("avis") || brands.includes("mif1");
    }
    default:
      return false;
  }
}

export function isValidSlideDate(value) {
  if (value === null) return true;
  if (typeof value !== "string" || !SLIDE_DATE_PATTERN.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (year < 1900 || year > 2100) return false;
  if (month !== undefined && day !== undefined) {
    const check = new Date(Date.UTC(year, month - 1, day));
    return check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day;
  }
  return true;
}

export function slideYearOf(shotDate) {
  if (typeof shotDate !== "string" || shotDate.length < 4) return null;
  const match = shotDate.match(/^(\d{4})/);
  return match ? match[1] : null;
}

export function resolveSlideLocalizedText(map, locale, builtinText = "") {
  if (typeof map === "string") return map.trim() || builtinText;
  const direct = map?.[locale]?.trim();
  if (direct) return direct;
  if (builtinText) return builtinText;
  const english = map?.en?.trim();
  if (english) return english;
  const zh = map?.["zh-CN"]?.trim();
  if (zh) return zh;
  for (const code of SLIDE_LOCALES) {
    const value = map?.[code]?.trim();
    if (value) return value;
  }
  return "";
}

export function slideImageStyle(slide) {
  const x = slide.focusX ?? 43;
  const y = slide.focusY ?? 50;
  const scale = Math.max(SLIDE_SCALE_MIN, slide.scale ?? SLIDE_SCALE_MIN);
  const position = `${x}% ${y}%`;
  return scale > SLIDE_SCALE_MIN
    ? { objectPosition: position, transformOrigin: position, transform: `scale(${scale / 100})` }
    : { objectPosition: position };
}
