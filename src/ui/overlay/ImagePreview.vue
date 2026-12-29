<template>
  <div
    v-if="mode === 'inline'"
    ref="inlineHost"
    v-bind="$attrs"
    class="image-preview-host relative overflow-hidden"
    role="group"
    :aria-label="localizeText(ariaLabel)"
  ></div>

  <Teleport v-if="toolbarTarget" :to="toolbarTarget">
    <div
      class="preview-layout"
      data-reader-interactive
      @pointerdown.stop
      @click.stop
      @contextmenu.prevent
    >
      <div
        v-if="isLoading"
        class="preview-loading"
        role="status"
        aria-live="polite"
        :aria-label="translate('common.imagePreview.loading')"
      >
        <span
          class="loading loading-spinner loading-xl text-primary"
          aria-hidden="true"
        ></span>
      </div>

      <div
        v-else-if="slideError"
        class="preview-error"
        data-preview-error
        role="alert"
      >
        <div
          class="flex max-w-xs flex-col items-center gap-3 rounded-box border px-6 py-5 text-center backdrop-blur-md"
          :class="
            mode === 'fullscreen'
              ? 'border-white/15 bg-black/55 text-white'
              : 'border-base-300 bg-base-200/90 text-base-content'
          "
        >
          <i
            :class="slideRetryState.reason === 'offline' ? 'ri-wifi-off-line' : 'ri-file-damage-line'"
            class="text-3xl opacity-75"
            aria-hidden="true"
          ></i>
          <p class="text-sm leading-relaxed text-balance">
            {{ slideErrorMessage }}
          </p>
          <button
            v-if="slideRetryState.reason !== 'unsupported'"
            type="button"
            class="btn btn-sm"
            :class="
              mode === 'fullscreen'
                ? 'btn-ghost border-white/25 bg-white/10 text-white hover:bg-white/20 disabled:text-white/40'
                : 'btn-ghost border-base-300 bg-base-100'
            "
            :disabled="!slideRetryState.allowed"
            @click="retryCurrentSlide"
          >
            <i class="ri-refresh-line text-sm" aria-hidden="true"></i>
            <span class="tabular-nums">{{ slideRetryButtonLabel }}</span>
          </button>
        </div>
      </div>

      <header v-if="mode === 'fullscreen'" class="preview-header">
        <p
          :ref="setContrastZoneRef('info')"
          class="preview-info preview-text mt-1 rounded-field px-2.5 py-1.5 text-center text-xs tabular-nums leading-relaxed"
          :data-preview-tone="contrastTones.info"
          :aria-label="
            translate('common.imagePreview.position', {
              p0: currentIndex + 1,
              p1: totalImages,
            })
          "
        >
          <span class="font-bold">{{ currentIndex + 1 }}</span>
          <span class="opacity-65"> / {{ totalImages }}</span>
        </p>

        <p
          v-if="caption"
          :ref="setContrastZoneRef('caption')"
          class="preview-caption preview-text mt-1 rounded-field px-3 py-1.5 text-center text-xs leading-relaxed text-balance"
          :data-preview-tone="contrastTones.caption"
        >
          {{ caption }}
        </p>

        <Tooltip
          :ref="setContrastZoneRef('close')"
          placement="bottom"
          align="end"
          as="button"
          trigger-class="inline-flex"
          type="button"
          class="btn btn-circle btn-ghost preview-btn preview-close"
          :data-preview-tone="contrastTones.close"
          data-preview-control
          :aria-label="translate('common.imagePreview.close')"
          :text="translate('common.modal.close')"
          @click="close"
        >
          <i class="ri-close-line text-xl" aria-hidden="true"></i>
        </Tooltip>
      </header>

      <Tooltip
        :ref="setContrastZoneRef('prev')"
        placement="right"
        align="center"
        as="button"
        trigger-class="inline-flex"
        type="button"
        class="btn btn-square btn-lg btn-ghost preview-btn preview-prev"
        :data-preview-tone="contrastTones.prev"
        data-preview-control
        :disabled="cannotGoPrevious"
        :aria-label="translate('common.imagePreview.previousLabel')"
        :text="translate('common.imagePreview.previous')"
        @click="previous"
      >
        <i class="ri-arrow-left-wide-line text-3xl" aria-hidden="true"></i>
      </Tooltip>

      <Tooltip
        :ref="setContrastZoneRef('next')"
        placement="left"
        align="center"
        as="button"
        trigger-class="inline-flex"
        type="button"
        class="btn btn-square btn-lg btn-ghost preview-btn preview-next"
        :data-preview-tone="contrastTones.next"
        data-preview-control
        :disabled="cannotGoNext"
        :aria-label="translate('common.imagePreview.nextLabel')"
        :text="translate('common.imagePreview.next')"
        @click="next"
      >
        <i class="ri-arrow-right-wide-line text-3xl" aria-hidden="true"></i>
      </Tooltip>

      <div
        :ref="setContrastZoneRef('footer')"
        class="preview-footer rounded-box p-1"
        :data-preview-tone="contrastTones.footer"
        data-preview-control
        :aria-label="translate('common.imagePreview.controls')"
      >
        <Tooltip
          placement="top"
          align="center"
          as="button"
          trigger-class="inline-flex"
          type="button"
          class="btn btn-square btn-ghost preview-btn"
          :data-preview-tone="footerButtonTone"
          :disabled="cannotZoomOut"
          :aria-label="translate('common.imagePreview.zoomOut')"
          :text="translate('markdown.mermaid.zoomOut')"
          @click="changeZoom(1 / ZOOM_FACTOR)"
        >
          <i class="ri-zoom-out-line text-lg" aria-hidden="true"></i>
        </Tooltip>
        <Tooltip
          placement="top"
          align="center"
          as="button"
          trigger-class="inline-flex"
          type="button"
          class="btn btn-ghost font-mono preview-btn preview-zoom-value"
          :data-preview-tone="footerButtonTone"
          :disabled="cannotResetZoom"
          :aria-label="
            translate('common.imagePreview.zoomHint', { p0: zoomPercent })
          "
          :text="translate('common.imagePreview.fit')"
          @click="resetZoom"
        >
          {{ zoomPercent }}%
          <i
            v-if="!cannotResetZoom"
            class="ri-reset-left-line text-xs opacity-65"
            aria-hidden="true"
          ></i>
        </Tooltip>
        <Tooltip
          placement="top"
          align="center"
          as="button"
          trigger-class="inline-flex"
          type="button"
          class="btn btn-square btn-ghost preview-btn"
          :data-preview-tone="footerButtonTone"
          :disabled="cannotZoomIn"
          :aria-label="translate('common.imagePreview.zoomIn')"
          :text="translate('markdown.mermaid.zoomIn')"
          @click="changeZoom(ZOOM_FACTOR)"
        >
          <i class="ri-zoom-in-line text-lg" aria-hidden="true"></i>
        </Tooltip>
      </div>
    </div>
  </Teleport>

  <Teleport v-if="overlayTarget" :to="overlayTarget">
    <div class="image-preview-overlay size-full">
      <slot
        name="overlay"
        :slide="currentSlideData"
        :index="currentIndex"
      ></slot>
    </div>
  </Teleport>
</template>

<script setup>
import PhotoSwipe from "photoswipe";
import "photoswipe/style.css";
import Tooltip from "@/ui/display/Tooltip.vue";

import { useLocale } from "@/i18n";
const { t: translate, text: localizeText } = useLocale();

import {
  computed,
  nextTick,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  ref,
  useSlots,
  watch,
} from "vue";

import { useImagePreviewContrast } from "@/core/composables/useImagePreviewContrast";
import { useModalClose } from "@/core/composables/useModalClose";
import { useToast } from "@/core/composables/useToast";
import {
  buildRetryImageUrl,
  imageRetryController,
  stripRetryParam,
} from "@/core/media/image-retry";

const ZOOM_FACTOR = 1.25;
const ZOOM_EPSILON = 0.005;
const PRELOADER_DELAY = 400;
const FILTER_TRANSITION_DURATION = 333;
const FALLBACK_IMAGE_WIDTH = 1200;
const FALLBACK_IMAGE_HEIGHT = 800;

defineOptions({ inheritAttrs: false });

const props = defineProps({
  mode: {
    type: String,
    default: "fullscreen",
    validator: (value) => ["fullscreen", "inline"].includes(value),
  },
  slides: {
    type: Array,
    default: () => [],
  },
  index: {
    type: Number,
    default: 0,
  },
  ariaLabel: {
    type: String,
    default: "图片预览",
  },
});

const emit = defineEmits(["update:index"]);
const slots = useSlots();

const toast = useToast({ position: "center", closable: false });
const inlineHost = ref(null);
const toolbarTarget = ref(null);
const overlayTarget = ref(null);
const activeSlides = ref([]);
const caption = ref("");
const currentIndex = ref(0);
const totalImages = ref(1);
const currentZoom = ref(1);
const initialZoom = ref(1);
const maximumZoom = ref(1);
const isLoading = ref(false);
const slideError = ref(false);
const retryVersion = ref(0);
const retryClock = ref(0);

let photoSwipe = null;
let preloaderTimer = null;
let resizeObserver = null;
let pendingInlinePreview = null;
let unmounted = false;
let retryTickerId = null;
let activeRetryUrl = "";

const {
  tones: contrastTones,
  setZoneRef: setContrastZoneRef,
  scheduleMeasure: scheduleContrastMeasure,
  invalidateSlideCache: invalidateContrastSlideCache,
  startThemeWatch: startContrastThemeWatch,
  reset: resetContrast,
} = useImagePreviewContrast({
  getMode: () => props.mode,
  getHostElement: () => inlineHost.value,
  getCurrentSlide: () => photoSwipe?.currSlide || null,
});

const footerButtonTone = computed(() =>
  contrastTones.footer === "dark" ? "dark" : "light",
);

const unsubscribeRetry = import.meta.env.SSR
  ? () => {}
  : imageRetryController.subscribe(() => {
      retryVersion.value += 1;
    });

const stopRetryTicker = () => {
  if (retryTickerId !== null) {
    window.clearInterval(retryTickerId);
    retryTickerId = null;
  }
};

const currentSlideData = computed(
  () => activeSlides.value[currentIndex.value] || null,
);

const currentSlideCanonicalUrl = computed(() =>
  stripRetryParam(currentSlideData.value?.src || ""),
);

const slideRetryState = computed(() => {
  retryVersion.value;
  retryClock.value;
  if (!currentSlideCanonicalUrl.value) {
    return { allowed: false, reason: "unsupported", remainingMs: 0 };
  }
  return imageRetryController.getStatus(currentSlideCanonicalUrl.value);
});

const slideRetryCountdown = computed(() =>
  slideRetryState.value.remainingMs > 0
    ? Math.ceil(slideRetryState.value.remainingMs / 1000)
    : 0,
);

const slideErrorMessage = computed(() => {
  if (slideRetryState.value.reason === "offline") {
    return translate("common.imageLoad.offline");
  }
  if (slideRetryState.value.reason === "exhausted") {
    return translate("common.imageLoad.limitReached");
  }
  return translate("common.imagePreview.imageFailed");
});

const slideRetryButtonLabel = computed(() =>
  slideRetryCountdown.value > 0
    ? translate("common.imageLoad.reloadCountdown", {
        p0: slideRetryCountdown.value,
      })
    : translate("common.imageLoad.reload"),
);

watch(
  () => slideError.value && slideRetryState.value.remainingMs > 0,
  (active) => {
    if (import.meta.env.SSR) return;
    if (active && retryTickerId === null) {
      retryTickerId = window.setInterval(() => {
        retryClock.value += 1;
      }, 500);
    } else if (!active) {
      stopRetryTicker();
    }
  },
  { immediate: true },
);

const syncSlideErrorState = (instance = photoSwipe) => {
  slideError.value = Boolean(instance?.currSlide?.content?.isError?.());
};

const retryCurrentSlide = () => {
  const instance = photoSwipe;
  const index = currentIndex.value;
  const slide = activeSlides.value[index];
  const canonicalUrl = stripRetryParam(slide?.src || "");
  if (!instance || !canonicalUrl) return;

  const started = imageRetryController.beginRetry(canonicalUrl);
  if (!started.started) return;

  if (activeRetryUrl && activeRetryUrl !== canonicalUrl) {
    imageRetryController.cancelRetry(activeRetryUrl);
  }
  activeRetryUrl = canonicalUrl;
  slideError.value = false;
  clearPreloader();
  isLoading.value = true;

  const nextSrc = buildRetryImageUrl(canonicalUrl, started.attempt);
  const updated = {
    ...slide,
    src: nextSrc,
    msrc: nextSrc,
  };
  activeSlides.value = activeSlides.value.map((item, idx) =>
    idx === index ? updated : item,
  );
  instance.options.dataSource = activeSlides.value;
  instance.refreshSlideContent(index);
};

const zoomPercent = computed(() =>
  Math.round((currentZoom.value / Math.max(initialZoom.value, 0.001)) * 100),
);
const cannotZoomOut = computed(
  () => currentZoom.value <= initialZoom.value + ZOOM_EPSILON,
);
const cannotZoomIn = computed(
  () => currentZoom.value >= maximumZoom.value - ZOOM_EPSILON,
);
const cannotResetZoom = computed(
  () => Math.abs(currentZoom.value - initialZoom.value) <= ZOOM_EPSILON,
);
const cannotGoPrevious = computed(() => currentIndex.value <= 0);
const cannotGoNext = computed(
  () => currentIndex.value >= totalImages.value - 1,
);

const syncZoomState = (slide = photoSwipe?.currSlide) => {
  if (!slide) return;

  currentZoom.value = slide.currZoomLevel;
  initialZoom.value = slide.zoomLevels.initial;
  maximumZoom.value = slide.zoomLevels.max;
};

const syncGalleryState = (instance = photoSwipe) => {
  if (!instance?.currSlide) return;

  currentIndex.value = instance.currIndex;
  totalImages.value = instance.getNumItems();
  caption.value = instance.currSlide.data.caption || "";
  syncZoomState(instance.currSlide);
};

const clearPreloader = () => {
  if (preloaderTimer) {
    window.clearTimeout(preloaderTimer);
    preloaderTimer = null;
  }
  isLoading.value = false;
};

const syncPreloader = (instance = photoSwipe) => {
  clearPreloader();
  if (!instance?.currSlide?.content.isLoading()) return;

  preloaderTimer = window.setTimeout(() => {
    preloaderTimer = null;
    isLoading.value = Boolean(instance.currSlide?.content.isLoading());
  }, PRELOADER_DELAY);
};

const changeZoom = (factor) => {
  const slide = photoSwipe?.currSlide;
  if (!slide) return;

  const nextZoom = Math.min(
    slide.zoomLevels.max,
    Math.max(slide.zoomLevels.initial, slide.currZoomLevel * factor),
  );
  slide.zoomTo(nextZoom, undefined, 180);
};

const resetZoom = () => {
  const slide = photoSwipe?.currSlide;
  if (!slide) return;
  slide.zoomTo(slide.zoomLevels.initial, undefined, 180);
};

const previous = () => photoSwipe?.prev();
const next = () => photoSwipe?.next();
const closePhotoSwipe = () => photoSwipe?.close();
const modalClose = useModalClose({ onClose: closePhotoSwipe });
const close = () => {
  if (props.mode === "fullscreen") modalClose.requestClose();
};

const normalizeSlides = (slides) =>
  Array.from(slides || [])
    .map((slide, index) => {
      const src = String(slide?.src || "");
      if (!src) return null;

      return {
        ...slide,
        id: slide.id ?? `${src}-${index}`,
        src,
        msrc: slide.msrc || src,
        width: Number(slide.width) || FALLBACK_IMAGE_WIDTH,
        height: Number(slide.height) || FALLBACK_IMAGE_HEIGHT,
        alt: slide.alt || "",
        caption: slide.caption || "",
      };
    })
    .filter(Boolean);

const preventContextMenu = (event) => event.preventDefault();

const disableImageContextMenu = (element) => {
  if (!(element instanceof HTMLImageElement)) return;
  element.addEventListener("contextmenu", preventContextMenu);
};

const prepareSourceFilter = (element, content) => {
  const { sourceFilter, sourceFilterFrom } = content?.data || {};
  if (!element || !sourceFilter) return;

  element.style.filter = sourceFilterFrom || sourceFilter;
  if (sourceFilterFrom) {
    element.style.transition = `filter ${FILTER_TRANSITION_DURATION}ms cubic-bezier(.4, 0, .22, 1)`;
  }
};

const animateSourceFilter = (element, content) => {
  const sourceFilter = content?.data.sourceFilter;
  if (!element || !sourceFilter) return;
  element.style.filter = sourceFilter;
};

const restoreSourceFilter = (content) => {
  const sourceFilterFrom = content?.data.sourceFilterFrom;
  if (!sourceFilterFrom) return;

  if (content.placeholder?.element) {
    content.placeholder.element.style.filter = sourceFilterFrom;
  }
  if (content.element) {
    content.element.style.filter = sourceFilterFrom;
  }
};

const updateLoadedDimensions = (slide, content) => {
  const image = content?.element;
  if (
    !slide ||
    content?.data.preserveDeclaredDimensions ||
    !(image instanceof HTMLImageElement) ||
    !image.naturalWidth ||
    !image.naturalHeight ||
    (slide.width === image.naturalWidth && slide.height === image.naturalHeight)
  ) {
    return;
  }

  content.width = image.naturalWidth;
  content.height = image.naturalHeight;
  content.data.width = image.naturalWidth;
  content.data.height = image.naturalHeight;
  slide.width = image.naturalWidth;
  slide.height = image.naturalHeight;
  slide.resize();
};

const sizeOverlayHost = (host, width, height) => {
  if (!host) return;
  host.style.width = `${Math.max(0, Number(width) || 0)}px`;
  host.style.height = `${Math.max(0, Number(height) || 0)}px`;
};

const ensureOverlayHost = (slide) => {
  if (!slots.overlay || !slide?.container) return null;

  let host = slide.container.querySelector(
    ":scope > .image-preview-overlay-host",
  );
  if (!host) {
    host = document.createElement("div");
    host.className = "image-preview-overlay-host";
    slide.container.appendChild(host);
  }
  sizeOverlayHost(
    host,
    slide.content?.displayedImageWidth,
    slide.content?.displayedImageHeight,
  );
  return host;
};

const syncOverlayTarget = (instance = photoSwipe) => {
  overlayTarget.value = ensureOverlayHost(instance?.currSlide);
};

const resetPreviewState = () => {
  clearPreloader();
  stopRetryTicker();
  resetContrast();
  if (activeRetryUrl) {
    imageRetryController.cancelRetry(activeRetryUrl);
    activeRetryUrl = "";
  }
  slideError.value = false;
  toolbarTarget.value = null;
  overlayTarget.value = null;
  caption.value = "";
  currentIndex.value = 0;
  totalImages.value = 1;
  currentZoom.value = 1;
  initialZoom.value = 1;
  maximumZoom.value = 1;
};

const createPreview = ({ slides, index = 0, pointer = null } = {}) => {
  const dataSource = normalizeSlides(slides);
  if (
    typeof window === "undefined" ||
    !dataSource.length ||
    photoSwipe ||
    (props.mode === "inline" && !inlineHost.value)
  ) {
    return;
  }

  activeSlides.value = dataSource;
  const inline = props.mode === "inline";
  const initialIndex = Math.min(
    dataSource.length - 1,
    Math.max(0, Number(index) || 0),
  );
  const instance = new PhotoSwipe({
    dataSource,
    index: initialIndex,
    initialPointerPos:
      !inline &&
      pointer &&
      Number.isFinite(pointer.x) &&
      Number.isFinite(pointer.y)
        ? pointer
        : null,
    mainClass: `preview image-preview--${props.mode}`,
    appendToEl: inline ? inlineHost.value : undefined,
    getViewportSizeFn: inline
      ? () => ({
          x: inlineHost.value?.clientWidth || 0,
          y: inlineHost.value?.clientHeight || 0,
        })
      : undefined,
    bgOpacity: inline ? 0 : 0.92,
    loop: false,
    allowPanToNext: true,
    wheelToZoom: true,
    secondaryZoomLevel: (zoomLevels) =>
      Math.min(zoomLevels.max, Math.max(1, zoomLevels.initial * 2)),
    imageClickAction: "zoom",
    bgClickAction: inline ? false : "close",
    tapAction: inline ? false : "toggle-controls",
    doubleTapAction: "zoom",
    closeOnVerticalDrag: !inline,
    pinchToClose: !inline,
    escKey: !inline,
    arrowKeys: !inline,
    trapFocus: !inline,
    returnFocus: !inline,
    clickToCloseNonZoomable: false,
    showHideAnimationType: inline ? "none" : "zoom",
    showAnimationDuration: inline ? 0 : 333,
    hideAnimationDuration: inline ? 0 : 333,
    arrowPrev: false,
    arrowNext: false,
    counter: false,
    close: false,
    zoom: false,
    preloader: false,
    errorMsg: "",
    paddingFn: (_viewportSize, itemData) => ({
      top: 16,
      right: 16,
      bottom: 16,
      left: 16,
    }),
  });
  let openingFilterTransitionStarted = false;

  instance.on("uiRegister", () => {
    instance.ui.registerElement({
      name: "controls",
      className: "preview-ui",
      appendTo: "root",
      onInit: (element) => {
        toolbarTarget.value = element;
      },
    });
  });
  instance.on("firstUpdate", () => {
    if (!inline) return;
    instance.element?.setAttribute("role", "group");
    instance.element?.setAttribute("aria-label", localizeText(props.ariaLabel));
  });
  instance.on("change", () => {
    syncGalleryState(instance);
    syncPreloader(instance);
    syncSlideErrorState(instance);
    syncOverlayTarget(instance);
    scheduleContrastMeasure({ afterTick: true });
    if (inline && currentIndex.value !== props.index) {
      emit("update:index", currentIndex.value);
    }
  });
  instance.on("zoomPanUpdate", ({ slide }) => {
    if (slide === instance.currSlide) {
      syncZoomState(slide);
      scheduleContrastMeasure();
    }
  });
  instance.on("resize", () => {
    scheduleContrastMeasure();
  });
  instance.on("contentLoad", ({ content }) => {
    if (openingFilterTransitionStarted || instance.opener.isOpen) {
      animateSourceFilter(content.placeholder?.element, content);
    } else {
      prepareSourceFilter(content.placeholder?.element, content);
    }
  });
  instance.on("contentLoadImage", ({ content }) => {
    disableImageContextMenu(content.element);
    if (openingFilterTransitionStarted || instance.opener.isOpen) {
      animateSourceFilter(content.element, content);
    } else {
      prepareSourceFilter(content.element, content);
    }
  });
  instance.on("contentAppendImage", ({ content }) => {
    if (openingFilterTransitionStarted || instance.opener.isOpen) {
      animateSourceFilter(content.element, content);
    }
    if (content.slide === instance.currSlide) syncOverlayTarget(instance);
  });
  instance.on("contentResize", ({ content, width, height }) => {
    if (content.slide !== instance.currSlide) return;
    const host = ensureOverlayHost(content.slide);
    sizeOverlayHost(host, width, height);
    overlayTarget.value = host;
    scheduleContrastMeasure();
  });
  instance.on("openingAnimationStart", () => {
    openingFilterTransitionStarted = true;
    const content = instance.currSlide?.content;
    if (!content) return;

    animateSourceFilter(content.placeholder?.element, content);
    animateSourceFilter(content.element, content);
  });
  instance.on("openingAnimationEnd", () => {
    const content = instance.currSlide?.content;
    if (!content) return;

    animateSourceFilter(content.placeholder?.element, content);
    animateSourceFilter(content.element, content);
    scheduleContrastMeasure();
  });
  instance.on("closingAnimationStart", () => {
    if (instance.currSlide) restoreSourceFilter(instance.currSlide.content);
  });
  instance.on("loadComplete", ({ slide, content, isError }) => {
    if (
      !isError &&
      content.element instanceof HTMLImageElement &&
      !content.element.naturalWidth
    ) {
      content.onError();
      return;
    }

    const slideUrl = stripRetryParam(slide?.data?.src || "");
    if (isError) {
      if (slideUrl && activeRetryUrl === slideUrl) {
        imageRetryController.recordFailure(slideUrl, { wasManualRetry: true });
        activeRetryUrl = "";
      }
    } else {
      if (slideUrl) {
        imageRetryController.recordSuccess(slideUrl);
        if (activeRetryUrl === slideUrl) activeRetryUrl = "";
      }
      updateLoadedDimensions(slide, content);
    }
    if (slide === instance.currSlide) {
      syncPreloader(instance);
      syncSlideErrorState(instance);
      if (!isError) {
        const loadedSrc =
          (content.element instanceof HTMLImageElement &&
            (content.element.currentSrc || content.element.src)) ||
          slide?.data?.src;
        invalidateContrastSlideCache(loadedSrc);
      }
      scheduleContrastMeasure();
    }
  });
  instance.on("afterInit", () => {
    syncGalleryState(instance);
    syncPreloader(instance);
    syncSlideErrorState(instance);
    syncOverlayTarget(instance);
    startContrastThemeWatch();
    scheduleContrastMeasure({ afterTick: true });
  });
  instance.on("destroy", () => {
    if (photoSwipe !== instance) return;
    photoSwipe = null;
    resetPreviewState();
    if (!inline) {
      activeSlides.value = [];
      modalClose.discard({ close: false });
    }
    if (inline && pendingInlinePreview && !unmounted) {
      const pending = pendingInlinePreview;
      pendingInlinePreview = null;
      void nextTick(() => createPreview(pending));
    }
  });

  photoSwipe = instance;
  if (!inline) modalClose.activate();

  try {
    instance.init();
  } catch (error) {
    console.error("图片预览打开失败", error);
    photoSwipe = null;
    resetPreviewState();
    if (!inline) modalClose.discard({ close: false });
    toast.error(translate("common.imagePreview.openFailed"));
  }
};

const open = ({ slides, index = 0, pointer = null } = {}) => {
  if (props.mode !== "fullscreen") return;
  createPreview({ slides, index, pointer });
};

const stopPreview = () => {
  if (!photoSwipe) {
    resetPreviewState();
    return;
  }
  photoSwipe.options.showHideAnimationType = "none";
  photoSwipe.close();
};

const inlineSlideKeys = () =>
  normalizeSlides(props.slides).map(
    (slide) => `${slide.id}:${slide.src}:${slide.revision ?? ""}`,
  );

const captureSlideViewState = (slide) => {
  if (!slide) return null;
  return {
    zoomRatio: slide.currZoomLevel / Math.max(slide.zoomLevels.initial, 0.001),
    pan: { x: slide.pan.x, y: slide.pan.y },
  };
};

const restoreSlideViewState = (slide, state) => {
  if (!slide || !state) return;
  slide.zoomTo(slide.zoomLevels.initial * state.zoomRatio, false, 0);
  slide.panTo(state.pan.x, state.pan.y);
};

const getMountedSlide = (slideIndex) =>
  photoSwipe?.mainScroll?.itemHolders.find(
    (holder) => holder.slide?.index === slideIndex,
  )?.slide || null;

const canSwapSlideImageInPlace = (previousSlide, nextSlide, slide) =>
  Boolean(
    previousSlide &&
    previousSlide.src !== nextSlide.src &&
    previousSlide.width === nextSlide.width &&
    previousSlide.height === nextSlide.height &&
    slide?.content?.element instanceof HTMLImageElement &&
    slide.content.element.isConnected &&
    !slide.content.isError(),
  );

const syncInlineSlides = () => {
  if (props.mode !== "inline") return;
  const nextSlides = normalizeSlides(props.slides);
  if (!nextSlides.length) {
    pendingInlinePreview = null;
    stopPreview();
    activeSlides.value = [];
    return;
  }
  if (pendingInlinePreview) {
    pendingInlinePreview = { slides: nextSlides, index: props.index };
    activeSlides.value = nextSlides;
    return;
  }
  if (!photoSwipe) {
    createPreview({ slides: nextSlides, index: props.index });
    return;
  }

  const previousStructure = activeSlides.value
    .map((slide) => slide.id)
    .join("|");
  const nextStructure = nextSlides.map((slide) => slide.id).join("|");
  if (previousStructure !== nextStructure) {
    pendingInlinePreview = { slides: nextSlides, index: props.index };
    stopPreview();
    activeSlides.value = nextSlides;
    return;
  }

  const previousSlides = activeSlides.value;
  const changedIndexes = nextSlides.flatMap((slide, slideIndex) => {
    const previousSlide = previousSlides[slideIndex];
    return previousSlide?.src !== slide.src ||
      previousSlide?.revision !== slide.revision ||
      previousSlide?.width !== slide.width ||
      previousSlide?.height !== slide.height
      ? [slideIndex]
      : [];
  });
  activeSlides.value = nextSlides;
  photoSwipe.options.dataSource = nextSlides;
  changedIndexes.forEach((slideIndex) => {
    const previousSlide = previousSlides[slideIndex];
    const nextSlide = nextSlides[slideIndex];
    const mountedSlide = getMountedSlide(slideIndex);
    if (canSwapSlideImageInPlace(previousSlide, nextSlide, mountedSlide)) {
      const imageEl = mountedSlide.content.element;
      mountedSlide.data = nextSlide;
      mountedSlide.content.data = nextSlide;
      if (mountedSlide.content.placeholder) {
        mountedSlide.content.placeholder.destroy();
        mountedSlide.content.placeholder = undefined;
      }
      invalidateContrastSlideCache(previousSlide.src);
      imageEl.addEventListener("load", () => scheduleContrastMeasure(), {
        once: true,
      });
      imageEl.src = nextSlide.src;
      if (imageEl.complete && imageEl.naturalWidth > 0) {
        scheduleContrastMeasure();
      }
      return;
    }
    const viewState =
      slideIndex === photoSwipe?.currIndex
        ? captureSlideViewState(photoSwipe.currSlide)
        : null;
    photoSwipe?.refreshSlideContent(slideIndex);
    if (slideIndex === photoSwipe?.currIndex) {
      restoreSlideViewState(photoSwipe.currSlide, viewState);
    }
  });
};

onMounted(() => {
  if (props.mode !== "inline") return;
  resizeObserver = new ResizeObserver(() => {
    photoSwipe?.updateSize(true);
    scheduleContrastMeasure();
  });
  if (inlineHost.value) resizeObserver.observe(inlineHost.value);
  syncInlineSlides();
});

watch(inlineSlideKeys, syncInlineSlides);

watch([caption, totalImages], () => {
  if (toolbarTarget.value) {
    scheduleContrastMeasure({ afterTick: true });
  }
});

watch(
  () => props.index,
  (index) => {
    if (
      props.mode === "inline" &&
      photoSwipe &&
      Number.isInteger(index) &&
      index !== photoSwipe.currIndex
    ) {
      const targetIndex = Math.min(
        activeSlides.value.length - 1,
        Math.max(0, index),
      );
      photoSwipe.goTo(targetIndex);
    }
  },
);

watch(
  () => localizeText(props.ariaLabel),
  (label) => {
    if (props.mode === "inline") {
      photoSwipe?.element?.setAttribute("aria-label", label);
    }
  },
);

onDeactivated(() => {
  if (props.mode === "fullscreen") stopPreview();
});

onBeforeUnmount(() => {
  unmounted = true;
  pendingInlinePreview = null;
  stopRetryTicker();
  unsubscribeRetry();
  if (activeRetryUrl) {
    imageRetryController.cancelRetry(activeRetryUrl);
    activeRetryUrl = "";
  }
  resizeObserver?.disconnect();
  modalClose.discard({ close: false });
  stopPreview();
});

defineExpose({ open, close });
</script>

<style>
.pswp.preview.image-preview--fullscreen {
  --pswp-bg: var(--color-black);
  --pswp-placeholder-bg: transparent;
  --pswp-root-z-index: var(--z-index-modal);
  --pswp-error-text-color: var(--color-white);
}

.pswp.preview.image-preview--fullscreen .pswp__bg {
  backdrop-filter: blur(8px);
}

.pswp.preview.image-preview--inline {
  --pswp-bg: transparent;
  --pswp-placeholder-bg: transparent;
  --pswp-root-z-index: 1;
  --pswp-error-text-color: var(--color-base-content);
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.image-preview-overlay-host {
  pointer-events: none;
  position: absolute;
  top: 0;
  left: 0;
  z-index: 1;
}

.image-preview-overlay {
  pointer-events: none;
}

.preview-ui {
  position: absolute;
  inset: 0;
  z-index: 20;
}

.pswp.preview .preview-ui.pswp__hide-on-close {
  pointer-events: none;
}

.preview-layout {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.preview-layout [data-preview-control] {
  pointer-events: auto;
}

.pswp.preview:not(.pswp--ui-visible) .preview-layout [data-preview-control] {
  pointer-events: none;
}

.preview-loading {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
}

.preview-error {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 1.5rem;
  pointer-events: none;
}

.preview-error > * {
  pointer-events: auto;
}

.preview-header {
  position: absolute;
  top: max(0.75rem, env(safe-area-inset-top));
  left: 0.75rem;
  right: 0.75rem;
  display: grid;
  grid-template-columns: minmax(3rem, 1fr) minmax(0, 42rem) minmax(3rem, 1fr);
  align-items: start;
  gap: 0.75rem;
}

.preview-info {
  grid-column: 1;
  justify-self: start;
  width: max-content;
  margin: 0;
}

.preview-caption {
  grid-column: 2;
  justify-self: center;
  width: fit-content;
  max-width: 100%;
  margin: 0;
}

.pswp.preview .preview-text {
  transition:
    color 180ms ease,
    background-color 180ms ease,
    box-shadow 180ms ease,
    backdrop-filter 180ms ease;
}

.pswp.preview .preview-text[data-preview-tone="light"] {
  color: var(--color-white);
  background-color: transparent;
  box-shadow: none;
  text-shadow: 0 1px 2px rgb(0 0 0 / 0.8);
}

.pswp.preview .preview-text[data-preview-tone="dark"] {
  color: var(--color-black);
  background-color: transparent;
  box-shadow: none;
  text-shadow: 0 1px 2px rgb(255 255 255 / 0.85);
}

.pswp.preview .preview-text[data-preview-tone="scrim"] {
  color: var(--color-white);
  background-color: rgb(0 0 0 / 0.54);
  backdrop-filter: blur(8px);
  box-shadow:
    0 0 0 1px rgb(255 255 255 / 0.14),
    0 4px 14px rgb(0 0 0 / 0.24);
  text-shadow: 0 1px 2px rgb(0 0 0 / 0.65);
}

.pswp.preview .preview-btn {
  --btn-inset: 0 0 0 0 transparent;
  --btn-shadow: 0 0 0 0 transparent;
  transition:
    color 180ms ease,
    background-color 180ms ease,
    border-color 180ms ease,
    box-shadow 180ms ease,
    backdrop-filter 180ms ease,
    transform 150ms ease;
}

.pswp.preview .preview-btn i[class*="ri-"] {
  transition: filter 180ms ease;
}

.pswp.preview .preview-btn[data-preview-tone="light"] {
  --btn-fg: var(--color-white);
  --btn-rest-fg: var(--color-white);
  --btn-bg: transparent;
  --btn-border: transparent;
  color: var(--color-white);
  text-shadow: 0 1px 2px rgb(0 0 0 / 0.8);
}

.pswp.preview .preview-btn[data-preview-tone="light"] i[class*="ri-"] {
  filter: drop-shadow(0 1px 2px rgb(0 0 0 / 0.72));
}

@media (hover: hover) {
  .pswp.preview .preview-btn[data-preview-tone="light"]:not(:disabled):hover {
    --btn-bg: rgb(255 255 255 / 0.18);
    --btn-border: transparent;
    --btn-inset: 0 0 0 0 transparent;
    --btn-shadow: 0 0 0 0 transparent;
    color: var(--color-white);
  }
}

.pswp.preview .preview-btn[data-preview-tone="light"]:not(:disabled):active {
  --btn-bg: rgb(255 255 255 / 0.26);
  --btn-border: transparent;
  color: var(--color-white);
}

.pswp.preview .preview-btn[data-preview-tone="light"]:focus-visible {
  --btn-bg: rgb(255 255 255 / 0.18);
  --btn-border: transparent;
  --btn-inset: 0 0 0 0 transparent;
  --btn-shadow: 0 0 0 0 transparent;
  color: var(--color-white);
  outline-color: var(--color-white);
}

.pswp.preview .preview-btn[data-preview-tone="light"]:disabled {
  color: rgb(255 255 255 / 0.38);
  --btn-bg: transparent;
  --btn-border: transparent;
}

.pswp.preview
  .preview-btn.preview-zoom-value[data-preview-tone="light"]:disabled {
  color: var(--color-white);
}

.pswp.preview .preview-btn[data-preview-tone="dark"] {
  --btn-fg: var(--color-black);
  --btn-rest-fg: var(--color-black);
  --btn-bg: transparent;
  --btn-border: transparent;
  color: var(--color-black);
  text-shadow: 0 1px 2px rgb(255 255 255 / 0.85);
}

.pswp.preview .preview-btn[data-preview-tone="dark"] i[class*="ri-"] {
  filter: drop-shadow(0 1px 2px rgb(255 255 255 / 0.72));
}

@media (hover: hover) {
  .pswp.preview .preview-btn[data-preview-tone="dark"]:not(:disabled):hover {
    --btn-bg: rgb(0 0 0 / 0.12);
    --btn-border: transparent;
    --btn-inset: 0 0 0 0 transparent;
    --btn-shadow: 0 0 0 0 transparent;
    color: var(--color-black);
  }
}

.pswp.preview .preview-btn[data-preview-tone="dark"]:not(:disabled):active {
  --btn-bg: rgb(0 0 0 / 0.2);
  --btn-border: transparent;
  color: var(--color-black);
}

.pswp.preview .preview-btn[data-preview-tone="dark"]:focus-visible {
  --btn-bg: rgb(0 0 0 / 0.12);
  --btn-border: transparent;
  --btn-inset: 0 0 0 0 transparent;
  --btn-shadow: 0 0 0 0 transparent;
  color: var(--color-black);
  outline-color: var(--color-black);
}

.pswp.preview .preview-btn[data-preview-tone="dark"]:disabled {
  color: rgb(0 0 0 / 0.34);
  --btn-bg: transparent;
  --btn-border: transparent;
}

.pswp.preview
  .preview-btn.preview-zoom-value[data-preview-tone="dark"]:disabled {
  color: var(--color-black);
}

.pswp.preview .preview-btn[data-preview-tone="scrim"] {
  --btn-fg: var(--color-white);
  --btn-rest-fg: var(--color-white);
  --btn-bg: rgb(0 0 0 / 0.54);
  --btn-border: rgb(255 255 255 / 0.16);
  --btn-inset: 0 0 0 0 transparent;
  --btn-shadow: 0 4px 14px rgb(0 0 0 / 0.28);
  color: var(--color-white);
  backdrop-filter: blur(8px);
  text-shadow: 0 1px 2px rgb(0 0 0 / 0.65);
}

.pswp.preview .preview-btn[data-preview-tone="scrim"] i[class*="ri-"] {
  filter: drop-shadow(0 1px 2px rgb(0 0 0 / 0.55));
}

@media (hover: hover) {
  .pswp.preview .preview-btn[data-preview-tone="scrim"]:not(:disabled):hover {
    --btn-bg: rgb(0 0 0 / 0.72);
    --btn-border: rgb(255 255 255 / 0.24);
    --btn-inset: 0 0 0 0 transparent;
    --btn-shadow: 0 4px 16px rgb(0 0 0 / 0.34);
    color: var(--color-white);
  }
}

.pswp.preview .preview-btn[data-preview-tone="scrim"]:not(:disabled):active {
  --btn-bg: rgb(0 0 0 / 0.8);
  --btn-border: rgb(255 255 255 / 0.28);
  color: var(--color-white);
}

.pswp.preview .preview-btn[data-preview-tone="scrim"]:focus-visible {
  --btn-bg: rgb(0 0 0 / 0.72);
  --btn-border: rgb(255 255 255 / 0.32);
  --btn-inset: 0 0 0 0 transparent;
  --btn-shadow: 0 4px 16px rgb(0 0 0 / 0.34);
  color: var(--color-white);
  outline-color: var(--color-white);
}

.pswp.preview .preview-btn[data-preview-tone="scrim"]:disabled {
  color: rgb(255 255 255 / 0.38);
  --btn-bg: rgb(0 0 0 / 0.36);
  --btn-border: rgb(255 255 255 / 0.1);
}

.preview-close {
  grid-column: 3;
  justify-self: end;
}

.preview-prev,
.preview-next {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
}

.preview-prev {
  left: 0.75rem;
}

.preview-next {
  right: 0.75rem;
}

.pswp.preview .preview-prev:disabled,
.pswp.preview .preview-next:disabled,
.pswp.preview.pswp--one-slide .preview-prev,
.pswp.preview.pswp--one-slide .preview-next,
.pswp.preview.pswp--one-slide .preview-info {
  display: none;
}

.pswp.preview.pswp--touch .preview-prev,
.pswp.preview.pswp--touch .preview-next {
  visibility: hidden;
}

.pswp.preview.pswp--has_mouse .preview-prev,
.pswp.preview.pswp--has_mouse .preview-next {
  visibility: visible;
}

.pswp.preview.image-preview--inline .preview-prev,
.pswp.preview.image-preview--inline .preview-next {
  visibility: visible;
}

.pswp.preview .pswp__error-msg {
  display: none;
}

.preview-footer {
  position: absolute;
  bottom: max(0.75rem, env(safe-area-inset-bottom));
  left: 50%;
  display: flex;
  width: max-content;
  max-width: calc(100% - 1.5rem);
  transform: translateX(-50%);
  align-items: center;
  gap: 0.625rem;
  transition:
    background-color 180ms ease,
    box-shadow 180ms ease,
    backdrop-filter 180ms ease;
}

.pswp.preview .preview-footer[data-preview-tone="scrim"] {
  background-color: rgb(0 0 0 / 0.54);
  backdrop-filter: blur(8px);
  box-shadow:
    0 0 0 1px rgb(255 255 255 / 0.14),
    0 4px 14px rgb(0 0 0 / 0.28);
}

@media (prefers-reduced-motion: reduce) {
  .preview *,
  .preview *::before,
  .preview *::after {
    scroll-behavior: auto !important;
    transition-duration: 0.01ms !important;
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
  }
}
</style>
