import { onMounted, reactive } from "vue";
import { BUILTIN_SLIDE_CAPTIONS, BUILTIN_SLIDE_PHOTO_KEYS } from "@/core/constants/home-slides";
import { LOCALES, useLocale } from "@/i18n";
import { messageLoaders } from "@/i18n/message-groups";
import { SLIDE_LOCALES } from "../../../../shared/media.js";

export const SLIDE_LOCALE_TABS = Object.freeze([
  { code: "zh-CN", label: "中文" },
  { code: "en", label: "EN" },
  { code: "fr", label: "FR" },
  { code: "si", label: "සිංහල" },
]);

const SHORT_LABELS = Object.fromEntries(SLIDE_LOCALE_TABS.map((item) => [item.code, item.label]));

export function todaySlideIsoDate() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function createUniqueSlideId(items, base) {
  const slug = String(base || "slide")
    .toLowerCase()
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "slide";
  const used = new Set(items.map((item) => item.id));
  if (!used.has(slug)) return slug;
  for (let suffix = 2; suffix < 100; suffix++) {
    const candidate = `${slug}-${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
  return `slide-${Date.now().toString(36)}`;
}

export function useHomeSlideCaptions() {
  const { t, locale, i18n } = useLocale();
  const builtinPhotos = reactive({});

  onMounted(() => {
    void Promise.all(
      LOCALES.map(async ({ code }) => {
        const loader = messageLoaders[`./messages/${code}/home.json`];
        if (!loader) return;
        const messages = await loader();
        builtinPhotos[code] = messages?.home?.hero?.photos || {};
      }),
    );
  });

  function builtinFor(slide, field, code) {
    const photoKey = BUILTIN_SLIDE_PHOTO_KEYS[slide.id];
    if (!photoKey) return "";
    const loaded = builtinPhotos[code]?.[photoKey]?.[field];
    if (loaded) return loaded;
    if (code === locale.value) {
      const messageKey = `${BUILTIN_SLIDE_CAPTIONS[slide.id]}.${field}`;
      if (i18n.global.te(messageKey)) return t(messageKey);
    }
    return "";
  }

  function hasLocaleCoverage(slide, code) {
    return Boolean(
      slide.location?.[code]?.trim() ||
      slide.description?.[code]?.trim() ||
      builtinFor(slide, "location", code) ||
      builtinFor(slide, "description", code),
    );
  }

  function slideLocaleInfo(slide) {
    const missing = [];
    for (const code of SLIDE_LOCALES) {
      if (!hasLocaleCoverage(slide, code)) missing.push(SHORT_LABELS[code]);
    }
    return { filled: SLIDE_LOCALES.length - missing.length, missing };
  }

  return { builtinFor, hasLocaleCoverage, slideLocaleInfo };
}
