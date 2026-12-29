<template>
  <figure ref="slideshow">
    <div
      class="relative mx-3 @min-[30rem]/entrance:flex @min-[30rem]/entrance:min-h-0 @min-[30rem]/entrance:flex-col"
    >
      <div
        class="photo-frame @min-[30rem]/entrance:border-8 @min-[30rem]/entrance:flex @min-[30rem]/entrance:min-h-0 @min-[30rem]/entrance:flex-col"
      >
        <div
          class="relative isolate aspect-4/5 overflow-hidden bg-primary/10 @min-[30rem]/entrance:min-h-0"
          :aria-busy="!loaded.has(currentKey) && !allFailed"
        >
          <client-only>
            <div
              v-if="!loaded.has(currentKey) && !allFailed"
              class="skeleton absolute inset-0 rounded-none"
              aria-hidden="true"
            ></div>
          </client-only>
          <div
            v-for="(slide, index) in slides"
            :key="slideKey(slide)"
            :aria-hidden="index !== activeIndex"
            class="absolute inset-0 overflow-hidden transition-opacity duration-700 ease-in-out motion-reduce:transition-none"
            :class="index === activeIndex ? 'opacity-100' : 'opacity-0'"
          >
            <img
              v-if="
                requested.has(slideKey(slide)) && !failed.has(slideKey(slide))
              "
              :key="slideRenderKey(slide)"
              v-bind="slideImageAttrs(slide)"
              :alt="slideAlt(slide)"
              :data-slide-key="slideKey(slide)"
              :fetchpriority="index === 0 ? 'high' : 'low'"
              :style="slideImageStyle(slide)"
              loading="eager"
              decoding="async"
              class="absolute inset-0 size-full object-cover transition-opacity duration-500 motion-reduce:transition-none"
              :class="
                loaded.has(slideKey(slide)) ||
                (index === 0 && preserveInitialSlide)
                  ? 'opacity-100'
                  : 'opacity-0'
              "
              @load="handleSlideLoad"
            />
          </div>
          <div
            v-if="allFailed"
            class="@container absolute inset-0 z-10 bg-base-200/85 select-none"
            role="group"
            :aria-label="allFailedMessage"
          >
            <div
              class="flex size-full flex-col items-center justify-center gap-2 px-4 pb-24 text-center @min-[30rem]/entrance:pb-28"
            >
              <i
                :class="
                  currentRetryState.reason === 'offline'
                    ? 'ri-wifi-off-line'
                    : 'ri-file-damage-line'
                "
                class="text-2xl text-base-content/40 @min-[15rem]:text-3xl"
                aria-hidden="true"
              ></i>
              <p class="text-xs text-balance text-base-content/65">
                {{ allFailedMessage }}
              </p>
              <button
                v-if="currentRetryState.reason !== 'unsupported'"
                type="button"
                class="btn btn-sm btn-ghost border-base-300 bg-base-100/80"
                :disabled="!currentRetryState.allowed"
                @click="retryCurrentSlide"
              >
                <i class="ri-refresh-line text-sm" aria-hidden="true"></i>
                <span class="tabular-nums">{{ retryButtonLabel }}</span>
              </button>
            </div>
          </div>
          <div
            aria-hidden="true"
            class="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-linear-to-t from-black/55 to-transparent"
          ></div>
          <time
            :datetime="localClock.datetime"
            lang="en"
            class="pointer-events-none absolute bottom-3 left-3 z-10 flex flex-col gap-1 text-white drop-shadow-sm @min-[30rem]/entrance:bottom-6 @min-[30rem]/entrance:left-6"
          >
            <span
              class="text-xs font-kai font-medium tracking-widest text-white/80 @min-[30rem]/entrance:text-base"
            >
              {{ translate("home.hero.time.now") }}
            </span>
            <span
              role="timer"
              aria-live="polite"
              aria-atomic="true"
              :aria-label="localClock.time"
              class="inline-flex items-baseline gap-0.5 font-mono text-lg leading-none font-black tabular-nums @min-[30rem]/entrance:text-3xl @min-[60rem]/entrance:text-4xl"
            >
              <template v-if="localNow">
                <template v-for="(unit, index) in clockUnits" :key="unit">
                  <span
                    v-if="index > 0"
                    aria-hidden="true"
                    class="text-white/65"
                    >:</span
                  >
                  <span
                    class="countdown [--digits:2] motion-reduce:[&>span]:transition-none motion-reduce:[&>span::before]:transition-none motion-reduce:[&>span::after]:transition-none"
                    aria-hidden="true"
                  >
                    <span :style="{ '--value': localClock[unit] }">{{
                      localClock[unit]
                    }}</span>
                  </span>
                </template>
                <span
                  aria-hidden="true"
                  class="ml-1 text-[0.35em] font-normal text-white/80"
                  >{{ localClock.period }}</span
                >
              </template>
              <span v-else aria-hidden="true">--:--:--</span>
            </span>
            <span
              class="font-serif text-[0.625rem] leading-relaxed tracking-wide text-white/80 italic @min-[30rem]/entrance:text-xs"
              >{{ localClock.date }}</span
            >
          </time>
        </div>
      </div>
      <picture
        v-if="!characterFailed"
        class="absolute right-0 bottom-2 z-20 size-16 @min-[30rem]/entrance:size-20 @min-[60rem]/entrance:size-28"
      >
        <source
          media="(prefers-reduced-motion: reduce)"
          srcset="/assets/images/avatar/komorisam.webp"
        />
        <img
          src="/assets/images/animates/happyHeart.gif"
          :alt="translate('home.hero.characterAlt')"
          width="128"
          height="128"
          class="size-full object-contain"
          @error="characterFailed = true"
        />
      </picture>
    </div>
    <figcaption
      class="mt-2 grid min-w-0 shrink-0 px-2 text-center sm:px-8 sm:text-right"
    >
      <div
        v-for="(slide, index) in slides"
        :key="slideKey(slide)"
        :aria-hidden="index !== activeIndex"
        :inert="index !== activeIndex"
        class="flex min-w-0 flex-col gap-1 self-start [grid-area:1/1] transition-opacity duration-700 ease-in-out motion-reduce:transition-none"
        :class="index === activeIndex ? 'opacity-100' : 'opacity-0'"
      >
        <p
          v-if="slideDescription(slide)"
          class="font-serif text-xs leading-relaxed text-balance text-base-content/75 sm:text-sm"
        >
          {{ slideDescription(slide) }}
        </p>
        <p
          v-if="slideLocation(slide) || slideYearOf(slide.shotDate)"
          class="flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 text-[0.625rem] leading-relaxed sm:justify-end sm:text-xs"
        >
          <span
            v-if="slideLocation(slide)"
            class="inline-flex items-center gap-1 font-medium text-base-content/55"
          >
            <i class="ri-map-pin-2-fill text-primary/70" aria-hidden="true"></i>
            {{ slideLocation(slide) }}
          </span>
          <time
            v-if="slideYearOf(slide.shotDate)"
            :datetime="slide.shotDate"
            class="inline-flex items-center gap-1 font-mono text-base-content/40"
          >
            <i class="ri-calendar-fill" aria-hidden="true"></i>
            {{ slideYearOf(slide.shotDate) }}
          </time>
        </p>
      </div>
    </figcaption>
  </figure>
</template>

<script setup>
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from "vue";
import {
  BUILTIN_SLIDE_CAPTIONS,
  HOME_SLIDES,
} from "@/core/constants/home-slides";
import { useLiveClock } from "@/features/home/composables/useLiveClock";
import { useLocale } from "@/i18n";
import { useSiteConfigStore } from "@/core/stores/site-config";
import {
  getImageAttrs,
  syncImageElementState,
} from "@/core/media/responsive-images";
import {
  IMAGE_RETRY_STORAGE_KEY,
  imageRetryController,
  stripRetryParam,
} from "@/core/media/image-retry";
import {
  resolveSlideLocalizedText,
  slideImageStyle,
  slideYearOf,
} from "../../../../shared/media.js";

const { t: translate, date: formatLocalizedDate, locale, i18n } = useLocale();
const siteConfig = useSiteConfigStore();
const slideshow = ref(null);
const current = ref(0);
const clockUnits = ["hours", "minutes", "seconds"];
const {
  localNow,
  localClock,
  start: startClock,
  setInView: setClockInView,
} = useLiveClock(formatLocalizedDate);
const loaded = reactive(new Set());
const failed = reactive(new Set());
const slideRetryAttempts = reactive(new Map());
const slideRetrySeq = reactive(new Map());
const activeManualRetries = new Map();
const preserveInitialSlide = ref(true);
const characterFailed = ref(false);
const retryVersion = ref(0);
const retryClock = ref(0);
let retryTickerId = null;
let unsubscribeRetry = () => {};

const slides = computed(() => {
  const enabled = siteConfig.config.homeSlides.items.filter(
    (item) => item.enabled !== false,
  );
  return enabled.length ? enabled : [HOME_SLIDES[0]];
});
const intervalMs = computed(
  () => siteConfig.config.homeSlides.intervalMs || 6000,
);
const playbackOrder = computed(
  () => siteConfig.config.homeSlides.order || "shuffle",
);
const activeIndex = computed(() =>
  current.value < slides.value.length ? current.value : 0,
);

const slideKey = (slide) => `${slide.id}:${slide.src}`;
const currentSlide = computed(() => slides.value[activeIndex.value]);
const currentKey = computed(() => slideKey(currentSlide.value));
const requested = reactive(new Set([slideKey(slides.value[0])]));
const slidesSignature = computed(() => slides.value.map(slideKey).join("|"));
const allFailed = computed(
  () =>
    slides.value.length > 0 &&
    slides.value.every((slide) => failed.has(slideKey(slide))),
);

const currentRetryState = computed(() => {
  retryVersion.value;
  retryClock.value;
  const src = stripRetryParam(currentSlide.value?.src || "");
  if (!src) return { allowed: false, reason: "unsupported", remainingMs: 0 };
  return imageRetryController.getStatus(src);
});

const currentRetryCountdown = computed(() =>
  currentRetryState.value.remainingMs > 0
    ? Math.ceil(currentRetryState.value.remainingMs / 1000)
    : 0,
);

const allFailedMessage = computed(() => {
  if (currentRetryState.value.reason === "offline") {
    return translate("common.imageLoad.offline");
  }
  if (currentRetryState.value.reason === "exhausted") {
    return translate("common.imageLoad.limitReached");
  }
  return translate("common.imageLoad.failed");
});

const retryButtonLabel = computed(() =>
  currentRetryCountdown.value > 0
    ? translate("common.imageLoad.reloadCountdown", {
        p0: currentRetryCountdown.value,
      })
    : translate("common.imageLoad.reload"),
);

watch(
  () => allFailed.value && currentRetryState.value.remainingMs > 0,
  (active) => {
    if (import.meta.env.SSR) return;
    if (active && retryTickerId === null) {
      retryTickerId = window.setInterval(() => {
        retryClock.value += 1;
      }, 500);
    } else if (!active && retryTickerId !== null) {
      window.clearInterval(retryTickerId);
      retryTickerId = null;
    }
  },
  { immediate: true },
);

function slideRenderKey(slide) {
  const key = slideKey(slide);
  return `${key}#${slideRetrySeq.get(key) || 0}`;
}

function slideImageAttrs(slide) {
  const key = slideKey(slide);
  return getImageAttrs(
    slide.src,
    "(min-width: 1024px) 400px, (min-width: 768px) 50vw, 60vw",
    {
      onError: handleSlideError,
      retryAttempt: slideRetryAttempts.get(key) || 0,
    },
  );
}

function retryCurrentSlide() {
  const slide = currentSlide.value;
  if (!slide) return;
  const key = slideKey(slide);
  const src = stripRetryParam(slide.src);
  const started = imageRetryController.beginRetry(src);
  if (!started.started) return;

  activeManualRetries.set(key, src);
  failed.delete(key);
  loaded.delete(key);
  slideRetryAttempts.set(key, started.attempt);
  slideRetrySeq.set(key, (slideRetrySeq.get(key) || 0) + 1);
  requested.add(key);
}

function builtinCaption(slide, field) {
  const key = BUILTIN_SLIDE_CAPTIONS[slide.id];
  if (!key) return "";
  const fullKey = `${key}.${field}`;
  return i18n.global.te(fullKey) ? translate(fullKey) : "";
}

function slideLocation(slide) {
  return resolveSlideLocalizedText(
    slide.location,
    locale.value,
    builtinCaption(slide, "location"),
  );
}

function slideDescription(slide) {
  return resolveSlideLocalizedText(
    slide.description,
    locale.value,
    builtinCaption(slide, "description"),
  );
}

function slideAlt(slide) {
  return [
    slideLocation(slide),
    slideDescription(slide),
    slideYearOf(slide.shotDate) ?? "",
  ]
    .filter(Boolean)
    .join(" · ");
}

let preloadNext = () => {};
let refreshPlayback = () => {};

async function handleSlideLoad(event) {
  const image = event.currentTarget;
  const key = image.dataset.slideKey;
  if (!key) return;
  try {
    await image.decode();
  } catch {
    if (!image.naturalWidth) {
      handleSlideError({ currentTarget: image });
      return;
    }
  }
  if (!image.isConnected) return;
  const manualUrl = activeManualRetries.get(key);
  if (manualUrl) {
    activeManualRetries.delete(key);
    imageRetryController.recordSuccess(manualUrl);
  }
  loaded.add(key);
  failed.delete(key);
  preloadNext();
  refreshPlayback();
}

function handleSlideError(event) {
  const image = event.currentTarget;
  const key = image?.dataset?.slideKey;
  if (!key) return;
  preserveInitialSlide.value = false;
  const manualUrl = activeManualRetries.get(key);
  if (manualUrl) {
    activeManualRetries.delete(key);
    imageRetryController.recordFailure(manualUrl, { wasManualRetry: true });
  }
  loaded.delete(key);
  failed.add(key);
  preloadNext();
  refreshPlayback();
}

let dispose = () => {};

onMounted(() => {
  unsubscribeRetry = imageRetryController.subscribe(() => {
    retryVersion.value += 1;
  });
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const stopClock = startClock();
  let active = true;
  let inView = false;
  let timer;
  let preloadIdle;
  let preloadTimer;
  let displayFrame;
  let shownKey;
  let waitingKey;
  let timeLeft = intervalMs.value;
  let startedAt;
  let previousKey = currentKey.value;

  function shuffle(indices) {
    for (let index = indices.length - 1; index > 0; index--) {
      const other = Math.floor(Math.random() * (index + 1));
      [indices[index], indices[other]] = [indices[other], indices[index]];
    }
    return indices;
  }

  function buildQueue(excludeCurrent = true) {
    const list = slides.value;
    if (list.length <= 1) return [];
    const cur = activeIndex.value;
    if (playbackOrder.value === "sequential") {
      const ordered = [];
      for (let step = 1; step <= list.length; step++) {
        const index = (cur + step) % list.length;
        if (excludeCurrent && index === cur) continue;
        if (!failed.has(slideKey(list[index]))) ordered.push(index);
      }
      return ordered;
    }
    const candidates = list
      .map((slide, index) => ({ index, key: slideKey(slide) }))
      .filter(
        ({ index, key }) =>
          (!excludeCurrent || index !== cur) && !failed.has(key),
      )
      .map(({ index }) => index);
    const shuffled = shuffle(candidates);
    if (shuffled.length > 1 && shuffled[0] === cur)
      shuffled.push(shuffled.shift());
    return shuffled;
  }

  let remaining = buildQueue(true);

  function nextSlide() {
    const list = slides.value;
    const cur = activeIndex.value;
    remaining = remaining.filter(
      (index) => index < list.length && !failed.has(slideKey(list[index])),
    );
    if (!remaining.length) {
      remaining = buildQueue(false);
    }
    const next = remaining[0];
    return next !== undefined && next !== cur ? next : undefined;
  }

  function cancelPreload() {
    if (preloadIdle !== undefined) window.cancelIdleCallback(preloadIdle);
    clearTimeout(preloadTimer);
    preloadIdle = undefined;
    preloadTimer = undefined;
  }

  function schedulePreload() {
    const curKey = currentKey.value;
    if (
      !active ||
      !inView ||
      document.hidden ||
      reducedMotion.matches ||
      document.readyState !== "complete" ||
      (!loaded.has(curKey) && !failed.has(curKey)) ||
      preloadIdle !== undefined ||
      preloadTimer !== undefined
    )
      return;
    const next = nextSlide();
    if (next === undefined) return;
    const nextKey = slideKey(slides.value[next]);
    if (requested.has(nextKey)) return;
    const load = () => {
      preloadIdle = undefined;
      preloadTimer = undefined;
      if (!active || !inView || document.hidden || reducedMotion.matches)
        return;
      requested.add(nextKey);
    };
    if (window.requestIdleCallback) {
      preloadIdle = window.requestIdleCallback(load, { timeout: 1500 });
    } else {
      preloadTimer = setTimeout(load, 250);
    }
  }
  preloadNext = schedulePreload;

  function hydrateCompletedImages() {
    let firstSettled = false;
    slideshow.value
      ?.querySelectorAll("img[data-slide-key]")
      .forEach((image) => {
        syncImageElementState(image, {
          onLoad: (event) => {
            if (image.dataset.slideKey === currentKey.value) firstSettled = true;
            void handleSlideLoad(event);
          },
          onError: (event) => {
            if (image.dataset.slideKey === currentKey.value) firstSettled = true;
            handleSlideError(event);
          },
        });
      });
    if (!firstSettled) preserveInitialSlide.value = false;
  }
  hydrateCompletedImages();

  function pausePlayback() {
    clearTimeout(timer);
    if (startedAt !== undefined) {
      timeLeft = Math.max(0, timeLeft - (performance.now() - startedAt));
      startedAt = undefined;
    }
  }

  function findSlideImage(key) {
    return Array.from(
      slideshow.value?.querySelectorAll("img[data-slide-key]") || [],
    ).find((image) => image.dataset.slideKey === key);
  }

  function waitForDisplay(key) {
    if (waitingKey === key) return;
    waitingKey = key;
    nextTick(() => {
      if (!active || currentKey.value !== key) return;
      displayFrame = requestAnimationFrame(() => {
        displayFrame = undefined;
        const image = findSlideImage(key);
        if (!image) {
          if (waitingKey === key) waitingKey = undefined;
          return;
        }
        const animations = [image.parentElement, image].flatMap((element) =>
          element.getAnimations(),
        );
        Promise.allSettled(
          animations.map((animation) => animation.finished),
        ).then(() => {
          if (!active || currentKey.value !== key) return;
          waitingKey = undefined;
          if (!loaded.has(key)) return;
          shownKey = key;
          syncPlayback();
        });
      });
    });
  }

  function syncPlayback() {
    pausePlayback();
    if (!active || !inView || document.hidden || reducedMotion.matches) {
      cancelPreload();
      return;
    }
    schedulePreload();
    if (slideshow.value.matches(":hover, :focus-within")) return;
    const curKey = currentKey.value;
    if (!failed.has(curKey)) {
      if (!loaded.has(curKey)) return;
      if (shownKey !== curKey) {
        waitForDisplay(curKey);
        return;
      }
    }
    if (slides.value.length <= 1) return;
    if (timeLeft <= 0 || failed.has(curKey)) {
      const next = nextSlide();
      if (next === undefined) {
        schedulePreload();
        return;
      }
      const nextKey = slideKey(slides.value[next]);
      if (!loaded.has(nextKey)) {
        schedulePreload();
        return;
      }
      remaining.shift();
      current.value = next;
      previousKey = nextKey;
      timeLeft = intervalMs.value;
      shownKey = undefined;
      waitingKey = undefined;
      syncPlayback();
      return;
    }
    startedAt = performance.now();
    timer = setTimeout(() => {
      startedAt = undefined;
      timeLeft = 0;
      syncPlayback();
    }, timeLeft);
  }
  refreshPlayback = syncPlayback;

  const stopSlidesWatch = watch(slidesSignature, () => {
    const list = slides.value;
    const firstKey = slideKey(list[0]);
    if (firstKey === previousKey) {
      current.value = 0;
    } else {
      const existing =
        current.value > 0
          ? list.findIndex((slide) => slideKey(slide) === previousKey)
          : -1;
      if (existing >= 0) {
        current.value = existing;
      } else {
        current.value = 0;
        shownKey = undefined;
        waitingKey = undefined;
        timeLeft = intervalMs.value;
      }
    }
    previousKey = currentKey.value;
    requested.add(previousKey);
    cancelPreload();
    remaining = buildQueue(true);
    nextTick(() => {
      hydrateCompletedImages();
      syncPlayback();
    });
  });

  const stopOrderWatch = watch(playbackOrder, () => {
    cancelPreload();
    remaining = buildQueue(true);
    syncPlayback();
  });

  const stopIntervalWatch = watch(intervalMs, (nextMs) => {
    timeLeft = Math.min(timeLeft, nextMs);
    syncPlayback();
  });

  const observer = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    syncPlayback();
    setClockInView(inView);
  });
  observer.observe(slideshow.value);
  const element = slideshow.value;
  const events = ["pointerenter", "pointerleave", "focusin", "focusout"];
  const syncAfterFocus = () => queueMicrotask(syncPlayback);
  events.forEach((event) => element.addEventListener(event, syncAfterFocus));
  document.addEventListener("visibilitychange", syncPlayback);
  reducedMotion.addEventListener("change", syncPlayback);
  window.addEventListener("load", schedulePreload, { once: true });

  const handleNetworkChange = () => {
    imageRetryController.notifyNetworkChange();
    retryClock.value += 1;
  };
  const handleStorageChange = (event) => {
    if (event.key !== null && event.key !== IMAGE_RETRY_STORAGE_KEY) return;
    imageRetryController.syncFromStorage();
    retryClock.value += 1;
  };
  window.addEventListener("online", handleNetworkChange);
  window.addEventListener("offline", handleNetworkChange);
  window.addEventListener("storage", handleStorageChange);

  dispose = () => {
    active = false;
    if (retryTickerId !== null) {
      window.clearInterval(retryTickerId);
      retryTickerId = null;
    }
    unsubscribeRetry();
    activeManualRetries.forEach((url) => imageRetryController.cancelRetry(url));
    activeManualRetries.clear();
    window.removeEventListener("online", handleNetworkChange);
    window.removeEventListener("offline", handleNetworkChange);
    window.removeEventListener("storage", handleStorageChange);
    stopClock();
    stopSlidesWatch();
    stopOrderWatch();
    stopIntervalWatch();
    preloadNext = () => {};
    refreshPlayback = () => {};
    cancelPreload();
    pausePlayback();
    cancelAnimationFrame(displayFrame);
    observer.disconnect();
    events.forEach((event) =>
      element.removeEventListener(event, syncAfterFocus),
    );
    document.removeEventListener("visibilitychange", syncPlayback);
    reducedMotion.removeEventListener("change", syncPlayback);
    window.removeEventListener("load", schedulePreload);
  };
});

onBeforeUnmount(() => dispose());
</script>
