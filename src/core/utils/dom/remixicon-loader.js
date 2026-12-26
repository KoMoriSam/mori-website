import { walkDocumentStyleRules } from "./stylesheets.js";

let fullIconsPromise = null;

export function loadFullRemixIcons() {
  if (import.meta.env.SSR) return Promise.resolve();
  fullIconsPromise ??= import("@/assets/font/remixicon-full.generated.css").catch(
    (error) => {
      fullIconsPromise = null;
      throw error;
    },
  );
  return fullIconsPromise;
}

export function collectLoadedRemixIcons() {
  const present = new Set();
  if (import.meta.env.SSR) return present;
  walkDocumentStyleRules((rule) => {
    if (!rule.selectorText || !rule.style?.getPropertyValue?.("--ri-svg")) {
      return;
    }
    for (const match of rule.selectorText.matchAll(/\.ri-([a-z0-9-]+)\b/g)) {
      present.add(`ri-${match[1]}`);
    }
  });
  return present;
}

export function ensureRemixIcons(icons = []) {
  if (import.meta.env.SSR || fullIconsPromise) return;
  const needed = icons
    .map((icon) => String(icon || "").trim())
    .filter((icon) => /^ri-[a-z0-9-]+$/u.test(icon));
  if (!needed.length) return;

  const present = collectLoadedRemixIcons();
  if (needed.some((icon) => !present.has(icon))) {
    void loadFullRemixIcons().catch(() => {});
  }
}
