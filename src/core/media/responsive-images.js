import { shallowRef } from "vue";
import {
  canonicalAssetUrl,
  createManifestRegistry,
} from "./manifest-registry.js";
import { buildRetryImageUrl, stripRetryParam } from "./image-retry.js";

const entries = shallowRef(new Map());
let imageReads;
export function trackImageReads() {
  imageReads = new Set();
  return imageReads;
}
export function stopTrackingImageReads() {
  imageReads = undefined;
}
export function imageDependency(src) {
  return entries.value.get(src) || null;
}
const DEFAULT_SIZES = "(max-width: 768px) calc(100vw - 2rem), 960px";

const registry = createManifestRegistry({
  manifestPath: "_optimized/manifest.json",
  field: "images",
  applyManifest({ base, records, resolveAsset }) {
    const next = new Map(
      [...entries.value].filter(([key]) => !key.startsWith(base)),
    );
    for (const [source, entry] of Object.entries(records)) {
      const original = resolveAsset(source);
      if (
        !original ||
        !Number.isInteger(entry?.width) ||
        entry.width <= 0 ||
        !Number.isInteger(entry.height) ||
        entry.height <= 0 ||
        !Array.isArray(entry.variants)
      )
        continue;
      const variants = entry.variants
        .flatMap((variant) => {
          const src = resolveAsset(variant?.src);
          return src &&
            Number.isInteger(variant.width) &&
            variant.width > 0 &&
            variant.width <= entry.width
            ? [{ src, width: variant.width }]
            : [];
        })
        .sort((a, b) => a.width - b.width);
      if (variants.length) {
        const value = {
          original,
          width: entry.width,
          height: entry.height,
          variants,
        };
        next.set(original, value);
        variants.forEach(({ src }) => next.set(src, value));
      }
    }
    entries.value = next;
  },
});

export function registerImageEntries(records = []) {
  if (!Array.isArray(records) || !records.length) return;
  const next = new Map(entries.value);
  for (const entry of records) {
    if (
      !entry?.original ||
      !Array.isArray(entry.variants) ||
      !entry.variants.length
    ) {
      continue;
    }
    next.set(entry.original, entry);
    entry.variants.forEach(({ src }) => next.set(src, entry));
  }
  entries.value = next;
}

export function registerImageManifest(manifest, base) {
  registry.register(base, manifest);
}

export const loadImageManifest = registry.load;

function createResponsiveErrorHandler(onError) {
  return (event) => {
    if (restoreOriginalImage(event)) return;
    onError(event);
  };
}

export function getImageAttrs(src, sizes = DEFAULT_SIZES, options = {}) {
  const { onError, retryAttempt = 0 } = options;
  const cleanSrc = stripRetryParam(src);
  const key = canonicalAssetUrl(cleanSrc);
  imageReads?.add(key);
  const entry = entries.value.get(key);
  if (!entry) {
    const resolvedSrc =
      retryAttempt > 0 ? buildRetryImageUrl(cleanSrc, retryAttempt) : src;
    return typeof onError === "function"
      ? { src: resolvedSrc, onError }
      : { src: resolvedSrc };
  }
  const fallback =
    entry.variants.find((variant) => variant.width >= 640) ||
    entry.variants.at(-1);
  const withRetry = (url) =>
    retryAttempt > 0 ? buildRetryImageUrl(url, retryAttempt) : url;
  return {
    src: withRetry(fallback.src),
    srcset: entry.variants
      .map((variant) => `${withRetry(variant.src)} ${variant.width}w`)
      .join(", "),
    sizes,
    decoding: "async",
    "data-original-src": withRetry(entry.original),
    "data-original-width": entry.width,
    "data-original-height": entry.height,
    onError:
      typeof onError === "function"
        ? createResponsiveErrorHandler(onError)
        : restoreOriginalImage,
  };
}

export function restoreOriginalImage(event) {
  const image = event.currentTarget;
  const original = image?.getAttribute("data-original-src");
  if (!original || image.getAttribute("src") === original) return false;
  event.stopImmediatePropagation?.();
  image.removeAttribute("srcset");
  image.removeAttribute("sizes");
  image.src = original;
  return true;
}

export function syncImageElementState(image, { onLoad, onError } = {}) {
  if (!image?.complete) return;
  if (image.naturalWidth > 0) {
    onLoad?.({ currentTarget: image });
    return;
  }
  // HTML spec: <img srcset> and <img loading="lazy"> report complete=true,
  // naturalWidth=0, and currentSrc="" before their request even starts.
  if (!image.currentSrc) return;
  if (restoreOriginalImage({ currentTarget: image })) return;
  onError?.({ currentTarget: image });
}

export function getImageUrl(src, width = 1440) {
  const key = canonicalAssetUrl(src);
  imageReads?.add(key);
  const entry = entries.value.get(key);
  return entry
    ? (
        entry.variants.find((variant) => variant.width >= width) ||
        entry.variants.at(-1)
      ).src
    : src;
}
