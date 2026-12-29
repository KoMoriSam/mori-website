<template>
  <div class="min-w-0">
    <button
      ref="triggerRef"
      type="button"
      class="btn btn-ghost rounded-full max-md:btn-circle min-w-0 md:ps-2.5 md:pe-0.25"
      :class="{ 'cursor-wait opacity-75': loadingSlow }"
      :aria-label="triggerLabel"
      :aria-controls="open ? popover?.id : undefined"
      :aria-expanded="open"
      aria-haspopup="group"
      :aria-busy="opening || undefined"
      @pointerenter.once="prefetchPanel"
      @focusin.once="prefetchPanel"
      @click="toggleMenu"
    >
      <Tooltip
        overflow-only
        placement="bottom"
        align="end"
        as="span"
        trigger-class=""
        v-if="state.authenticated"
        class="hidden min-w-0 text-sm md:inline md:max-w-32"
        :text="state.profile?.name"
        :aria-label="state.profile?.name"
        ><span class="block min-w-0 truncate">{{
          state.profile?.name || t("auth.loadingProfile")
        }}</span></Tooltip
      >
      <Tooltip
        overflow-only
        placement="bottom"
        align="end"
        as="span"
        trigger-class=""
        v-else
        class="hidden min-w-0 text-sm md:inline md:max-w-32"
        :text="t('auth.guest')"
        :aria-label="t('auth.guest')"
        ><span class="block min-w-0 truncate">{{
          t("auth.guest")
        }}</span></Tooltip
      >
      <span class="indicator shrink-0">
        <span
          v-if="unreadCount || state.restriction"
          class="indicator-item badge badge-xs"
          :class="unreadCount ? 'badge-error' : 'badge-warning'"
          aria-hidden="true"
        ></span>

        <Avatar :src="state.profile?.avatarUrl" :name="state.profile?.name" />
      </span>
    </button>
    <Popover
      ref="popover"
      :label="triggerLabel"
      align="end"
      :gap="8"
      panel-class="isolate w-96 max-sm:w-[calc(100vw-1rem)] overflow-x-hidden overflow-y-auto scrollbar-thin p-3 shadow-xl"
      @open="open = true"
      @close="open = false"
    >
      <component
        :is="panelComponent"
        v-if="panelComponent"
        :open="open"
        :panel="panel"
        @close="close"
      />
    </Popover>
  </div>
</template>

<script setup>
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
} from "vue";
import { useRoute } from "vue-router";
import Popover from "@/ui/display/Popover.vue";
import Tooltip from "@/ui/display/Tooltip.vue";
import Avatar from "@/features/auth/components/Avatar.vue";
import { useToast } from "@/core/composables/useToast";
import { useAnnouncementStore } from "@/features/announcements/store";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { useLocale } from "@/i18n";

let panelModule = null;
let panelPromise = null;

function loadAccountMenuPanel() {
  if (panelModule) return Promise.resolve(panelModule);
  if (!panelPromise) {
    panelPromise = import("./AccountMenuPanel.vue")
      .then(({ default: component }) => {
        panelModule = component;
        return component;
      })
      .catch((error) => {
        panelPromise = null;
        throw error;
      });
  }
  return panelPromise;
}

const isPrerenderBot =
  typeof navigator !== "undefined" &&
  /HeadlessChrome|Prerender/i.test(navigator.userAgent);

const route = useRoute();
const { state } = useMoriAuth();
const { t } = useLocale();
const toast = useToast();
const announcements = useAnnouncementStore();
const unreadCount = computed(() => announcements.unreadAnnouncements.length);
const triggerLabel = computed(() =>
  state.authenticated && state.profile?.name
    ? `${t("auth.account")} · ${state.profile.name}`
    : t("auth.account"),
);

const triggerRef = ref(null);
const popover = ref(null);
const panel = computed(() => popover.value?.panel ?? null);
const panelComponent = shallowRef(panelModule);
const open = ref(false);
const opening = ref(false);
const loadingSlow = ref(false);

let openRequestId = 0;
let slowTimer = 0;
let cancelIdlePrefetch = null;
let pendingAbort = null;

function clearPendingOpen() {
  opening.value = false;
  loadingSlow.value = false;
  window.clearTimeout(slowTimer);
  slowTimer = 0;
  pendingAbort?.abort();
  pendingAbort = null;
}

function cancelPendingOpen() {
  openRequestId += 1;
  clearPendingOpen();
}

function prefetchPanel() {
  if (panelComponent.value) return;
  if (panelModule) {
    panelComponent.value = panelModule;
    return;
  }
  void loadAccountMenuPanel()
    .then((component) => {
      panelComponent.value = component;
    })
    .catch((error) => {
      console.warn("账户菜单预加载失败", error);
    });
}

async function toggleMenu() {
  if (open.value) {
    popover.value?.close();
    return;
  }
  if (opening.value) {
    cancelPendingOpen();
    return;
  }
  const trigger = triggerRef.value;
  if (!trigger) return;

  if (panelComponent.value) {
    void popover.value?.show(trigger, trigger);
    return;
  }
  if (panelModule) {
    panelComponent.value = panelModule;
    await nextTick();
    if (trigger.isConnected) void popover.value?.show(trigger, trigger);
    return;
  }

  const requestId = ++openRequestId;
  opening.value = true;
  slowTimer = window.setTimeout(() => {
    if (requestId === openRequestId && opening.value) {
      loadingSlow.value = true;
    }
  }, 150);

  pendingAbort = new AbortController();
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") cancelPendingOpen();
    },
    { signal: pendingAbort.signal },
  );
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (!event.composedPath().includes(trigger)) cancelPendingOpen();
    },
    { capture: true, signal: pendingAbort.signal },
  );

  try {
    const component = await loadAccountMenuPanel();
    if (requestId !== openRequestId || !opening.value) return;
    panelComponent.value = component;
    clearPendingOpen();
    await nextTick();
    if (trigger.isConnected) void popover.value?.show(trigger, trigger);
  } catch (error) {
    console.error("账户菜单加载失败", error);
    if (requestId === openRequestId) {
      clearPendingOpen();
      toast.error(t("markdown.content.loadFailed"));
    }
  }
}

const close = () => {
  popover.value?.close();
};

watch(
  () => route.fullPath,
  () => {
    if (opening.value) cancelPendingOpen();
  },
);

onMounted(() => {
  if (panelModule || isPrerenderBot) return;
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(() => prefetchPanel(), {
      timeout: 2500,
    });
    cancelIdlePrefetch = () => window.cancelIdleCallback(id);
  } else {
    const id = window.setTimeout(() => prefetchPanel(), 250);
    cancelIdlePrefetch = () => window.clearTimeout(id);
  }
});

onBeforeUnmount(() => {
  cancelIdlePrefetch?.();
  cancelIdlePrefetch = null;
  cancelPendingOpen();
});
</script>
