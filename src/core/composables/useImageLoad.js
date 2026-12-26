import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  toValue,
  watch,
} from "vue";
import {
  getImageAttrs,
  syncImageElementState,
} from "@/core/media/responsive-images";
import {
  buildRetryImageUrl,
  IMAGE_RETRY_STORAGE_KEY,
  imageRetryController,
  rememberImageDimensions,
  stripRetryParam,
} from "@/core/media/image-retry";

const DEFAULT_SIZES = "(max-width: 768px) calc(100vw - 2rem), 960px";

const retryTick = ref(0);
const activeTickers = new Set();
let tickerId = null;
let networkSubscriberCount = 0;

const handleWindowNetworkChange = () => {
  imageRetryController.notifyNetworkChange();
  retryTick.value += 1;
};

const handleWindowStorageChange = (event) => {
  if (event.key !== null && event.key !== IMAGE_RETRY_STORAGE_KEY) return;
  imageRetryController.syncFromStorage();
  retryTick.value += 1;
};

const syncSharedTicker = () => {
  if (import.meta.env.SSR || typeof window === "undefined") return;
  if (activeTickers.size > 0 && tickerId === null) {
    tickerId = window.setInterval(() => {
      retryTick.value += 1;
    }, 500);
  } else if (activeTickers.size === 0 && tickerId !== null) {
    window.clearInterval(tickerId);
    tickerId = null;
  }
};

const setTickerActive = (token, active) => {
  if (active) activeTickers.add(token);
  else activeTickers.delete(token);
  syncSharedTicker();
};

const retainNetworkListeners = () => {
  if (import.meta.env.SSR || typeof window === "undefined") return;
  if (networkSubscriberCount === 0) {
    window.addEventListener("online", handleWindowNetworkChange);
    window.addEventListener("offline", handleWindowNetworkChange);
    window.addEventListener("storage", handleWindowStorageChange);
  }
  networkSubscriberCount += 1;
};

const releaseNetworkListeners = () => {
  if (import.meta.env.SSR || typeof window === "undefined") return;
  networkSubscriberCount = Math.max(0, networkSubscriberCount - 1);
  if (networkSubscriberCount === 0) {
    window.removeEventListener("online", handleWindowNetworkChange);
    window.removeEventListener("offline", handleWindowNetworkChange);
    window.removeEventListener("storage", handleWindowStorageChange);
  }
};

export function useImageLoad(srcSource, options = {}) {
  const {
    sizes: sizesSource = DEFAULT_SIZES,
    responsive = true,
    retryable: retryableSource = true,
    retryKey: retryKeySource = null,
    preserveHydration = true,
    controller = imageRetryController,
    onLoad,
    onError,
    onRetry,
  } = options;

  const hasCustomRetry = typeof onRetry === "function";
  const rawSrc = computed(() => String(toValue(srcSource) || "").trim());
  const canonicalSrc = computed(() => stripRetryParam(rawSrc.value));
  const retryTarget = computed(() => {
    const customKey = retryKeySource ? String(toValue(retryKeySource) || "").trim() : "";
    return customKey ? stripRetryParam(customKey) : canonicalSrc.value;
  });
  const resolvedSizes = computed(
    () => String(toValue(sizesSource) || DEFAULT_SIZES),
  );
  const retryable = computed(() => Boolean(toValue(retryableSource)));

  const status = ref("idle");
  const revealed = ref(preserveHydration);
  const isRetrying = ref(false);
  const retrySeq = ref(0);
  const activeRetryAttempt = ref(0);
  const controllerVersion = ref(0);

  const imageRef = shallowRef(null);
  const tickerToken = Symbol("image-retry-ticker");
  let loadToken = 0;
  let revealFrameOuter = 0;
  let revealFrameInner = 0;
  let initialBindPending = true;
  let activeManualUrl = "";

  const cancelReveal = () => {
    if (typeof cancelAnimationFrame !== "function") return;
    if (revealFrameOuter) {
      cancelAnimationFrame(revealFrameOuter);
      revealFrameOuter = 0;
    }
    if (revealFrameInner) {
      cancelAnimationFrame(revealFrameInner);
      revealFrameInner = 0;
    }
  };

  const queueReveal = (token, immediate = false) => {
    cancelReveal();
    if (immediate || typeof requestAnimationFrame !== "function") {
      if (token === loadToken && status.value === "loaded") {
        revealed.value = true;
      }
      return;
    }
    // Wait two frames so opacity-0 paints before transitioning, without forcing layout.
    revealFrameOuter = requestAnimationFrame(() => {
      revealFrameOuter = 0;
      revealFrameInner = requestAnimationFrame(() => {
        revealFrameInner = 0;
        if (token === loadToken && status.value === "loaded") {
          revealed.value = true;
        }
      });
    });
  };

  const unsubscribeController = import.meta.env.SSR
    ? () => {}
    : controller.subscribe(() => {
        controllerVersion.value += 1;
      });
  if (!import.meta.env.SSR) retainNetworkListeners();

  const retryState = computed(() => {
    controllerVersion.value;
    retryTick.value;
    if (!retryable.value || !retryTarget.value) {
      return {
        allowed: false,
        reason: "unsupported",
        remainingMs: 0,
        attempts: 0,
        maxRetries: 3,
        inFlight: false,
        nextAttempt: 0,
      };
    }
    return controller.getStatus(retryTarget.value, { hasCustomRetry });
  });

  watch(
    () =>
      status.value === "error" &&
      retryable.value &&
      retryState.value.remainingMs > 0,
    (needsTick) => {
      setTickerActive(tickerToken, needsTick);
    },
    { immediate: true },
  );

  const handleLoad = (event, { immediate = false } = {}) => {
    const target = event?.currentTarget;
    if (target && imageRef.value && target !== imageRef.value) return;
    if (
      target &&
      target.naturalWidth === 0 &&
      target.currentSrc &&
      !/\.svg(?:[?#]|$)/iu.test(target.currentSrc)
    ) {
      handleError(event);
      return;
    }

    if (
      target &&
      target.naturalWidth > 0 &&
      target.naturalHeight > 0 &&
      !target.getAttribute?.("data-original-width")
    ) {
      rememberImageDimensions(
        canonicalSrc.value,
        target.naturalWidth,
        target.naturalHeight,
      );
    }

    const token = loadToken;
    const settledUrl = activeManualUrl || retryTarget.value;
    activeManualUrl = "";
    isRetrying.value = false;
    if (settledUrl) controller.recordSuccess(settledUrl);

    status.value = "loaded";
    queueReveal(token, immediate);
    onLoad?.(event);
  };

  const handleError = (event) => {
    const target = event?.currentTarget;
    if (target && imageRef.value && target !== imageRef.value) return;

    cancelReveal();
    revealed.value = false;
    const wasManualRetry = isRetrying.value || Boolean(activeManualUrl);
    const failedUrl = activeManualUrl || retryTarget.value;
    activeManualUrl = "";
    isRetrying.value = false;

    if (failedUrl && wasManualRetry) {
      controller.recordFailure(failedUrl, { wasManualRetry: true });
    }

    status.value = "error";
    onError?.(event);
  };

  const syncElement = (el, { allowImmediateHydration = false } = {}) => {
    if (!el || !rawSrc.value) return;
    const immediate = allowImmediateHydration && preserveHydration;
    let settled = false;

    syncImageElementState(el, {
      onLoad: (event) => {
        settled = true;
        handleLoad(event, { immediate });
      },
      onError: (event) => {
        settled = true;
        handleError(event);
      },
    });

    if (!settled) {
      if (
        retryable.value &&
        retryTarget.value &&
        controller.getStatus(retryTarget.value, { hasCustomRetry }).reason ===
          "exhausted"
      ) {
        status.value = "error";
        revealed.value = false;
        return;
      }
      status.value = "loading";
      if (!immediate) revealed.value = false;
      else if (el.getAttribute("loading") === "lazy") revealed.value = false;
    }
  };

  onMounted(() => {
    if (
      status.value !== "loaded" &&
      retryable.value &&
      retryTarget.value &&
      controller.getStatus(retryTarget.value, { hasCustomRetry }).reason ===
        "exhausted"
    ) {
      status.value = "error";
      revealed.value = false;
    }
  });

  const bindImageRef = (el) => {
    const element = el && el.tagName === "IMG" ? el : null;
    if (element === imageRef.value) return;
    imageRef.value = element;
    if (!element) return;

    const firstBind = initialBindPending;
    initialBindPending = false;
    syncElement(element, { allowImmediateHydration: firstBind });
  };

  const imageAttrs = computed(() => {
    const src = rawSrc.value;
    if (!src) return {};
    if (!responsive) {
      const resolvedSrc =
        activeRetryAttempt.value > 0
          ? buildRetryImageUrl(src, activeRetryAttempt.value)
          : src;
      return {
        src: resolvedSrc,
        onLoad: handleLoad,
        onError: handleError,
      };
    }
    const attrs = getImageAttrs(src, resolvedSizes.value, {
      onError: handleError,
      retryAttempt: activeRetryAttempt.value,
    });
    return {
      ...attrs,
      onLoad: handleLoad,
    };
  });

  const renderKey = computed(
    () => `${rawSrc.value}#${retrySeq.value}`,
  );

  watch(
    rawSrc,
    (nextSrc, prevSrc) => {
      if (nextSrc === prevSrc) return;
      loadToken += 1;
      cancelReveal();
      initialBindPending = false;

      if (activeManualUrl && retryTarget.value !== activeManualUrl) {
        controller.cancelRetry(activeManualUrl);
        activeManualUrl = "";
      }

      isRetrying.value = false;
      activeRetryAttempt.value = 0;
      retrySeq.value = 0;

      if (!nextSrc) {
        status.value = "idle";
        revealed.value = true;
        return;
      }

      if (
        retryable.value &&
        retryTarget.value &&
        controller.getStatus(retryTarget.value, { hasCustomRetry }).reason ===
          "exhausted"
      ) {
        status.value = "error";
        revealed.value = false;
        return;
      }

      status.value = "loading";
      revealed.value = false;
      void nextTick(() => {
        if (imageRef.value) syncElement(imageRef.value);
      });
    },
  );

  const retry = async () => {
    const url = retryTarget.value;
    if (!url || !retryable.value || status.value !== "error") return false;

    const started = controller.beginRetry(url, { hasCustomRetry });
    if (!started.started) return false;

    loadToken += 1;
    const token = loadToken;
    cancelReveal();
    activeManualUrl = url;
    isRetrying.value = true;
    revealed.value = false;
    status.value = "loading";

    if (hasCustomRetry) {
      try {
        await onRetry({ url, attempt: started.attempt });
      } catch {
        if (token !== loadToken) return false;
        activeManualUrl = "";
        isRetrying.value = false;
        controller.recordFailure(url, { wasManualRetry: true });
        status.value = "error";
        return false;
      }
      if (token !== loadToken) return false;
    }

    activeRetryAttempt.value = started.attempt;
    retrySeq.value += 1;
    void nextTick(() => {
      if (token === loadToken && imageRef.value) {
        syncElement(imageRef.value);
      }
    });
    return true;
  };

  onBeforeUnmount(() => {
    loadToken += 1;
    cancelReveal();
    setTickerActive(tickerToken, false);
    unsubscribeController();
    releaseNetworkListeners();
    if (activeManualUrl) {
      controller.cancelRetry(activeManualUrl);
      activeManualUrl = "";
    }
  });

  const isLoading = computed(() => status.value === "loading");
  const isLoaded = computed(() => status.value === "loaded");
  const isError = computed(() => status.value === "error");
  const retryCountdown = computed(() =>
    retryState.value.remainingMs > 0
      ? Math.ceil(retryState.value.remainingMs / 1000)
      : 0,
  );
  const canRetry = computed(
    () => isError.value && retryable.value && retryState.value.allowed,
  );
  const retryDisabled = computed(() => !canRetry.value);
  const retryReason = computed(() => retryState.value.reason);
  const retryAttempts = computed(() => retryState.value.attempts);
  const maxRetryAttempts = computed(() => retryState.value.maxRetries);

  return {
    status,
    isLoading,
    isLoaded,
    isError,
    isRetrying,
    revealed,
    imageAttrs,
    bindImageRef,
    renderKey,
    canRetry,
    retryDisabled,
    retryReason,
    retryCountdown,
    retryAttempts,
    maxRetryAttempts,
    retry,
  };
}
