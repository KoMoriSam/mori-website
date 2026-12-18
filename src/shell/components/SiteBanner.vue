<template>
  <div
    v-if="visible"
    ref="bannerRef"
    role="status"
    class="alert alert-soft alert-horizontal rounded-none border-x-0 border-t-0 border-b border-base-300/70 px-0 py-0 text-sm"
    :class="toneClass"
  >
    <div
      class="mx-auto flex w-full max-w-7xl items-center justify-between gap-3 px-4 py-2 sm:px-6 lg:px-8"
    >
      <div class="flex min-w-0 flex-1 items-center gap-2">
        <i :class="toneIcon" class="shrink-0 text-base" aria-hidden="true"></i>
        <a
          v-if="banner.href"
          :href="banner.href"
          target="_blank"
          rel="noopener noreferrer"
          class="link link-hover min-w-0 wrap-anywhere font-medium"
          >{{ banner.text }}</a
        >
        <span v-else class="min-w-0 wrap-anywhere">{{ banner.text }}</span>
      </div>
      <button
        v-if="banner.dismissible"
        type="button"
        class="btn btn-ghost btn-xs btn-square shrink-0"
        :aria-label="t('common.modal.close')"
        @click="dismiss"
      >
        <i class="ri-close-line text-base" aria-hidden="true"></i>
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useLocale } from "@/i18n";
import { useSiteConfigStore } from "@/core/stores/site-config";

const STORAGE_KEY = "mori:top-banner-dismissed";
const TONES = {
  info: ["alert-info", "ri-information-line"],
  warning: ["alert-warning", "ri-alert-line"],
  error: ["alert-error", "ri-error-warning-line"],
};

const { t } = useLocale();
const siteConfig = useSiteConfigStore();
const dismissedText = ref("");
const bannerRef = ref(null);
let resizeObserver = null;

function setBannerHeight(height) {
  document.documentElement.style.setProperty(
    "--site-banner-height",
    `${Math.ceil(height)}px`,
  );
}

watch(bannerRef, (el) => {
  resizeObserver?.disconnect();
  resizeObserver = null;
  if (!el) {
    setBannerHeight(0);
    return;
  }
  setBannerHeight(el.getBoundingClientRect().height);
  resizeObserver = new ResizeObserver(() => {
    setBannerHeight(el.getBoundingClientRect().height);
  });
  resizeObserver.observe(el);
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
  setBannerHeight(0);
});

onMounted(() => {
  try {
    dismissedText.value = sessionStorage.getItem(STORAGE_KEY) || "";
  } catch {
    dismissedText.value = "";
  }
});

const banner = computed(() => siteConfig.config.site.topBanner);
const trimmedText = computed(() => banner.value.text.trim());
const visible = computed(
  () =>
    banner.value.enabled &&
    Boolean(trimmedText.value) &&
    (!banner.value.dismissible || dismissedText.value !== trimmedText.value),
);
const toneClass = computed(() => (TONES[banner.value.tone] ?? TONES.info)[0]);
const toneIcon = computed(() => (TONES[banner.value.tone] ?? TONES.info)[1]);

function dismiss() {
  dismissedText.value = trimmedText.value;
  try {
    sessionStorage.setItem(STORAGE_KEY, trimmedText.value);
  } catch (error) {
    console.warn("Unable to persist top banner dismissal", error);
  }
}
</script>
