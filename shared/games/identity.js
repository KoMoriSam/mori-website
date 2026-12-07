export { normalizeAccountAvatarUrl } from "../media.js";

export const GAME_PROFILE_SOURCES = Object.freeze(["account", "anonymous"]);
export const ACCOUNT_NICKNAME_MAX_LENGTH = 40;
export const DEFAULT_ANONYMOUS_LOCALE = "zh-CN";
export const FALLBACK_ANONYMOUS_ICON = "ri-spy-line";

const SUPPORTED_LOCALES = new Set(["zh-CN", "en", "fr", "si"]);
const CONTROL_CHAR_PATTERN = /[\p{Cc}\p{Cf}]/u;

export const ANONYMOUS_PERSONAS = Object.freeze([
  Object.freeze({
    id: "leaf",
    icon: "ri-leaf-fill",
    names: Object.freeze({
      "zh-CN": "晨雾青叶",
      en: "Misty Leaf",
      fr: "Feuille de brume",
      si: "මීදුම් පත්‍රය",
    }),
  }),
  Object.freeze({
    id: "moon",
    icon: "ri-moon-clear-fill",
    names: Object.freeze({
      "zh-CN": "月影行者",
      en: "Moonlit Drifter",
      fr: "Marcheur de lune",
      si: "සඳැල්ල යාත්‍රිකයා",
    }),
  }),
  Object.freeze({
    id: "compass",
    icon: "ri-compass-3-fill",
    names: Object.freeze({
      "zh-CN": "林间罗盘",
      en: "Forest Compass",
      fr: "Boussole sylvestre",
      si: "වන මාලිමාව",
    }),
  }),
  Object.freeze({
    id: "anchor",
    icon: "ri-anchor-fill",
    names: Object.freeze({
      "zh-CN": "雾港铁锚",
      en: "Fogport Anchor",
      fr: "Ancre de brume",
      si: "මීදුම් නැංගුරම",
    }),
  }),
  Object.freeze({
    id: "quill",
    icon: "ri-quill-pen-fill",
    names: Object.freeze({
      "zh-CN": "银羽笔客",
      en: "Silver Quill",
      fr: "Plume d’argent",
      si: "රිදී පිහාටුව",
    }),
  }),
  Object.freeze({
    id: "flame",
    icon: "ri-fire-fill",
    names: Object.freeze({
      "zh-CN": "壁炉余火",
      en: "Hearth Ember",
      fr: "Braise du foyer",
      si: "උදුන් අඟුර",
    }),
  }),
  Object.freeze({
    id: "snow",
    icon: "ri-snowy-fill",
    names: Object.freeze({
      "zh-CN": "霜降雪片",
      en: "Frost Flake",
      fr: "Flocon de givre",
      si: "හිම පියල්ල",
    }),
  }),
  Object.freeze({
    id: "seedling",
    icon: "ri-seedling-fill",
    names: Object.freeze({
      "zh-CN": "初春新芽",
      en: "Spring Sprout",
      fr: "Jeune pousse",
      si: "වසන්ත අංකුරය",
    }),
  }),
  Object.freeze({
    id: "cactus",
    icon: "ri-cactus-fill",
    names: Object.freeze({
      "zh-CN": "沙丘旅客",
      en: "Dune Cactus",
      fr: "Cactus des dunes",
      si: "වැලි කඳු පතොක්",
    }),
  }),
  Object.freeze({
    id: "flower",
    icon: "ri-flower-fill",
    names: Object.freeze({
      "zh-CN": "山谷野花",
      en: "Valley Bloom",
      fr: "Fleur de vallée",
      si: "මිටියාවතේ මල",
    }),
  }),
  Object.freeze({
    id: "ghost",
    icon: "ri-ghost-smile-fill",
    names: Object.freeze({
      "zh-CN": "幽光小灵",
      en: "Lantern Wisp",
      fr: "Feu follet",
      si: "පහන් ආලෝකය",
    }),
  }),
  Object.freeze({
    id: "bear",
    icon: "ri-bear-smile-fill",
    names: Object.freeze({
      "zh-CN": "松林棕熊",
      en: "Pine Bear",
      fr: "Ours des pins",
      si: "පයින් වලසා",
    }),
  }),
  Object.freeze({
    id: "star",
    icon: "ri-star-smile-fill",
    names: Object.freeze({
      "zh-CN": "星夜旅人",
      en: "Starlit Nomad",
      fr: "Nomade étoilé",
      si: "තරු සංචාරකයා",
    }),
  }),
  Object.freeze({
    id: "sun",
    icon: "ri-sun-fill",
    names: Object.freeze({
      "zh-CN": "晨曦微光",
      en: "Dawn Ray",
      fr: "Rayon d’aube",
      si: "අරුණලු කිරණ",
    }),
  }),
  Object.freeze({
    id: "sparkle",
    icon: "ri-sparkling-2-fill",
    names: Object.freeze({
      "zh-CN": "流萤织光",
      en: "Firefly Spark",
      fr: "Éclat luciole",
      si: "කණාමැදිරි එළිය",
    }),
  }),
  Object.freeze({
    id: "cloud",
    icon: "ri-cloud-windy-fill",
    names: Object.freeze({
      "zh-CN": "穿云清风",
      en: "Drift Breeze",
      fr: "Brise errante",
      si: "සුළං රැල්ල",
    }),
  }),
  Object.freeze({
    id: "tea",
    icon: "ri-cup-fill",
    names: Object.freeze({
      "zh-CN": "温茶雅客",
      en: "Warm Teacup",
      fr: "Tasse fumante",
      si: "උණුසුම් තේ",
    }),
  }),
  Object.freeze({
    id: "key",
    icon: "ri-key-2-fill",
    names: Object.freeze({
      "zh-CN": "铜钥守门人",
      en: "Brass Key",
      fr: "Clé de laiton",
      si: "පිත්තල යතුර",
    }),
  }),
  Object.freeze({
    id: "bell",
    icon: "ri-bell-fill",
    names: Object.freeze({
      "zh-CN": "暮色铃音",
      en: "Dusk Chime",
      fr: "Cloche du soir",
      si: "සැන්දෑ සීනුව",
    }),
  }),
  Object.freeze({
    id: "book",
    icon: "ri-book-open-fill",
    names: Object.freeze({
      "zh-CN": "旧书旅人",
      en: "Old Grimoire",
      fr: "Vieux grimoire",
      si: "පැරණි පොත",
    }),
  }),
  Object.freeze({
    id: "crown",
    icon: "ri-vip-crown-fill",
    names: Object.freeze({
      "zh-CN": "秘境冠冕",
      en: "Hidden Crown",
      fr: "Couronne secrète",
      si: "රහස් ඔටුන්න",
    }),
  }),
  Object.freeze({
    id: "sail",
    icon: "ri-sailboat-fill",
    names: Object.freeze({
      "zh-CN": "白帆舵手",
      en: "White Sail",
      fr: "Voile blanche",
      si: "සුදු රුවල",
    }),
  }),
  Object.freeze({
    id: "footprint",
    icon: "ri-footprint-fill",
    names: Object.freeze({
      "zh-CN": "踏雪寻踪",
      en: "Trail Tracker",
      fr: "Pisteur furtif",
      si: "පියසටහන් සොයන්නා",
    }),
  }),
  Object.freeze({
    id: "pine",
    icon: "ri-tree-fill",
    names: Object.freeze({
      "zh-CN": "古松隐者",
      en: "Elder Pine",
      fr: "Pin centenaire",
      si: "පැරණි පයින්",
    }),
  }),
]);

const PERSONA_BY_ID = new Map(
  ANONYMOUS_PERSONAS.map((persona) => [persona.id, persona]),
);

export function normalizeGameProfileSource(value, fallback = "anonymous") {
  if (value === "account" || value === "github") return "account";
  if (value === "anonymous" || value === "guest") return "anonymous";
  return fallback;
}

export function normalizeAnonymousLocale(locale) {
  return SUPPORTED_LOCALES.has(locale) ? locale : DEFAULT_ANONYMOUS_LOCALE;
}

export function findAnonymousPersona(presetId) {
  return typeof presetId === "string"
    ? (PERSONA_BY_ID.get(presetId) ?? null)
    : null;
}

export function anonymousPersonaName(
  presetId,
  locale = DEFAULT_ANONYMOUS_LOCALE,
) {
  const persona = findAnonymousPersona(presetId) ?? ANONYMOUS_PERSONAS[0];
  return persona.names[normalizeAnonymousLocale(locale)];
}

export function anonymousAvatarIcon(presetId) {
  return findAnonymousPersona(presetId)?.icon ?? FALLBACK_ANONYMOUS_ICON;
}

export function playerAvatarIcon(player) {
  if (!player || player.avatarUrl) return "";
  return normalizeGameProfileSource(player.profileSource) === "anonymous"
    ? anonymousAvatarIcon(player.avatarPreset)
    : "";
}

function defaultRandomInt(max) {
  if (max <= 1) return 0;
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.getRandomValues === "function"
  ) {
    const limit = Math.floor(0x100000000 / max) * max;
    const buffer = new Uint32Array(1);
    let value;
    do {
      crypto.getRandomValues(buffer);
      value = buffer[0];
    } while (value >= limit);
    return value % max;
  }
  return Math.floor(Math.random() * max);
}

export function pickRandomAnonymousPresetId({
  excludeIds = [],
  rng = defaultRandomInt,
} = {}) {
  const excluded = new Set(excludeIds);
  const candidates = ANONYMOUS_PERSONAS.filter(
    (persona) => !excluded.has(persona.id),
  );
  const pool = candidates.length ? candidates : ANONYMOUS_PERSONAS;
  return pool[rng(pool.length)].id;
}

export function pickAnonymousPersona({
  preferredId = null,
  locale = DEFAULT_ANONYMOUS_LOCALE,
  usedPresets = new Set(),
  usedNicknames = new Set(),
  rng = defaultRandomInt,
} = {}) {
  const normalizedLocale = normalizeAnonymousLocale(locale);
  const presetSet =
    usedPresets instanceof Set ? usedPresets : new Set(usedPresets);
  const nameSet =
    usedNicknames instanceof Set
      ? usedNicknames
      : new Set(Array.from(usedNicknames, (name) => name.toLocaleLowerCase()));

  const preferred = findAnonymousPersona(preferredId);
  if (
    preferred &&
    !presetSet.has(preferred.id) &&
    !nameSet.has(preferred.names[normalizedLocale].toLocaleLowerCase())
  ) {
    return {
      avatarPreset: preferred.id,
      nickname: preferred.names[normalizedLocale],
    };
  }

  const available = ANONYMOUS_PERSONAS.filter(
    (persona) =>
      !presetSet.has(persona.id) &&
      !nameSet.has(persona.names[normalizedLocale].toLocaleLowerCase()),
  );
  if (available.length) {
    const chosen = available[rng(available.length)];
    return {
      avatarPreset: chosen.id,
      nickname: chosen.names[normalizedLocale],
    };
  }

  const fallback =
    preferred ?? ANONYMOUS_PERSONAS[rng(ANONYMOUS_PERSONAS.length)];
  const baseName = fallback.names[normalizedLocale];
  let suffix = 2;
  let nickname = `${baseName} #${suffix}`;
  while (nameSet.has(nickname.toLocaleLowerCase())) {
    suffix++;
    nickname = `${baseName} #${suffix}`;
  }
  return { avatarPreset: fallback.id, nickname };
}

export function disambiguateAccountNickname(
  rawName,
  account,
  usedNicknames = new Set(),
) {
  const nameSet =
    usedNicknames instanceof Set
      ? usedNicknames
      : new Set(Array.from(usedNicknames, (name) => name.toLocaleLowerCase()));
  const cleaned =
    typeof rawName === "string"
      ? rawName.trim().replace(CONTROL_CHAR_PATTERN, "")
      : "";
  const fallbackBase =
    account?.username ||
    (Number.isSafeInteger(account?.uid) ? `#${account.uid}` : "Player");
  const base = (cleaned || fallbackBase).slice(0, ACCOUNT_NICKNAME_MAX_LENGTH);

  if (!nameSet.has(base.toLocaleLowerCase())) return base;

  const primaryTag = account?.username
    ? ` (@${account.username})`
    : Number.isSafeInteger(account?.uid)
      ? ` #${account.uid}`
      : "";
  if (primaryTag) {
    const trimmedBase = base
      .slice(0, Math.max(1, ACCOUNT_NICKNAME_MAX_LENGTH - primaryTag.length))
      .trimEnd();
    const tagged = `${trimmedBase}${primaryTag}`;
    if (!nameSet.has(tagged.toLocaleLowerCase())) return tagged;
  }

  for (let index = 2; ; index++) {
    const suffix = ` #${index}`;
    const trimmedBase = base
      .slice(0, Math.max(1, ACCOUNT_NICKNAME_MAX_LENGTH - suffix.length))
      .trimEnd();
    const candidate = `${trimmedBase}${suffix}`;
    if (!nameSet.has(candidate.toLocaleLowerCase())) return candidate;
  }
}
