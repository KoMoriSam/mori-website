<template>
  <div
    ref="surface"
    class="relative isolate overflow-clip bg-base-100"
    :class="{ 'h-0': !open }"
    :inert="!open"
  >
    <div v-if="displayed" role="status">
      <BannerMessage
        :banner="displayed"
        class="rounded-none border-x-0 border-t-0 border-b border-base-300/70"
        @ready="ready = true"
        @dismiss="store.dismiss"
      />
    </div>
  </div>
  <Modal
    ref="detailsModal"
    :visible="showDetails"
    button-mode="close"
    panel-class="max-w-md"
    scroll-content
    @close="showDetails = false"
  >
    <template #title>
      <h3 class="flex flex-wrap items-center gap-2 font-serif text-lg font-bold">
        {{ t("common.banner.title") }}
        <span class="badge badge-soft badge-sm font-sans" :class="tone.badge">
          {{ t(tone.label) }}
        </span>
      </h3>
    </template>
    <template #description>
      <div @click.capture="onDetailsClick">
        <SiteMessage :markdown="store.banner.markdown" />
      </div>
    </template>
    <template #actions>
      <button
        v-if="store.banner.dismissible"
        type="button"
        class="btn btn-ghost"
        @click="store.dismiss"
      >
        {{ t("common.banner.dismiss") }}
      </button>
      <button type="button" class="btn btn-primary" @click="detailsModal.close()">
        {{ t("common.modal.gotIt") }}
      </button>
    </template>
  </Modal>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import { useElementVisibility, useResizeObserver } from "@vueuse/core";
import { useRoute } from "vue-router";
import { useLocale } from "@/i18n";
import { useSiteConfigStore } from "@/core/stores/site-config";
import { useHeightTransition } from "@/core/composables/layout/useHeightTransition";
import { layoutMotionActive } from "@/core/composables/layout/useLayoutMotion";
import { useToast } from "@/core/composables/useToast";
import { gameNavbarMode } from "@/core/composables/useMobileNavbar";
import { useBannerStore } from "@/features/site/banner";
import BannerMessage from "@/features/site/components/BannerMessage.vue";
import SiteMessage from "@/features/site/components/SiteMessage.vue";
import Modal from "@/ui/overlay/Modal.vue";

const { t } = useLocale();
const route = useRoute();
const toast = useToast();
const site = useSiteConfigStore();
const store = useBannerStore();
const surface = ref(null);
const displayed = shallowRef(null);
const ready = ref(false);
const detailsModal = ref(null);
const showDetails = ref(false);
const tones = {
  info: { badge: "badge-info", label: "common.banner.information" },
  warning: { badge: "badge-warning", label: "common.banner.reminder" },
  error: { badge: "badge-error", label: "common.banner.incident" },
};
const tone = computed(() => tones[store.banner.tone]);
const inView = useElementVisibility(surface);
let notification;

const open = computed(() => store.visible && ready.value);
const immersive = computed(() => gameNavbarMode.value || route.name === "novel-reader");

function clearBanner() {
  displayed.value = null;
  ready.value = false;
}

watch([() => store.visible, () => store.banner], ([visible, banner]) => {
  if (visible) displayed.value = banner;
  else {
    showDetails.value = false;
    if (!ready.value) clearBanner();
  }
}, { immediate: true });

useHeightTransition(surface, open, {
  duration: 200,
  pauseEffects: false,
  onSettled: () => {
    if (!store.visible) clearBanner();
  },
});

function setBannerHeight(value) {
  const style = document.documentElement.style;
  const height = Math.ceil(value) + "px";
  if (style.getPropertyValue("--site-banner-height") !== height)
    style.setProperty("--site-banner-height", height);
}
// 动画期间只改变局部高度，结束后再同步全站的通知偏移。
useResizeObserver(surface, ([entry]) => {
  if (!layoutMotionActive.value) setBannerHeight(entry.contentRect.height);
});
watch(layoutMotionActive, (active) => {
  if (!active) setBannerHeight(surface.value.offsetHeight);
}, { flush: "post" });

function viewBanner() {
  notification?.close();
  showDetails.value = true;
}

function onDetailsClick(event) {
  if (event.target.closest("a[href]")) detailsModal.value.close();
}

watch(() => site.updates, (value, previous) => {
  if (!previous?.live || !value.live || !store.visible || showDetails.value) return;
  const before = previous.site.topBanner;
  const after = value.site.topBanner;
  if (before?.enabled && before.reminderId === after?.reminderId) return;
  if (!immersive.value && (window.scrollY === 0 || surface.value.getBoundingClientRect().bottom > 0)) return;
  notification = toast.info(t("common.banner.updated"), {
    key: "site-banner",
    role: "status",
    duration: 5000,
    promoteOverModal: false,
    actions: [{ label: t("common.modal.view"), onClick: viewBanner }],
  });
}, { flush: "post" });

watch([inView, () => store.visible, immersive], ([visible, active, fullScreen]) => {
  if (!active || (visible && !fullScreen)) notification?.close();
});

onBeforeUnmount(() => {
  notification?.close();
  setBannerHeight(0);
});
</script>
