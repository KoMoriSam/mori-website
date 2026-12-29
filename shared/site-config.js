import {
  isValidSlideDate,
  normalizeSlideSrc,
  SLIDE_LOCALES,
  SLIDE_SCALE_MAX,
  SLIDE_SCALE_MIN,
} from "./media.js";

export const SITE_CONFIG_SCHEMA_VERSION = 1;
export const siteConfigKey = "site-config:v1";
export const socialKeys = ["github", "bilibili", "weibo", "qq"];
export const emailChannelKeys = ["contact", "feedback", "issue", "security", "copyright"];
export const moduleKeys = ["image-converter", "server-status", "sinhala-font-converter", "avalon", "fogport"];
export const bannerTones = ["info", "warning", "error"];
export const siteMessageLimit = 4096;
export const slideOrders = ["shuffle", "sequential"];

const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const string = (limit) => (value) => typeof value === "string" && value.length <= limit;
const boolean = (value) => typeof value === "boolean";
const tone = (value) => typeof value === "string" && bannerTones.includes(value);
const slideOrder = (value) => typeof value === "string" && slideOrders.includes(value);
const integerInRange = (min, max) => (value) => Number.isInteger(value) && value >= min && value <= max;
const localizedText = (limit) => (value) =>
  object(value) && Object.entries(value).every(([locale, text]) =>
    SLIDE_LOCALES.includes(locale) && string(limit)(text));
const url = (value) => {
  if (!string(2048)(value)) return false;
  if (!value) return true;
  if (!/^https?:\/\/[^\s\\]+$/i.test(value)) return false;
  try {
    const parsed = new URL(value);
    return Boolean(parsed.hostname) && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
};
const httpsUrl = (value) => {
  if (!string(2048)(value) || !/^https:\/\/[^\s\\]+$/i.test(value)) return false;
  try {
    const parsed = new URL(value);
    return Boolean(parsed.hostname) && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
};
const slideSrc = (value) => {
  if (!string(2048)(value) || !value) return false;
  if (value.startsWith("/")) {
    return /^\/(?!\/)(?!.*\.\.)[^\s\\]+$/.test(value);
  }
  return httpsUrl(value);
};
const route = (value) => string(512)(value) && (!value || /^\/(?!\/)[^\s\\]*$/.test(value));
const email = (value) => string(320)(value) && (!value || /^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(value));
const icon = (value) => typeof value === "string" && /^ri-[a-z0-9-]+$/.test(value);
const server = (value) => string(253)(value) && (!value || /^(?:[a-z0-9.-]+|\[[a-f0-9:]+\])(?::\d{1,5})?$/i.test(value));

function shape(value, fields) {
  return object(value) && Object.entries(value).every(([key, field]) =>
    Object.hasOwn(fields, key) && fields[key](field));
}

function topBanner(value) {
  if (!object(value)) return false;
  const body = Object.hasOwn(value, "markdown")
    ? { markdown: string(siteMessageLimit) }
    : { text: string(240), href: url };
  return shape(value, { ...body, enabled: boolean, tone, dismissible: boolean, reminderId: string(64) });
}

// 旧配置的正文是纯文本，链接覆盖整句。转义 Markdown 可识别的 ASCII 标点。
function mergeBanner(defaults, value = {}) {
  const { text, href, ...settings } = value;
  if (text === undefined) return { ...defaults, ...settings };
  const label = text.replace(/[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/g, "\\$&");
  const markdown = href && label
    ? "[" + label + "](<" + href.replace(/[<>]/g, encodeURIComponent) + ">)"
    : label;
  return { ...defaults, ...settings, markdown };
}

function projects(value) {
  return Array.isArray(value) && value.length <= 60 && value.every((item) =>
    shape(item, { id: string(80), name: string(120), category: string(80), description: string(600),
      icon, href: url, to: route, meta: string(160), enabled: boolean }) &&
    /^[a-z0-9-]+$/.test(item.id) && item.name?.trim() && item.icon && boolean(item.enabled) &&
    Boolean(item.href) !== Boolean(item.to)) &&
    new Set(value.map((item) => item.id)).size === value.length;
}

function slideItems(value) {
  return Array.isArray(value) && value.length <= 40 && value.every((item) =>
    shape(item, {
      id: string(80),
      enabled: boolean,
      src: slideSrc,
      location: localizedText(80),
      description: localizedText(240),
      shotDate: isValidSlideDate,
      focusX: integerInRange(0, 100),
      focusY: integerInRange(0, 100),
      scale: integerInRange(SLIDE_SCALE_MIN, SLIDE_SCALE_MAX),
    }) &&
    /^[a-z0-9-]+$/.test(item.id) && boolean(item.enabled) && slideSrc(item.src) &&
    localizedText(80)(item.location) && localizedText(240)(item.description) &&
    isValidSlideDate(item.shotDate) && integerInRange(0, 100)(item.focusX) &&
    integerInRange(0, 100)(item.focusY) && integerInRange(SLIDE_SCALE_MIN, SLIDE_SCALE_MAX)(item.scale)) &&
    new Set(value.map((item) => item.id)).size === value.length;
}

function homeSlides(value) {
  return shape(value, {
    intervalMs: integerInRange(3000, 30_000),
    order: slideOrder,
    items: slideItems,
  });
}

function normalizeLocalizedField(value) {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return { value: trimmed ? { "zh-CN": trimmed } : {}, changed: true };
  }
  return { value, changed: false };
}

function migrateSiteConfigOverrides(overrides) {
  if (!object(overrides)) return overrides;
  let nextOverrides = overrides;
  if (object(overrides.site) && Object.hasOwn(overrides.site, "homeStatusNote")) {
    const { homeStatusNote: _removed, ...site } = overrides.site;
    nextOverrides = { ...nextOverrides, site };
  }
  if (object(overrides.socials) && Object.hasOwn(overrides.socials, "email")) {
    const { email: _legacyEmail, ...restSocials } = overrides.socials;
    nextOverrides = { ...nextOverrides, socials: restSocials };
  }
  if (!object(nextOverrides.homeSlides) || !Array.isArray(nextOverrides.homeSlides.items)) {
    return nextOverrides;
  }
  let changed = false;
  const items = nextOverrides.homeSlides.items.map((item) => {
    if (!object(item)) return item;
    let next = item;
    let itemChanged = false;
    if (typeof item.src === "string") {
      const nextSrc = normalizeSlideSrc(item.src);
      if (nextSrc !== item.src) {
        next = { ...next, src: nextSrc };
        itemChanged = true;
      }
    }
    const loc = normalizeLocalizedField(next.location);
    if (loc.changed) {
      next = { ...next, location: loc.value };
      itemChanged = true;
    }
    const desc = normalizeLocalizedField(next.description);
    if (desc.changed) {
      next = { ...next, description: desc.value };
      itemChanged = true;
    }
    if (Object.hasOwn(next, "year") && !Object.hasOwn(next, "shotDate")) {
      const { year, ...rest } = next;
      const shotDate = year === null ? null : (Number.isInteger(year) ? String(year) : year);
      next = { ...rest, shotDate };
      itemChanged = true;
    }
    if (!Object.hasOwn(next, "scale")) {
      next = { ...next, scale: SLIDE_SCALE_MIN };
      itemChanged = true;
    }
    if (itemChanged) changed = true;
    return next;
  });
  return changed ? { ...nextOverrides, homeSlides: { ...nextOverrides.homeSlides, items } } : nextOverrides;
}

export function validateSiteConfig(overrides) {
  const normalized = migrateSiteConfigOverrides(overrides);
  if (!shape(normalized, {
    site: (value) => shape(value, {
      topBanner,
      wechat: (wechat) => shape(wechat, { enabled: boolean, hint: string(200) }),
      footerCopyright: string(200),
    }),
    tools: (value) => shape(value, { defaultMinecraftServer: server }),
    modules: (value) => shape(value, Object.fromEntries(moduleKeys.map((key) => [key,
      (entry) => shape(entry, { enabled: boolean, notice: string(200) })]))),
    socials: (value) => shape(value, Object.fromEntries(socialKeys.map((key) => [key,
      (entry) => shape(entry, { enabled: boolean, href: url })]))),
    emails: (value) => shape(value, Object.fromEntries(emailChannelKeys.map((key) => [key,
      (entry) => shape(entry, { enabled: boolean, address: email })]))),
    projects,
    homeSlides,
  })) throw new TypeError("INVALID_SITE_CONFIG");
  return normalized;
}

export function mergeSiteConfig(defaults, remote) {
  const source = migrateSiteConfigOverrides(remote || {});
  return {
    site: {
      ...defaults.site,
      ...source.site,
      topBanner: mergeBanner(defaults.site.topBanner, source.site?.topBanner),
      wechat: { ...defaults.site.wechat, ...source.site?.wechat },
    },
    tools: { ...defaults.tools, ...source.tools },
    modules: Object.fromEntries(moduleKeys.map((key) => [key, {
      ...defaults.modules[key], ...source.modules?.[key],
    }])),
    socials: Object.fromEntries(socialKeys.map((key) => [key, {
      ...defaults.socials[key], ...source.socials?.[key],
    }])),
    emails: Object.fromEntries(emailChannelKeys.map((key) => [key, {
      ...defaults.emails[key], ...source.emails?.[key],
    }])),
    projects: source.projects ?? defaults.projects,
    homeSlides: {
      ...defaults.homeSlides,
      ...source.homeSlides,
      items: source.homeSlides?.items ?? defaults.homeSlides.items,
    },
  };
}
