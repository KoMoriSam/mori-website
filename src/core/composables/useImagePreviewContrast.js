import { nextTick, onBeforeUnmount, reactive } from "vue";
import {
  evaluateZoneContrast,
  extractImageSampleBuffer,
  requestCorsSampleBuffer,
  resolveBackdropRgb,
} from "@/core/utils/image-contrast";

const ZONES = ["info", "caption", "close", "prev", "next", "footer"];

function createInitialTones() {
  return {
    info: "light",
    caption: "light",
    close: "light",
    prev: "light",
    next: "light",
    footer: "light",
  };
}

function getSlideFilter(slide) {
  return slide?.data?.sourceFilter || "";
}

function getSlideSource(slide) {
  const element = slide?.content?.element;
  return (
    (element instanceof HTMLImageElement && (element.currentSrc || element.src)) ||
    slide?.data?.src ||
    ""
  );
}

function getSlideCacheKey(slide) {
  const src = getSlideSource(slide);
  if (!src) return "";
  return `${src}\0${getSlideFilter(slide)}`;
}

export function useImagePreviewContrast({
  getMode,
  getHostElement,
  getCurrentSlide,
}) {
  const tones = reactive(createInitialTones());
  const zoneElements = new Map();
  const slideBufferCache = new Map();
  let measureFrameId = null;
  let themeObserver = null;
  let colorSchemeMedia = null;
  let cachedBackdropRgb = null;
  let sessionToken = 0;
  let probeToken = 0;

  const setZoneRef = (zone) => (node) => {
    const target =
      node instanceof HTMLElement
        ? node
        : node?.element instanceof HTMLElement
          ? node.element
          : node?.$el instanceof HTMLElement
            ? node.$el
            : null;
    if (target) {
      zoneElements.set(zone, target);
    } else {
      zoneElements.delete(zone);
    }
  };

  const getBackdropRgb = () => {
    if (!cachedBackdropRgb) {
      cachedBackdropRgb = resolveBackdropRgb(getHostElement(), getMode());
    }
    return cachedBackdropRgb;
  };

  const invalidateBackdrop = () => {
    cachedBackdropRgb = null;
  };

  const resolveSlideBuffer = (slide) => {
    const element = slide?.content?.element;
    if (
      !(element instanceof HTMLImageElement) ||
      !element.complete ||
      !element.naturalWidth ||
      !element.naturalHeight
    ) {
      return null;
    }

    const key = getSlideCacheKey(slide);
    if (!key) return null;

    if (slideBufferCache.has(key)) {
      return slideBufferCache.get(key);
    }

    const filter = getSlideFilter(slide);
    const extracted = extractImageSampleBuffer(element, { filter });
    if (!extracted) return null;

    if (!extracted.tainted) {
      slideBufferCache.set(key, extracted);
      return extracted;
    }

    // Mark as pending/tainted for immediate safe fallback, then silently probe CORS.
    slideBufferCache.set(key, extracted);
    const src = getSlideSource(slide);
    const session = sessionToken;
    const token = ++probeToken;
    void requestCorsSampleBuffer(src, { filter }).then((probed) => {
      if (session !== sessionToken) return;
      slideBufferCache.set(key, probed);
      if (token === probeToken && getSlideCacheKey(getCurrentSlide()) === key) {
        scheduleMeasure();
      }
    });
    return extracted;
  };

  const measureNow = () => {
    measureFrameId = null;
    const backdropRgb = getBackdropRgb();
    const slide = getCurrentSlide();
    const imageEl =
      slide?.content?.element instanceof HTMLImageElement
        ? slide.content.element
        : null;
    const hasLoadedImage = Boolean(
      imageEl &&
        imageEl.isConnected &&
        imageEl.complete &&
        imageEl.naturalWidth > 0 &&
        !slide?.content?.isError?.(),
    );
    const imageRect = hasLoadedImage ? imageEl.getBoundingClientRect() : null;
    const buffer = hasLoadedImage ? resolveSlideBuffer(slide) : null;

    for (const zone of ZONES) {
      const element = zoneElements.get(zone);
      if (!element || !element.isConnected) continue;
      const zoneRect = element.getBoundingClientRect();
      if (zoneRect.width <= 0 || zoneRect.height <= 0) continue;

      const nextTone = evaluateZoneContrast({
        zoneRect,
        imageRect,
        buffer,
        backdropRgb,
        currentTone: tones[zone],
      });
      if (tones[zone] !== nextTone) {
        tones[zone] = nextTone;
      }
    }
  };

  const cancelScheduledMeasure = () => {
    if (measureFrameId !== null) {
      window.cancelAnimationFrame(measureFrameId);
      measureFrameId = null;
    }
  };

  const scheduleMeasure = ({ afterTick = false } = {}) => {
    if (import.meta.env.SSR) return;
    if (afterTick) {
      void nextTick(() => scheduleMeasure());
      return;
    }
    if (measureFrameId !== null) return;
    measureFrameId = window.requestAnimationFrame(measureNow);
  };

  const invalidateSlideCache = (src) => {
    if (!src) {
      slideBufferCache.clear();
      return;
    }
    const prefix = `${src}\0`;
    for (const key of slideBufferCache.keys()) {
      if (key.startsWith(prefix)) slideBufferCache.delete(key);
    }
  };

  const handleThemeChange = () => {
    invalidateBackdrop();
    scheduleMeasure();
  };

  const startThemeWatch = () => {
    if (import.meta.env.SSR || getMode() !== "inline" || themeObserver) return;
    themeObserver = new MutationObserver(handleThemeChange);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    colorSchemeMedia = window.matchMedia("(prefers-color-scheme: dark)");
    colorSchemeMedia.addEventListener("change", handleThemeChange);
  };

  const stopThemeWatch = () => {
    themeObserver?.disconnect();
    themeObserver = null;
    colorSchemeMedia?.removeEventListener("change", handleThemeChange);
    colorSchemeMedia = null;
  };

  const reset = () => {
    sessionToken += 1;
    probeToken += 1;
    cancelScheduledMeasure();
    stopThemeWatch();
    invalidateBackdrop();
    slideBufferCache.clear();
    Object.assign(tones, createInitialTones());
  };

  onBeforeUnmount(reset);

  return {
    tones,
    setZoneRef,
    scheduleMeasure,
    invalidateSlideCache,
    startThemeWatch,
    reset,
  };
}
