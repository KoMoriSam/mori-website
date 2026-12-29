import { createBaseLocaleService } from "./core.js";
import { messageLoaders } from "./message-groups.js";

export { LOCALES, useLocale } from "./core.js";
/** @public Loaded dynamically via Vite ssrLoadModule in scripts/checks/build-assets.mjs */
export { LOCALE_SERVICE } from "./core.js";

export function createLocaleService({ loaders = messageLoaders } = {}) {
  return createBaseLocaleService({ loaders });
}
