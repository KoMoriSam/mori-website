<template>
  <div class="space-y-4 sm:space-y-6">
    <section
      class="space-y-2 sm:space-y-3"
      :aria-label="t('account.privacy.cookiesTitle')"
    >
      <h2
        class="text-base min-h-8 leading-8 font-semibold sm:text-lg sm:min-h-9 sm:leading-9"
      >
        {{ t("account.privacy.cookiesTitle") }}
      </h2>

      <ul class="list rounded-box border border-base-300 bg-base-100">
        <li class="list-row items-center">
          <div class="list-col-grow min-w-0">
            <div class="text-sm font-medium">
              {{ t("account.preferences.syncLabel") }}
            </div>
            <div class="mt-0.5 text-xs opacity-60">
              {{ t("account.preferences.syncDesc") }}
            </div>
          </div>
          <input
            type="checkbox"
            class="toggle toggle-primary shrink-0"
            :checked="preferenceSync.syncEnabled"
            :disabled="isRestricted"
            :aria-label="t('account.preferences.syncLabel')"
            @change="onToggleSync($event.target.checked)"
          />
        </li>

        <li class="list-row items-center">
          <div class="list-col-grow min-w-0">
            <div class="text-sm font-medium">
              {{ t("common.cookies.analyticsTitle") }}
            </div>
            <div class="mt-0.5 text-xs opacity-60">
              {{ t("common.cookies.analyticsDesc") }}
            </div>
          </div>
          <input
            type="checkbox"
            class="toggle toggle-primary shrink-0"
            :checked="consent.analyticsAllowed"
            :aria-label="t('common.cookies.analyticsTitle')"
            @change="onToggleAnalytics($event.target.checked)"
          />
        </li>

        <li
          class="list-row items-center max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:justify-between"
        >
          <div class="list-col-grow min-w-40 flex-1 text-sm font-medium">
            {{ t("account.privacy.legalTitle") }}
          </div>
          <div
            class="flex shrink-0 flex-wrap items-center gap-1.5 sm:gap-2 max-sm:ms-auto"
          >
            <RouterLink to="/privacy" class="btn btn-ghost btn-sm">
              {{ t("common.legal.privacy") }}
            </RouterLink>
            <RouterLink to="/terms" class="btn btn-ghost btn-sm">
              {{ t("common.legal.terms") }}
            </RouterLink>
          </div>
        </li>
      </ul>
    </section>

    <div class="divider my-1 sm:my-4"></div>

    <section
      class="space-y-2 sm:space-y-3"
      :aria-label="t('account.privacy.dataTitle')"
    >
      <h2
        class="text-base min-h-8 leading-8 font-semibold sm:text-lg sm:min-h-9 sm:leading-9"
      >
        {{ t("account.privacy.dataTitle") }}
      </h2>

      <input
        ref="backupInput"
        type="file"
        accept="application/json,.json"
        class="hidden"
        @change="onImportBackupFile"
      />

      <ul class="list rounded-box border border-base-300 bg-base-100">
        <li class="list-row items-center">
          <div class="list-col-grow min-w-0">
            <div class="text-sm font-medium">
              {{ t("account.privacy.exportTitle") }}
            </div>
            <div class="mt-0.5 text-xs opacity-60">
              {{ t("account.privacy.exportDesc") }}
            </div>
          </div>
          <button
            type="button"
            class="btn btn-sm shrink-0"
            :disabled="exporting"
            @click="emit('export')"
          >
            <span
              v-if="exporting"
              class="loading loading-spinner loading-xs"
              aria-hidden="true"
            ></span>
            <i
              v-else
              class="ri-download-2-line text-base"
              aria-hidden="true"
            ></i>
            {{ t("account.privacy.exportButton") }}
          </button>
        </li>

        <li
          class="list-row items-center max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:justify-between"
        >
          <div class="list-col-grow min-w-40 flex-1">
            <div class="text-sm font-medium">
              {{ t("account.privacy.readingBackup") }}
            </div>
            <div class="mt-0.5 text-xs opacity-60">
              {{ t("account.privacy.readingBackupDesc") }}
            </div>
          </div>
          <div
            class="flex shrink-0 flex-wrap items-center gap-1.5 sm:gap-2 max-sm:ms-auto"
          >
            <button
              type="button"
              class="btn btn-sm"
              @click="exportReadingBackup"
            >
              {{ t("account.privacy.exportBackup") }}
            </button>
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              @click="backupInput?.click()"
            >
              {{ t("account.privacy.importBackup") }}
            </button>
          </div>
        </li>

        <li v-if="privacyContactHref" class="list-row items-center">
          <div class="list-col-grow min-w-0">
            <div class="text-sm font-medium">
              {{ t("account.privacy.contactTitle") }}
            </div>
            <div class="mt-0.5 text-xs opacity-60">
              {{ t("account.privacy.contactDesc") }}
            </div>
          </div>
          <a :href="privacyContactHref" class="btn btn-ghost btn-sm shrink-0">
            <i class="ri-mail-line text-base" aria-hidden="true"></i>
            {{ t("account.privacy.contactButton") }}
          </a>
        </li>
      </ul>
    </section>

    <div class="divider my-1 sm:my-4"></div>

    <section
      class="space-y-2 sm:space-y-3"
      :aria-label="t('account.privacy.localDataTitle')"
    >
      <div
        class="flex min-h-8 flex-wrap items-center justify-between gap-2 sm:min-h-9"
      >
        <h2
          class="text-base min-h-8 leading-8 font-semibold sm:text-lg sm:min-h-9 sm:leading-9"
        >
          {{ t("account.privacy.localDataTitle") }}
        </h2>
        <button
          type="button"
          class="btn btn-ghost btn-sm text-error"
          :disabled="!hasAnyLocalData"
          @click="confirmClearAllOpen = true"
        >
          {{ t("account.privacy.clearAll") }}
        </button>
      </div>

      <ul class="list rounded-box border border-base-300 bg-base-100">
        <li class="list-row items-center">
          <div class="list-col-grow min-w-0">
            <div class="text-sm font-medium">
              {{ t("account.privacy.readingProgress") }}
            </div>
            <div class="mt-0.5 text-xs opacity-60">
              {{
                readingChaptersCount > 0
                  ? t("account.privacy.readingProgressCount", {
                      count: readingChaptersCount,
                    })
                  : t("account.privacy.emptyCache")
              }}
            </div>
          </div>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            :disabled="!hasReadingData"
            @click="clearReadingState"
          >
            {{ t("account.privacy.clear") }}
          </button>
        </li>

        <li class="list-row items-center">
          <div class="list-col-grow min-w-0">
            <div class="text-sm font-medium">
              {{ t("account.privacy.announcementReads") }}
            </div>
            <div class="mt-0.5 text-xs opacity-60">
              {{
                announcementReadCount > 0
                  ? t("account.privacy.announcementReadsCount", {
                      count: announcementReadCount,
                    })
                  : t("account.privacy.emptyCache")
              }}
            </div>
          </div>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            :disabled="announcementReadCount === 0"
            @click="clearAnnouncementReads"
          >
            {{ t("account.privacy.clear") }}
          </button>
        </li>

        <li class="list-row items-center">
          <div class="list-col-grow min-w-0">
            <div class="text-sm font-medium">
              {{ t("account.privacy.gameCache") }}
            </div>
            <div class="mt-0.5 text-xs opacity-60">
              {{
                gameCacheCount > 0
                  ? t("account.privacy.gameCacheCount", {
                      count: gameCacheCount,
                    })
                  : t("account.privacy.emptyCache")
              }}
            </div>
          </div>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            :disabled="gameCacheCount === 0"
            @click="clearGameCache"
          >
            {{ t("account.privacy.clear") }}
          </button>
        </li>

        <li class="list-row items-center">
          <div class="list-col-grow min-w-0">
            <div class="text-sm font-medium">
              {{ t("account.privacy.topBanner") }}
            </div>
            <div class="mt-0.5 text-xs opacity-60">
              {{
                t(
                  bannerDismissed
                    ? "account.privacy.topBannerHidden"
                    : "account.privacy.topBannerVisible",
                )
              }}
            </div>
          </div>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            :disabled="!bannerDismissed"
            @click="restoreTopBanner"
          >
            {{ t("account.privacy.restoreBanner") }}
          </button>
        </li>
      </ul>
    </section>

    <Modal
      :visible="confirmClearAllOpen"
      :title="t('account.privacy.clearAll')"
      :description="t('account.privacy.clearAllConfirm')"
      button-mode="confirm"
      :button-text="t('account.privacy.clearAll')"
      :cancel-text="t('common.modal.cancel')"
      :on-submit="clearAllLocalData"
      @close="confirmClearAllOpen = false"
    />
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import Modal from "@/ui/overlay/Modal.vue";
import { useHydratedStorage } from "@/core/composables/storage/useHydratedStorage";
import { useReaderSettingsStorage } from "@/core/composables/storage/useReaderSettingsStorage";
import { useReadingStateStorage } from "@/core/composables/storage/useReadingStateStorage";
import { useToast } from "@/core/composables/useToast";
import { useLocale } from "@/i18n";
import { useCookieConsentStore } from "@/core/stores/cookie-consent";
import { useSiteConfigStore } from "@/core/stores/site-config";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { usePreferenceSyncStore } from "@/features/account/preference-sync";
import { useActivitySyncStore } from "@/features/account/activity-sync";
import { buildSecurityPrivacyMailHref } from "@/core/utils/contact-mail";
import {
  READING_BACKUP_MAX_BYTES,
  createReadingBackupPayload,
  parseReadingBackupPayload,
} from "@/features/account/utils/reading-backup";
import { downloadBlob } from "@/core/utils/dom/download";

const GAME_CACHE_PREFIXES = ["mori:games:", "mori:avalon:notes:"];
const TOP_BANNER_DISMISSED_KEY = "mori:top-banner-dismissed";
const isGameCacheKey = (key) =>
  Boolean(key) && GAME_CACHE_PREFIXES.some((prefix) => key.startsWith(prefix));

defineProps({
  exporting: Boolean,
});
const emit = defineEmits(["export"]);

const { t } = useLocale();
const consent = useCookieConsentStore();
const siteConfig = useSiteConfigStore();
const auth = useMoriAuth();
const preferenceSync = usePreferenceSyncStore();
const activitySync = useActivitySyncStore();
const toast = useToast({ soft: true });
const isRestricted = computed(() => Boolean(auth.state.restriction));
const { READING_STATE } = useReadingStateStorage();
const { READER_SETTINGS } = useReaderSettingsStorage();
const { storage: announcementState } = useHydratedStorage(
  "ANNOUNCEMENT_STATE_V1",
  {
    readRevisions: {},
  },
);

const backupInput = ref(null);
const gameCacheCount = ref(0);
const bannerDismissed = ref(false);
const confirmClearAllOpen = ref(false);
const pageUrl = ref("https://komori.cc/account/privacy");

const privacyContactHref = computed(() =>
  buildSecurityPrivacyMailHref({
    recipient: siteConfig.emailAddress("security"),
    pageUrl: pageUrl.value,
    account: auth.state.profile,
    scope: "privacy",
    t,
  }),
);

function refreshLocalMeta() {
  try {
    let count = 0;
    for (let i = 0; i < window.localStorage.length; i++) {
      if (isGameCacheKey(window.localStorage.key(i))) count++;
    }
    for (let i = 0; i < window.sessionStorage.length; i++) {
      if (isGameCacheKey(window.sessionStorage.key(i))) count++;
    }
    gameCacheCount.value = count;
    bannerDismissed.value = Boolean(
      window.sessionStorage.getItem(TOP_BANNER_DISMISSED_KEY),
    );
  } catch {
    gameCacheCount.value = 0;
    bannerDismissed.value = false;
  }
}

onMounted(() => {
  pageUrl.value = window.location.href;
  refreshLocalMeta();
});

const readingChaptersCount = computed(() =>
  Array.isArray(READING_STATE.value?.READ_CHS)
    ? READING_STATE.value.READ_CHS.length
    : 0,
);
const hasReadingData = computed(
  () => Object.keys(READING_STATE.value || {}).length > 0,
);
const announcementReadCount = computed(
  () => Object.keys(announcementState.value?.readRevisions || {}).length,
);
const hasAnyLocalData = computed(
  () =>
    hasReadingData.value ||
    announcementReadCount.value > 0 ||
    gameCacheCount.value > 0 ||
    bannerDismissed.value,
);

function onToggleSync(enabled) {
  preferenceSync.setSyncEnabled(enabled);
  toast.success(t("account.saved"));
}

function onToggleAnalytics(enabled) {
  consent.savePreferences({ analytics: enabled });
  toast.success(t("account.saved"));
}

function exportReadingBackup() {
  const payload = createReadingBackupPayload(
    READING_STATE.value,
    READER_SETTINGS.value,
  );
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const dateStamp = new Date().toISOString().slice(0, 10);
  downloadBlob(blob, `mori-reading-backup-${dateStamp}.json`);
  toast.success(t("account.privacy.backupExported"));
}

async function onImportBackupFile(event) {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  if (file.size > READING_BACKUP_MAX_BYTES) {
    toast.error(t("account.privacy.backupInvalid"), { duration: 4000 });
    return;
  }
  const text = await file.text();
  const parsed = parseReadingBackupPayload(text);
  if (!parsed.ok) {
    toast.error(t("account.privacy.backupInvalid"), { duration: 4000 });
    return;
  }
  READING_STATE.value = parsed.readingState;
  READER_SETTINGS.value = parsed.readerSettings;
  activitySync.syncReadingFromLocal();
  toast.success(t("account.privacy.backupImported"));
}

function clearReadingState() {
  READING_STATE.value = {};
  activitySync.clearReading();
  toast.success(t("account.privacy.cleared"));
}

function clearAnnouncementReads() {
  announcementState.value = { readRevisions: {} };
  activitySync.clearAnnouncements();
  toast.success(t("account.privacy.cleared"));
}

function removeGameCacheKeys() {
  try {
    for (const store of [window.localStorage, window.sessionStorage]) {
      const keys = [];
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i);
        if (isGameCacheKey(key)) keys.push(key);
      }
      for (const key of keys) store.removeItem(key);
    }
  } catch {
    /* Storage unavailable. */
  }
}

function clearGameCache() {
  removeGameCacheKeys();
  activitySync.clearGames();
  refreshLocalMeta();
  toast.success(t("account.privacy.cleared"));
}

function restoreTopBanner() {
  try {
    window.sessionStorage.removeItem(TOP_BANNER_DISMISSED_KEY);
  } catch {
    /* Storage unavailable. */
  }
  refreshLocalMeta();
  toast.success(t("account.privacy.cleared"));
}

function clearAllLocalData() {
  READING_STATE.value = {};
  announcementState.value = { readRevisions: {} };
  removeGameCacheKeys();
  activitySync.clearReading();
  activitySync.clearAnnouncements();
  activitySync.clearGames();
  try {
    window.sessionStorage.removeItem(TOP_BANNER_DISMISSED_KEY);
  } catch {
    /* Storage unavailable. */
  }
  refreshLocalMeta();
  toast.success(t("account.privacy.clearedAll"));
}
</script>
