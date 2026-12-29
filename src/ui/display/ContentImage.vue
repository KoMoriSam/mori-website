<template>
  <component
    :is="isInline ? 'span' : 'div'"
    data-content-image
    :data-content-image-layout="layout"
    :data-image-state="status"
    class="relative isolate"
    :class="rootClass"
    :style="rootStyle"
  >
    <div
      v-if="showSkeleton"
      class="content-image-overlay skeleton pointer-events-none absolute z-1 motion-reduce:animate-none"
      :class="skeletonOverlayClass"
      :style="overlayBoxStyle"
      aria-hidden="true"
    ></div>

    <img
      v-if="hasSrc && !isError"
      :key="renderKey"
      :ref="bindImageRef"
      v-bind="mergedImgAttrs"
      :alt="alt"
      :loading="loading"
      decoding="async"
      :class="imageClass"
      :style="imgStyle"
    />

    <span
      v-else-if="showSizerBox"
      data-content-image-sizer
      aria-hidden="true"
      class="pointer-events-none max-w-full"
      :class="isInline ? 'inline-block align-middle' : 'block'"
      :style="sizerBoxStyle"
    ></span>

    <template v-if="showFallback">
      <template v-if="useCompactInlinePill">
        <slot
          name="fallback"
          :alt="alt"
          :retry="retry"
          :can-retry="canRetry"
          :retry-disabled="retryDisabled"
          :retry-reason="retryReason"
          :retry-countdown="retryCountdown"
        >
          <Tooltip
            v-if="showRetryButton"
            :text="inlineTooltipText"
            as="button"
            type="button"
            trigger-class="inline-flex align-middle"
            class="not-prose inline-flex cursor-pointer items-center gap-1 rounded-field border border-dashed border-base-300 bg-base-200/80 px-1.5 py-0.5 text-xs leading-tight text-base-content/65 transition-colors hover:border-base-content/30 hover:text-base-content disabled:cursor-not-allowed disabled:opacity-60"
            :disabled="retryDisabled"
            :aria-label="inlineTooltipText"
            data-reader-interactive
            @click.stop.prevent="retry"
          >
            <i
              :class="errorIconClass"
              class="text-sm leading-none"
              aria-hidden="true"
            ></i>
            <span v-if="retryCountdown > 0" class="font-mono tabular-nums"
              >{{ retryCountdown }}s</span
            >
            <i
              v-else
              class="ri-refresh-line text-xs leading-none opacity-75"
              aria-hidden="true"
            ></i>
          </Tooltip>
          <span
            v-else
            class="not-prose inline-flex items-center gap-1 rounded-field border border-dashed border-base-300 bg-base-200/80 px-1.5 py-0.5 align-middle text-xs leading-tight text-base-content/60"
            role="img"
            :aria-label="fallbackAriaLabel"
          >
            <i
              :class="errorIconClass"
              class="text-sm leading-none"
              aria-hidden="true"
            ></i>
          </span>
        </slot>
      </template>

      <component
        :is="isInline ? 'span' : 'div'"
        v-else
        class="content-image-overlay content-image-fallback-host not-prose absolute z-2 block overflow-hidden select-none"
        :class="fallbackOverlayClass"
        :style="overlayBoxStyle"
        role="group"
        :aria-label="fallbackAriaLabel"
      >
        <component
          :is="isInline ? 'span' : 'div'"
          class="content-image-fallback-stack"
        >
          <slot
            name="fallback"
            :alt="alt"
            :retry="retry"
            :can-retry="canRetry"
            :retry-disabled="retryDisabled"
            :retry-reason="retryReason"
            :retry-countdown="retryCountdown"
          >
            <i
              :class="errorIconClass"
              class="content-image-icon text-base-content/40"
              aria-hidden="true"
            ></i>
            <component
              :is="isInline ? 'span' : 'p'"
              class="content-image-message max-w-48 text-xs leading-snug text-balance text-base-content/65"
            >
              {{ statusMessage }}
            </component>

            <template v-if="showRetryButton">
              <Tooltip
                :text="microTooltipText"
                as="button"
                type="button"
                trigger-class="inline-flex content-image-btn-micro"
                class="btn btn-xs btn-square btn-ghost border-base-300 bg-base-100/80"
                :disabled="retryDisabled"
                :aria-label="microTooltipText"
                data-reader-interactive
                @click.stop.prevent="retry"
              >
                <span
                  v-if="retryCountdown > 0"
                  class="font-mono text-xs tabular-nums"
                  >{{ retryCountdown }}</span
                >
                <i
                  v-else
                  class="ri-refresh-line text-sm"
                  aria-hidden="true"
                ></i>
              </Tooltip>

              <button
                type="button"
                class="content-image-btn-compact btn btn-xs btn-ghost border-base-300 bg-base-100/80"
                :disabled="retryDisabled"
                data-reader-interactive
                @click.stop.prevent="retry"
              >
                <i class="ri-refresh-line text-xs" aria-hidden="true"></i>
                <span class="tabular-nums">{{ compactButtonLabel }}</span>
              </button>

              <button
                type="button"
                class="content-image-btn-standard btn btn-sm btn-ghost border-base-300 bg-base-100/80"
                :disabled="retryDisabled"
                data-reader-interactive
                @click.stop.prevent="retry"
              >
                <i class="ri-refresh-line text-sm" aria-hidden="true"></i>
                <span class="tabular-nums">{{ standardButtonLabel }}</span>
              </button>
            </template>
          </slot>
        </component>
      </component>
    </template>
  </component>
</template>

<script>
import { ref as moduleRef } from "vue";
import { subscribeImageDimensions } from "@/core/media/image-retry";

const rememberedDimsVersion = moduleRef(0);
if (!import.meta.env.SSR) {
  subscribeImageDimensions(() => {
    rememberedDimsVersion.value += 1;
  });
}
</script>

<script setup>
import { computed, ref, useAttrs, useSlots, watch } from "vue";
import Tooltip from "@/ui/display/Tooltip.vue";
import { useImageLoad } from "@/core/composables/useImageLoad";
import { getRememberedImageDimensions } from "@/core/media/image-retry";
import { useLocale } from "@/i18n";

const MIN_SIZED_INLINE_PX = 48;

const props = defineProps({
  src: { type: String, default: "" },
  alt: { type: String, default: "" },
  sizes: {
    type: String,
    default: "(max-width: 768px) calc(100vw - 2rem), 960px",
  },
  layout: {
    type: String,
    default: "fill",
    validator: (value) => ["fill", "intrinsic", "inline"].includes(value),
  },
  fit: {
    type: String,
    default: "cover",
    validator: (value) => ["cover", "contain"].includes(value),
  },
  loading: {
    type: String,
    default: "lazy",
    validator: (value) => ["lazy", "eager"].includes(value),
  },
  fallback: {
    type: String,
    default: "retry",
    validator: (value) => ["retry", "static", "silent"].includes(value),
  },
  placeholder: {
    type: String,
    default: "skeleton",
    validator: (value) => ["skeleton", "none"].includes(value),
  },
  imgAttrs: {
    type: Object,
    default: null,
  },
  retryOptions: {
    type: Object,
    default: null,
  },
});

const emit = defineEmits(["load", "error"]);
const attrs = useAttrs();
const slots = useSlots();
const { t } = useLocale();

const isFill = computed(() => props.layout === "fill");
const isIntrinsic = computed(() => props.layout === "intrinsic");
const isInline = computed(() => props.layout === "inline");
const hasSrc = computed(() => Boolean(String(props.src || "").trim()));

const measuredDims = ref(null);
watch(
  () => props.src,
  () => {
    measuredDims.value = null;
  },
);

const {
  status,
  isLoading,
  isLoaded,
  isError,
  revealed,
  imageAttrs,
  bindImageRef,
  renderKey,
  canRetry,
  retryDisabled,
  retryReason,
  retryCountdown,
  retry,
} = useImageLoad(() => props.src, {
  sizes: () => props.sizes,
  responsive: props.retryOptions?.responsive ?? true,
  retryable: () => props.fallback === "retry",
  retryKey: () => props.retryOptions?.retryKey || "",
  preserveHydration: props.retryOptions?.preserveHydration ?? true,
  controller: props.retryOptions?.controller,
  onRetry: props.retryOptions?.onRetry,
  onLoad: (event) => {
    const img = event?.currentTarget;
    if (img?.naturalWidth > 0 && img?.naturalHeight > 0) {
      measuredDims.value = {
        width: img.naturalWidth,
        height: img.naturalHeight,
      };
    }
    emit("load", event);
  },
  onError: (event) => emit("error", event),
});

const passthroughImgAttrs = computed(() => {
  if (!props.imgAttrs) return {};
  const { class: _class, style: _style, ...rest } = props.imgAttrs;
  return rest;
});

const imgClass = computed(() => props.imgAttrs?.class || "");
const imgStyle = computed(() => props.imgAttrs?.style);

const rememberedDims = computed(() => {
  if (measuredDims.value) return measuredDims.value;
  rememberedDimsVersion.value;
  return import.meta.env.SSR ? null : getRememberedImageDimensions(props.src);
});

const mergedImgAttrs = computed(() => {
  const merged = {
    ...passthroughImgAttrs.value,
    ...imageAttrs.value,
  };
  if (merged["data-original-src"]) {
    merged.width ||= merged["data-original-width"];
    merged.height ||= merged["data-original-height"];
  }
  if (!merged.width && !merged.height && rememberedDims.value) {
    merged.width = rememberedDims.value.width;
    merged.height = rememberedDims.value.height;
  }
  return merged;
});

const declaredWidth = computed(() => {
  const value = Number(mergedImgAttrs.value.width);
  return Number.isFinite(value) && value > 0 ? value : 0;
});

const declaredHeight = computed(() => {
  const value = Number(mergedImgAttrs.value.height);
  return Number.isFinite(value) && value > 0 ? value : 0;
});

const hasDeclaredSize = computed(
  () => declaredWidth.value > 0 && declaredHeight.value > 0,
);

const hasExplicitWrapperWidth = computed(() => {
  const raw = attrs.style;
  if (!raw) return false;
  if (typeof raw === "string") return /(?:^|;)\s*width\s*:/iu.test(raw);
  if (typeof raw === "object") return Boolean(raw.width);
  return false;
});

const imgPercentWidth = computed(() => {
  const raw = imgStyle.value;
  if (!raw) return "";
  if (typeof raw === "string") {
    return raw.match(/(?:^|;)\s*width\s*:\s*(\d+(?:\.\d+)?%)/iu)?.[1] || "";
  }
  if (typeof raw === "object" && typeof raw.width === "string") {
    return /^\d+(?:\.\d+)?%$/u.test(raw.width.trim()) ? raw.width.trim() : "";
  }
  return "";
});

const imgPixelWidth = computed(() => {
  const raw = imgStyle.value;
  if (!raw) return 0;
  const text =
    typeof raw === "string"
      ? raw
      : typeof raw === "object" && raw.width
        ? `width:${raw.width}`
        : "";
  const match = text.match(/(?:^|;)\s*width\s*:\s*(\d+(?:\.\d+)?)px/iu);
  return match ? Number(match[1]) : 0;
});

const useSizedInlineFallback = computed(() => {
  if (!isInline.value || !hasDeclaredSize.value) return false;
  const effectiveWidth =
    imgPixelWidth.value > 0
      ? Math.min(imgPixelWidth.value, declaredWidth.value)
      : declaredWidth.value;
  const effectiveHeight =
    imgPixelWidth.value > 0
      ? (declaredHeight.value * effectiveWidth) / declaredWidth.value
      : declaredHeight.value;
  return (
    effectiveWidth >= MIN_SIZED_INLINE_PX &&
    effectiveHeight >= MIN_SIZED_INLINE_PX
  );
});

const showSkeleton = computed(
  () =>
    !isInline.value &&
    hasSrc.value &&
    isLoading.value &&
    !isError.value &&
    props.placeholder === "skeleton",
);

const showFallback = computed(() => {
  if (props.fallback === "silent") return false;
  if (isError.value) return true;
  return !hasSrc.value && Boolean(slots.fallback);
});

const useCompactInlinePill = computed(
  () => isInline.value && !useSizedInlineFallback.value,
);

const showSizerBox = computed(
  () =>
    showFallback.value &&
    hasDeclaredSize.value &&
    (isIntrinsic.value || useSizedInlineFallback.value),
);

const showRetryButton = computed(
  () =>
    props.fallback === "retry" &&
    isError.value &&
    retryReason.value !== "unsupported",
);

const hasSizedPercentOverlay = computed(
  () => Boolean(imgPercentWidth.value && hasDeclaredSize.value),
);

const overlayBoxStyle = computed(() =>
  hasSizedPercentOverlay.value
    ? { width: imgPercentWidth.value, maxWidth: "100%" }
    : undefined,
);

const rootStyle = computed(() => {
  if (hasSizedPercentOverlay.value && !hasExplicitWrapperWidth.value) {
    return {
      width: `${declaredWidth.value}px`,
      maxWidth: "100%",
    };
  }
  return undefined;
});

const sizerBoxStyle = computed(() => {
  if (!hasDeclaredSize.value) return undefined;
  const aspectRatio = `${declaredWidth.value} / ${declaredHeight.value}`;
  if (hasExplicitWrapperWidth.value) {
    return {
      width: "100%",
      maxWidth: "100%",
      aspectRatio,
    };
  }
  if (imgPercentWidth.value) {
    return {
      width: imgPercentWidth.value,
      maxWidth: "100%",
      aspectRatio,
    };
  }
  if (imgPixelWidth.value > 0) {
    return {
      width: `${imgPixelWidth.value}px`,
      maxWidth: "100%",
      aspectRatio,
    };
  }
  return {
    width: `${declaredWidth.value}px`,
    maxWidth: "100%",
    aspectRatio,
  };
});

const rootClass = computed(() => {
  if (isInline.value) {
    return "content-image-inline inline-block max-w-full align-middle";
  }
  const classes = ["content-image"];
  if (isIntrinsic.value) {
    classes.push("inline-block max-w-full align-top");
    if (showSkeleton.value || showFallback.value) {
      if (!hasDeclaredSize.value) {
        classes.push(
          hasExplicitWrapperWidth.value ? "aspect-4/3" : "w-72 aspect-16/10",
        );
      } else if (showFallback.value) {
        classes.push("min-h-8 min-w-8");
      }
    }
  } else if (isFill.value) {
    classes.push("overflow-hidden");
    if (showFallback.value) {
      classes.push("bg-base-200/80");
    } else if (showSkeleton.value) {
      classes.push("bg-base-200/70");
    }
  }
  return classes;
});

const skeletonOverlayClass = computed(() => [
  hasSizedPercentOverlay.value
    ? "inset-y-0 inset-x-0 mx-auto"
    : "inset-0 size-full",
  isIntrinsic.value ? "rounded-box" : "rounded-none",
]);

const fallbackOverlayClass = computed(() => [
  hasSizedPercentOverlay.value
    ? "inset-y-0 inset-x-0 mx-auto"
    : "inset-0 size-full",
  isFill.value
    ? "bg-base-200/80"
    : "rounded-box border border-dashed border-base-300 bg-base-200/80",
]);

const imageClass = computed(() => {
  if (isInline.value) {
    return [
      "transition-opacity duration-200 ease-out motion-reduce:transition-none",
      revealed.value ? "opacity-100" : "opacity-0",
      imgClass.value,
    ];
  }
  return [
    isFill.value
      ? [
          "absolute inset-0 size-full",
          props.fit === "contain" ? "object-contain" : "object-cover",
        ]
      : "block max-w-full h-auto",
    "transition-opacity duration-300 ease-out motion-reduce:transition-none",
    revealed.value ? "opacity-100" : "opacity-0",
    imgClass.value,
  ];
});

const errorIconClass = computed(() =>
  retryReason.value === "offline" ? "ri-wifi-off-line" : "ri-file-damage-line",
);

const statusMessage = computed(() => {
  if (retryReason.value === "offline") return t("common.imageLoad.offline");
  if (retryReason.value === "exhausted") {
    return t("common.imageLoad.limitReached");
  }
  return t("common.imageLoad.failed");
});

const standardButtonLabel = computed(() =>
  retryCountdown.value > 0
    ? t("common.imageLoad.reloadCountdown", { p0: retryCountdown.value })
    : t("common.imageLoad.reload"),
);

const compactButtonLabel = computed(() =>
  retryCountdown.value > 0
    ? t("common.imageLoad.retryCountdown", { p0: retryCountdown.value })
    : t("common.imageLoad.retry"),
);

const microTooltipText = computed(() => {
  if (retryReason.value === "offline") return t("common.imageLoad.offline");
  if (retryCountdown.value > 0) {
    return t("common.imageLoad.inlineCooldown", { p0: retryCountdown.value });
  }
  return t("common.imageLoad.inlineTooltip");
});

const inlineTooltipText = computed(() => microTooltipText.value);

const fallbackAriaLabel = computed(() =>
  props.alt ? `${statusMessage.value}：${props.alt}` : statusMessage.value,
);

defineExpose({
  status,
  isLoading,
  isLoaded,
  isError,
  retry,
});
</script>

<style scoped>
.content-image-fallback-host {
  container-type: size;
}

.content-image-fallback-stack {
  display: flex;
  width: 100%;
  height: 100%;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  padding: 0.5rem;
  text-align: center;
}

.content-image-icon {
  font-size: 1.125rem;
  line-height: 1;
}

.content-image-message,
.content-image-btn-compact,
.content-image-btn-standard {
  display: none;
}

.content-image-btn-micro {
  display: inline-flex;
}

/* 宽矮横幅（如 600×48 窄高条图）：自动切换为单行横排，避免裁切按钮 */
@container (min-width: 8rem) and (max-height: 4.499rem) {
  .content-image-fallback-stack {
    flex-direction: row;
    gap: 0.5rem;
    padding-block: 0.25rem;
    padding-inline: 0.75rem;
  }

  .content-image-btn-micro {
    display: none;
  }

  .content-image-btn-compact {
    display: inline-flex;
  }
}

@container (min-width: 15rem) and (max-height: 4.499rem) {
  .content-image-message {
    display: block;
  }
}

/* 紧凑容器（如缩略图、朋友圈网格） */
@container (min-width: 8rem) and (min-height: 4.5rem) {
  .content-image-icon {
    font-size: 1.25rem;
  }

  .content-image-btn-micro {
    display: none;
  }

  .content-image-btn-compact {
    display: inline-flex;
  }
}

/* 常规与大尺寸容器（如正文插图、封面） */
@container (min-width: 15rem) and (min-height: 9rem) {
  .content-image-fallback-stack {
    gap: 0.5rem;
    padding: 1rem;
  }

  .content-image-icon {
    font-size: 1.875rem;
  }

  .content-image-message {
    display: block;
  }

  .content-image-btn-compact {
    display: none;
  }

  .content-image-btn-standard {
    display: inline-flex;
  }
}

/* 极小方块（如 48×48 表情贴图）：隐藏重复裂图图标，居中保留可点击的重试图标按钮 */
@container (max-height: 3.499rem) and (max-width: 7.999rem) {
  .content-image-fallback-stack:has(button) .content-image-icon {
    display: none;
  }
}
</style>
