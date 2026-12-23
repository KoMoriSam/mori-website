<template>
  <header
    ref="navbar"
    class="navbar relative z-nav h-(--navbar-height) min-h-(--navbar-height) bg-base-100/90 shadow-sm backdrop-blur-md"
    :class="
      overlayNavbar
        ? [
            'max-lg:fixed max-lg:inset-x-0 max-lg:top-0 max-lg:z-overlay max-lg:transition-transform max-lg:duration-200 motion-reduce:transition-none',
            overlayNavbarVisible
              ? 'max-lg:translate-y-0'
              : 'max-lg:pointer-events-none max-lg:-translate-y-full',
          ]
        : scrollHideEnabled
          ? [
              'max-lg:sticky max-lg:top-0 max-lg:transition-transform max-lg:duration-200 motion-reduce:transition-none',
              scrollNavbarHidden
                ? 'max-lg:pointer-events-none max-lg:-translate-y-full'
                : 'max-lg:translate-y-0',
            ]
          : ''
    "
    :inert="
      (mobileViewport && overlayNavbar && !overlayNavbarVisible) ||
      (scrollHideActive && scrollNavbarHidden)
    "
  >
    <nav class="navbar-start">
      <SiteLogo class="hidden lg:inline-flex" />
      <MobileNav />
      <button
        ref="searchTriggerButton"
        type="button"
        class="btn btn-ghost max-lg:btn-square mx-0.5 sm:mx-1 lg:mx-2"
        :aria-label="translate('common.nav.openSearch')"
        aria-keyshortcuts="Control+K Meta+K"
        @click="activateSearch"
      >
        <i class="ri-search-line text-lg" aria-hidden="true"></i>
        <span class="hidden xl:inline">{{
          translate("common.nav.search")
        }}</span>
        <kbd class="kbd kbd-sm hidden xl:inline-flex">
          {{ keys.mod }}
        </kbd>
        <kbd class="kbd kbd-sm hidden xl:inline-flex">K</kbd>
      </button>
      <component
        :is="searchComponent"
        v-if="searchComponent"
        ref="searchRef"
        @restore-focus="restoreSearchTriggerFocus"
      />
    </nav>
    <nav class="navbar-center h-full max-lg:min-w-0 max-lg:shrink">
      <SiteLogo class="lg:hidden" />
      <div class="hidden h-full items-center lg:flex [&>.tabs>.tab]:gap-2">
        <div class="tabs tabs-border h-full flex-nowrap">
          <NavLinks />
        </div>
        <ProjectMenu />
      </div>
    </nav>
    <nav class="navbar-end">
      <AccountControl />
    </nav>
  </header>
</template>

<script setup>
import { useLocale } from "@/i18n";
import {
  gameNavbarMode,
  useMobileNavbar,
} from "@/core/composables/useMobileNavbar";
import { useScrollHideNavbar } from "@/core/composables/layout/useScrollHideNavbar";
import { closePopoversOwnedBy } from "@/core/utils/layout/popover-registry";
import { moriSession } from "@/features/auth/composables/useMoriAuth";
const { t: translate } = useLocale();

const STATIC_MOBILE_NAVBAR_ROUTES = new Set([
  "home",
  "novel",
  "kaiming",
  "novel-reader",
  "image-converter",
]);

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
import {
  hasPrimaryModifier,
  usePlatformKeys,
} from "@/core/composables/usePlatformKeys";
import { onMobileReaderNavbarVisibility } from "@/features/reader/utils/mobile-reader-events";

const route = useRoute();

import AccountControl from "./AccountControl.vue";
import NavLinks from "./NavLinks.vue";
import MobileNav from "./MobileNav.vue";
import ProjectMenu from "./ProjectMenu.vue";
import SiteLogo from "./SiteLogo.vue";

const navbar = ref(null);
const readerNavbarVisible = ref(false);
const isNovelReaderRoute = computed(
  () => route.name === "novel-reader" && moriSession.authenticated,
);
const overlayNavbar = computed(
  () => gameNavbarMode.value || isNovelReaderRoute.value,
);
const scrollHideEnabled = computed(
  () =>
    !overlayNavbar.value &&
    !route.meta.gameType &&
    !STATIC_MOBILE_NAVBAR_ROUTES.has(route.name),
);
const {
  active: scrollHideActive,
  hidden: scrollNavbarHidden,
  show: showScrollNavbar,
} = useScrollHideNavbar(navbar, {
  enabled: scrollHideEnabled,
  syncGlobal: true,
});
const {
  mobile: mobileViewport,
  visible: mobileNavbarVisible,
  show: showMobileNavbar,
  hide: hideMobileNavbar,
} = useMobileNavbar(navbar, gameNavbarMode);
const overlayNavbarVisible = computed(() =>
  isNovelReaderRoute.value
    ? readerNavbarVisible.value
    : mobileNavbarVisible.value,
);
const hideReaderNavbar = () => {
  readerNavbarVisible.value = false;
  closePopoversOwnedBy(navbar.value);
};
const showReaderNavbar = () => {
  if (isNovelReaderRoute.value) readerNavbarVisible.value = true;
};
const searchTriggerButton = ref(null);
const searchRef = ref(null);
const searchComponent = shallowRef(null);
const { keys } = usePlatformKeys();
let searchPromise;

const ensureSearch = async () => {
  if (!searchPromise) {
    searchPromise = import("@/features/search/components/SiteSearch.vue")
      .then(({ default: component }) => {
        searchComponent.value = component;
      })
      .catch((error) => {
        searchPromise = null;
        throw error;
      });
  }

  await searchPromise;
  await nextTick();
};

const activateSearch = async () => {
  closePopoversOwnedBy(navbar.value);
  showMobileNavbar();
  showScrollNavbar();
  await ensureSearch();
  await searchRef.value?.activate();
};

const restoreSearchTriggerFocus = () => {
  showMobileNavbar();
  showScrollNavbar();
  nextTick(() => searchTriggerButton.value?.focus());
};

const handleSearchShortcut = (event) => {
  if (!hasPrimaryModifier(event) || event.key.toLowerCase() !== "k") {
    return;
  }

  event.preventDefault();
  void activateSearch();
};

watch(
  () => route.path,
  () => {
    hideMobileNavbar();
    hideReaderNavbar();
    showScrollNavbar();
  },
);

watch(
  () => route.query.search,
  (search) => {
    if (!import.meta.env.SSR && search === "1") void activateSearch();
  },
  { immediate: true },
);

let stopReaderNavbarListener;

onMounted(() => {
  window.addEventListener("keydown", handleSearchShortcut);
  stopReaderNavbarListener = onMobileReaderNavbarVisibility({
    onShow: showReaderNavbar,
    onHide: hideReaderNavbar,
  });
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", handleSearchShortcut);
  stopReaderNavbarListener?.();
});
</script>
