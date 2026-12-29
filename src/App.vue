<template>
  <NavigationFeedback />
  <SiteBanner v-if="!route.meta.adminLayout" />
  <NavBar v-if="!route.meta.adminLayout" />
  <NoticeDialog
    v-if="!route.meta.adminLayout && noticeDialogMounted"
    :mode="overlayMode"
    :selected-announcement="selectedAnnouncement"
    :summary-announcements="summaryAnnouncements"
    :can-go-back="canReturnToSummary"
    @acknowledge="announcementStore.acknowledgeSummary"
    @acknowledge-detail="announcementStore.acknowledgeAnnouncement"
    @back="announcementStore.returnToSummary"
    @close="announcementStore.closeOverlay"
    @open="announcementStore.openAnnouncement"
  />
  <router-view />
  <CookieConsentBar v-if="!route.meta.adminLayout" />
  <CookieConsentModal v-if="!route.meta.adminLayout && cookieModalMounted" />
  <SearchResultHighlight v-if="searchHighlightNeeded" />
  <Toast />
  <ScrollNavigation v-if="!route.meta.hideToTop" />
</template>

<script setup>
import {
  defineAsyncComponent,
  h,
  nextTick,
  onBeforeUnmount,
  onMounted,
  provide,
  ref,
  shallowRef,
  watch,
} from "vue";
import { useRoute, useRouter } from "vue-router";
import { storeToRefs } from "pinia";

import { useAuthNotice } from "@/features/auth/composables/useAuthNotice";
import { isAuthGuardedPath } from "../shared/auth-routes.js";
import { useSiteConfigStore } from "@/core/stores/site-config";
import { useSiteUpdates } from "@/core/composables/useSiteUpdates";
import { useCookieConsentStore } from "@/core/stores/cookie-consent";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import NavBar from "@/shell/components/NavBar.vue";
import SiteBanner from "@/shell/components/SiteBanner.vue";
import CookieConsentBar from "@/shell/components/CookieConsentBar.vue";
import NavigationFeedback from "@/ui/feedback/NavigationFeedback.vue";
import Toast from "@/ui/feedback/Toast.vue";
import ScrollNavigation from "./ui/navigation/ScrollNavigation.vue";
import { PAGE_SCROLL_TARGET } from "@/core/composables/useScrollTo";
import { useAnalyticsStore } from "@/core/stores/analytics";
import { useAnnouncementStore } from "@/features/announcements/store";
import { useAnnouncementLinks } from "@/features/announcements/composables/useAnnouncementLinks";
import { useModal } from "@/core/composables/useModal";
import { useParagraphCommentModal } from "@/features/reader/composables/useParagraphCommentModal";
import { useLocale } from "@/i18n";
import { useSiteHead } from "@/shell/composables/useSiteHead";
import { useThemeTransition } from "@/core/composables/layout/useThemeTransition";
import { useGlobalStorage } from "@/core/composables/storage/useGlobalStorage";
import { useStorageMigration } from "@/core/composables/storage/useStorageMigration";
import { useToast } from "@/core/composables/useToast";
import { completeHydrationBridge } from "@/core/utils/dom/hydration-bridge";

const NoticeDialog = defineAsyncComponent(
  () => import("@/features/announcements/components/NoticeDialog.vue"),
);
const CookieConsentModal = defineAsyncComponent(
  () => import("@/shell/components/CookieConsentModal.vue"),
);
const SearchResultHighlight = defineAsyncComponent(() =>
  import("@/features/search/composables/useSearchResultHighlight").then(
    ({ useSearchResultHighlight }) => ({
      name: "SearchResultHighlight",
      setup() {
        useSearchResultHighlight();
        return () => null;
      },
    }),
  ),
);

const { t: translate, date: formatDate, restoreLocale } = useLocale();
const { migrateStorage } = useStorageMigration();
const { GLOBAL_INFO } = useGlobalStorage();
const localeToast = useToast();
const showAuthNotice = useAuthNotice();

const route = useRoute();
provide(PAGE_SCROLL_TARGET, shallowRef(null));
useThemeTransition();
useSiteHead();
useParagraphCommentModal();
const auth = useMoriAuth();
const siteConfig = useSiteConfigStore();
const cookieConsent = useCookieConsentStore();
const router = useRouter();
const modal = useModal();
const readyForMaintenanceModal = ref(false);
const searchHighlightNeeded = ref(false);
const noticeDialogMounted = ref(false);
const cookieModalMounted = ref(false);

const hasSearchQuery = (query) =>
  (Array.isArray(query) ? query : [query]).some((item) =>
    Boolean(String(item || "").trim()),
  );

watch(
  () => [
    route.query.q,
    route.query.search,
    route.meta.catalogSearch,
    route.hash,
  ],
  ([query, searchOpen, catalogSearch, hash]) => {
    if (
      !import.meta.env.SSR &&
      searchOpen !== "1" &&
      (!catalogSearch || Boolean(hash)) &&
      hasSearchQuery(query)
    ) {
      searchHighlightNeeded.value = true;
    }
  },
  { immediate: true },
);

async function showMaintenanceModal({ moduleId, targetPath }) {
  const [{ GAMES }, { TOOLS }, { buildModuleMaintenanceMailHref }] =
    await Promise.all([
      import("@/features/games/catalog"),
      import("@/features/tools/catalog"),
      import("@/core/utils/contact-mail"),
    ]);
  const entry =
    GAMES.find((item) => item.id === moduleId) ||
    TOOLS.find((item) => item.name === moduleId);
  const name = entry ? translate(entry.titleKey) : moduleId;
  const notice =
    siteConfig.moduleNotice(moduleId) || translate("common.moduleUnavailable");
  const returnTo =
    targetPath || (entry?.to ?? (entry ? `/games/${entry.id}` : ""));
  const contactHref = buildModuleMaintenanceMailHref({
    recipient: siteConfig.emailAddress("contact"),
    moduleName: name,
    targetPath: returnTo
      ? `${window.location.origin}${returnTo}`
      : window.location.href,
    account: auth.state.profile,
    t: translate,
  });
  let instance;

  const openAnnouncements = () => {
    instance?.close();
    void router.push({ name: "announcements" });
  };

  const loginAsAdmin = () => {
    instance?.close();
    auth.login({
      returnTo,
      ...(import.meta.env.DEV ? { fixture: "admin" } : {}),
    });
  };

  const links = [
    h(
      "button",
      {
        type: "button",
        class: "btn btn-ghost btn-xs gap-1 px-2",
        onClick: openAnnouncements,
      },
      [
        h("i", { class: "ri-megaphone-line text-sm", "aria-hidden": "true" }),
        translate("common.moduleMaintenance.viewAnnouncements"),
      ],
    ),
  ];
  if (contactHref) {
    links.push(
      h(
        "a",
        {
          href: contactHref,
          class: "btn btn-ghost btn-xs gap-1 px-2",
        },
        [
          h("i", { class: "ri-mail-line text-sm", "aria-hidden": "true" }),
          translate("common.moduleMaintenance.contactOwner"),
        ],
      ),
    );
  }
  if (auth.state.authenticated && !import.meta.env.DEV) {
    links.push(
      h(
        "button",
        {
          type: "button",
          class: "btn btn-ghost btn-xs gap-1 px-2",
          onClick: () => {
            instance?.close();
            auth.login({ returnTo, switchAccount: true });
          },
        },
        [
          h("i", {
            class: "ri-user-shared-line text-sm",
            "aria-hidden": "true",
          }),
          translate("auth.switchAccount"),
        ],
      ),
    );
  }

  const leadingAction = !auth.state.authenticated
    ? h(
        "button",
        {
          type: "button",
          class: "btn btn-primary gap-1.5",
          onClick: loginAsAdmin,
        },
        [
          h("i", { class: "ri-admin-line text-base", "aria-hidden": "true" }),
          translate("common.moduleMaintenance.adminLogin"),
        ],
      )
    : null;

  instance = modal.info(
    [
      h("span", { class: "inline-flex items-center gap-2" }, [
        h("i", {
          class: [entry?.icon || "ri-tools-line", "text-xl text-warning"],
          "aria-hidden": "true",
        }),
        h("span", translate("common.moduleMaintenance.modalTitle", { name })),
      ]),
    ],
    h("div", { class: "space-y-3" }, [
      h("div", { class: "alert alert-warning alert-soft text-sm" }, [
        h("i", {
          class: "ri-error-warning-line shrink-0 text-lg",
          "aria-hidden": "true",
        }),
        h("span", { class: "min-w-0 flex-1 wrap-anywhere" }, notice),
      ]),
      h(
        "p",
        { class: "text-sm leading-relaxed text-base-content/75" },
        translate(
          auth.state.authenticated
            ? "common.moduleMaintenance.userHint"
            : "common.moduleMaintenance.guestHint",
        ),
      ),
      h("div", { class: "flex flex-wrap items-center gap-1.5" }, links),
    ]),
    {
      buttonText: translate("common.modal.close"),
      leadingAction,
    },
  );
}

watch(
  () => [readyForMaintenanceModal.value, siteConfig.maintenanceAlert],
  ([ready, alert]) => {
    if (!ready || !alert) return;
    const target = siteConfig.consumeModuleMaintenance();
    if (target) void nextTick(() => void showMaintenanceModal(target));
  },
);

const RESTRICTION_SEEN_KEY = "mori:restriction-seen";
let disabledModal = null;
let disabledModalTemporary = false;

async function showAccountDisabledModal(info, { temporary = false } = {}) {
  if (disabledModal) {
    if (disabledModalTemporary && !temporary) {
      disabledModal.close();
    } else {
      return;
    }
  }
  const [{ default: AccountDisabledNotice }, { buildAccountDisabledMailHref }] =
    await Promise.all([
      import("@/features/auth/components/AccountDisabledNotice.vue"),
      import("@/core/utils/contact-mail"),
    ]);
  if (disabledModal) {
    if (disabledModalTemporary && !temporary) {
      disabledModal.close();
    } else {
      return;
    }
  }
  const contactHref = buildAccountDisabledMailHref({
    recipient: siteConfig.emailAddress("feedback"),
    account: info.account,
    disabledAt: info.disabledAt,
    disabledUntil: info.disabledUntil,
    reason: info.disabledReason,
    t: translate,
    date: formatDate,
  });
  let switching = false;

  const switchAccount = () => {
    switching = true;
    disabledModal?.close();
    auth.clearDisabledNotice();
    auth.login({ switchAccount: true });
  };

  const leadingActions = [];
  if (contactHref) {
    leadingActions.push(
      h(
        "a",
        {
          href: contactHref,
          class: "btn btn-ghost",
        },
        [
          h("i", { class: "ri-mail-line text-base", "aria-hidden": "true" }),
          translate("auth.disabledNotice.contactAction"),
        ],
      ),
    );
  }
  if (!temporary) {
    leadingActions.push(
      h(
        "button",
        {
          type: "button",
          class: "btn btn-primary",
          onClick: switchAccount,
        },
        [
          h("i", {
            class: "ri-user-shared-line text-base",
            "aria-hidden": "true",
          }),
          translate("auth.disabledNotice.useAnotherAccount"),
        ],
      ),
    );
  }

  disabledModalTemporary = temporary;
  disabledModal = modal.info(
    [
      h("span", { class: "inline-flex items-center gap-2" }, [
        h("i", {
          class: temporary
            ? "ri-spam-2-line font-normal text-xl text-warning"
            : "ri-spam-2-line font-normal text-xl text-error",
          "aria-hidden": "true",
        }),
        h("span", translate("auth.disabledNotice.title")),
      ]),
    ],
    h(AccountDisabledNotice, {
      context: "session",
      account: info.account,
      disabledAt: info.disabledAt,
      disabledUntil: info.disabledUntil,
      reason: info.disabledReason,
      showAppealHint: !contactHref,
    }),
    {
      buttonText: translate("auth.disabledNotice.acknowledge"),
      leadingAction: leadingActions,
      onClose: () => {
        disabledModal = null;
        disabledModalTemporary = false;
        if (temporary || switching) return;
        const leaveGuarded = isAuthGuardedPath(route.path);
        if (leaveGuarded) {
          void router.replace("/").finally(() => auth.clearDisabledNotice());
        } else {
          auth.clearDisabledNotice();
        }
      },
    },
  );
}

watch(
  () => [readyForMaintenanceModal.value, auth.state.disabledInfo],
  ([ready, info]) => {
    if (!ready || !info) return;
    void nextTick(() => void showAccountDisabledModal(info));
  },
  { immediate: true },
);

watch(
  () => [
    readyForMaintenanceModal.value,
    auth.state.authenticated,
    auth.state.profile?.id,
    auth.state.restriction,
  ],
  ([ready, authenticated, userId, restriction]) => {
    if (!ready || !authenticated || !userId || !restriction) return;
    const seenKey = `${userId}:${restriction.disabledAt || ""}:${restriction.disabledUntil || ""}`;
    try {
      if (sessionStorage.getItem(RESTRICTION_SEEN_KEY) === seenKey) return;
      sessionStorage.setItem(RESTRICTION_SEEN_KEY, seenKey);
    } catch {
      /* Storage can be unavailable. */
    }
    void nextTick(() =>
      void showAccountDisabledModal(
        {
          account: auth.state.profile,
          disabledAt: restriction.disabledAt,
          disabledUntil: restriction.disabledUntil,
          disabledReason: restriction.disabledReason,
        },
        { temporary: true },
      ),
    );
  },
  { immediate: true },
);

function showUnbannedNotice() {
  if (disabledModal && disabledModalTemporary) {
    disabledModal.close();
  }
  localeToast.success(translate("auth.disabledNotice.unbannedToast"), {
    duration: 4000,
  });
}

watch(
  () => [
    route.meta.moduleId,
    route.meta.moduleId
      ? siteConfig.isModuleEnabled(route.meta.moduleId)
      : true,
    auth.state.isAdmin,
    auth.state.checking,
    auth.state.status,
  ],
  ([moduleId, enabled, isAdmin, checking, status]) => {
    if (
      import.meta.env.SSR ||
      !moduleId ||
      enabled ||
      isAdmin ||
      checking ||
      status === "unknown"
    ) {
      return;
    }
    siteConfig.notifyModuleMaintenance(moduleId, route.fullPath);
    void router.replace({
      name: route.meta.navName === "games" ? "games" : "tools",
    });
  },
);

const analyticsStore = useAnalyticsStore();
const announcementStore = useAnnouncementStore();
useAnnouncementLinks();
const {
  canReturnToSummary,
  overlayMode,
  selectedAnnouncement,
  summaryAnnouncements,
} = storeToRefs(announcementStore);

watch(
  () => !route.meta.adminLayout && Boolean(overlayMode.value),
  (shouldMount) => {
    if (shouldMount) noticeDialogMounted.value = true;
  },
  { immediate: true },
);

watch(
  () => !route.meta.adminLayout && cookieConsent.modalOpen,
  (shouldMount) => {
    if (shouldMount) cookieModalMounted.value = true;
  },
  { immediate: true },
);

let preferenceSync = null;
let activitySync = null;
let syncModulesLoading = false;
let unmounted = false;

async function startAccountSync() {
  if (unmounted) return;
  if (preferenceSync && activitySync) {
    preferenceSync.start();
    activitySync.start();
    return;
  }
  if (syncModulesLoading) return;
  syncModulesLoading = true;
  try {
    const [{ usePreferenceSyncStore }, { useActivitySyncStore }] =
      await Promise.all([
        import("@/features/account/preference-sync"),
        import("@/features/account/activity-sync"),
      ]);
    if (unmounted) return;
    preferenceSync = usePreferenceSyncStore();
    activitySync = useActivitySyncStore();
    preferenceSync.start();
    activitySync.start();
  } finally {
    syncModulesLoading = false;
  }
}

watch(
  () => [readyForMaintenanceModal.value, auth.state.authenticated],
  ([ready, authenticated]) => {
    if (!import.meta.env.SSR && ready && authenticated) {
      void startAccountSync();
    }
  },
  { immediate: true },
);

let stopAuth;
let stopAnalyticsRouteWatch = null;
let cancelBackgroundIdle = null;
let removeSearchOpenedListener = null;

function scheduleIdle(callback, timeout = 1500) {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(callback, { timeout });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(callback, 120);
  return () => window.clearTimeout(id);
}

const isPrerenderBot =
  typeof navigator !== "undefined" &&
  /HeadlessChrome|Prerender/i.test(navigator.userAgent);

if (!isPrerenderBot) useSiteUpdates();

onMounted(() => {
  void nextTick(() => completeHydrationBridge());
  stopAuth = auth.start(router, {
    onNotice: showAuthNotice,
    onUnbanned: showUnbannedNotice,
  });
  void siteConfig.load();

  const onSearchResultOpened = () => {
    searchHighlightNeeded.value = true;
  };
  document.addEventListener("global-search-result-opened", onSearchResultOpened, {
    once: true,
  });
  removeSearchOpenedListener = () =>
    document.removeEventListener(
      "global-search-result-opened",
      onSearchResultOpened,
    );

  if (isPrerenderBot) {
    if (typeof localStorage !== "undefined") {
      localStorage.clear();
    }
    return;
  }

  migrateStorage();

  void restoreLocale(GLOBAL_INFO)
    .catch(() => localeToast.error(translate("common.languageLoadFailed")))
    .finally(() => {
      readyForMaintenanceModal.value = true;
    });

  cancelBackgroundIdle = scheduleIdle(() => {
    if (unmounted) return;
    void announcementStore.fetchAnnouncements().then((announcements) => {
      if (
        !unmounted &&
        announcements &&
        !route.meta.adminLayout &&
        !route.params.announcementId
      ) {
        announcementStore.showImportantSummary();
      }
    });

    if (!route.meta.adminLayout) analyticsStore.startTracking();
    stopAnalyticsRouteWatch = watch(
      () => route.fullPath,
      () => {
        if (route.meta.adminLayout) {
          analyticsStore.stopTracking();
          return;
        }
        analyticsStore.startTracking();
        void analyticsStore.trackVisit();
      },
    );
  });
});

watch(
  () => auth.state.isAdmin,
  (isAdmin) => {
    if (isAdmin) void siteConfig.load({ force: true });
  },
);

onBeforeUnmount(() => {
  unmounted = true;
  cancelBackgroundIdle?.();
  removeSearchOpenedListener?.();
  stopAuth?.();
  stopAnalyticsRouteWatch?.();
  analyticsStore.stopTracking();
  preferenceSync?.stop();
  activitySync?.stop();
});
</script>
