<template>
  <NavigationFeedback />
  <SiteBanner v-if="!route.meta.adminLayout" />
  <NavBar v-if="!route.meta.adminLayout" />
  <NoticeDialog
    v-if="!route.meta.adminLayout"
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
  <CookieConsentModal v-if="!route.meta.adminLayout" />
  <BackToTop v-if="!route.meta.hideToTop" />
</template>

<script setup>
import { h, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { loadImageManifest } from "@/utils/images/responsive-images";
import { useRoute, useRouter } from "vue-router";
import { storeToRefs } from "pinia";

import { useAuthNotice } from "@/composables/auth/useAuthNotice";
import { useSiteConfigStore } from "@/stores/site-config";
import { useMoriAuth } from "@/composables/auth/useMoriAuth";
import { TOOLS } from "@/constants/tools";
import { GAMES } from "@/games/catalog";
import NavBar from "@/components/layout/NavBar.vue";
import SiteBanner from "@/components/layout/SiteBanner.vue";
import CookieConsentBar from "@/components/interaction/overlay/CookieConsentBar.vue";
import CookieConsentModal from "@/components/interaction/overlay/CookieConsentModal.vue";
import NavigationFeedback from "@/components/feedback/NavigationFeedback.vue";
import NoticeDialog from "@/components/announcement/interaction/NoticeDialog.vue";
import BackToTop from "./components/interaction/navigation/BackToTop.vue";
import { useAnalyticsStore } from "@/stores/analytics";
import { useAnnouncementStore } from "@/stores/announcements";
import { usePreferenceSyncStore } from "@/stores/preference-sync";
import { useModal } from "@/composables/useModal";

import { useSearchResultHighlight } from "@/composables/useSearchResultHighlight";

import { useStorageMigration } from "@/composables/storage/useStorageMigration";
import { useLocale } from "@/i18n";
import { useSiteHead } from "@/composables/layout/useSiteHead";
import { useThemeTransition } from "@/composables/layout/useThemeTransition";
import { useGlobalStorage } from "@/composables/storage/useGlobalStorage";
import { useToast } from "@/composables/useToast";

const { t: translate, restoreLocale } = useLocale();
const { GLOBAL_INFO } = useGlobalStorage();
const localeToast = useToast();
const showAuthNotice = useAuthNotice();

const route = useRoute();
useThemeTransition();
useSiteHead();
const auth = useMoriAuth();
const siteConfig = useSiteConfigStore();
const router = useRouter();
const modal = useModal();
const readyForMaintenanceModal = ref(false);

function showMaintenanceModal({ moduleId, targetPath }) {
  const entry =
    GAMES.find((item) => item.id === moduleId) ||
    TOOLS.find((item) => item.name === moduleId);
  const name = entry ? translate(entry.titleKey) : moduleId;
  const notice =
    siteConfig.moduleNotice(moduleId) || translate("common.moduleUnavailable");
  const email = siteConfig.config.socials.email;
  const contactHref = email?.enabled && email.href ? `mailto:${email.href}` : "";
  const returnTo = targetPath || (entry?.to ?? (entry ? `/games/${entry.id}` : ""));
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
          h("i", { class: "ri-user-shared-line text-sm", "aria-hidden": "true" }),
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
    if (target) void nextTick(() => showMaintenanceModal(target));
  },
);

watch(
  () => [
    route.meta.moduleId,
    route.meta.moduleId ? siteConfig.isModuleEnabled(route.meta.moduleId) : true,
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
let stopAuth;
onMounted(() => {
  stopAuth = auth.start(router, { onNotice: showAuthNotice });
  void siteConfig.load();
});
watch(
  () => auth.state.isAdmin,
  (isAdmin) => {
    if (isAdmin) void siteConfig.load({ force: true });
  },
);
onBeforeUnmount(() => stopAuth?.());
const analyticsStore = useAnalyticsStore();
const announcementStore = useAnnouncementStore();
const preferenceSync = usePreferenceSyncStore();
const {
  canReturnToSummary,
  overlayMode,
  selectedAnnouncement,
  summaryAnnouncements,
} = storeToRefs(announcementStore);
let stopAnalyticsRouteWatch = null;
useSearchResultHighlight();

const isPrerenderBot =
  typeof navigator !== "undefined" &&
  /HeadlessChrome|Prerender/i.test(navigator.userAgent);

onMounted(() => {
  void loadImageManifest(import.meta.env.VITE_BLOG_RAW);
  void loadImageManifest(import.meta.env.VITE_NOVEL_RAW);
  if (isPrerenderBot) {
    if (typeof localStorage !== "undefined") {
      localStorage.clear();
    }

    return;
  }

  const { migrateStorage } = useStorageMigration();
  migrateStorage();

  void restoreLocale(GLOBAL_INFO)
    .catch(() => localeToast.error(translate("common.languageLoadFailed")))
    .finally(() => {
      readyForMaintenanceModal.value = true;
      preferenceSync.start();
    });

  void announcementStore.fetchAnnouncements().then((announcements) => {
    if (announcements && !route.meta.adminLayout) announcementStore.showImportantSummary();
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

onBeforeUnmount(() => {
  stopAnalyticsRouteWatch?.();
  analyticsStore.stopTracking();
  preferenceSync.stop();
});
</script>
