import { defineStore } from "pinia";
import { computed, nextTick, ref, watch } from "vue";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { useHydratedStorage } from "@/core/composables/storage/useHydratedStorage";
import { useToast } from "@/core/composables/useToast";
import { useLocale } from "@/i18n";
import { fetchJson } from "@/core/api/http";
import { useReaderStore } from "@/features/reader/store";
import { useCookieConsentStore } from "@/core/stores/cookie-consent";
import { useThemeStore } from "@/core/stores/theme";
import {
  LEGACY_NICKNAME_STORAGE_KEY,
  PROFILE_SOURCE_STORAGE_KEY,
} from "@/core/constants/storage-keys";
import { normalizeGameProfileSource } from "../../../shared/games/identity.js";
import { CLOUD_READER_FONTS } from "../../../shared/users.js";

const GAME_AUDIO_KEY = "games:audio-enabled";
const SYNC_ENABLED_STORAGE_KEY = "mori:preference-sync";
const UNICODE_IME_STORAGE_KEY = "mori:sinhala-unicode-ime";
const LEGACY_IME_STORAGE_KEY = "mori:sinhala-legacy-ime";
const IME_FUZZY_STORAGE_KEY = "mori:sinhala-ime-fuzzy";
const ADMIN_SIDEBAR_STORAGE_KEY = "mori:admin:sidebar-collapsed";
const VALID_IME_MODES = new Set(["off", "singlish", "wijesekara"]);
const SYNC_DELAY_MS = 700;

function normalizeImeMode(value, fallback) {
  if (value === true) return "wijesekara";
  if (value === false) return "off";
  return VALID_IME_MODES.has(value) ? value : fallback;
}

function normalizeTheme(theme, followSystem) {
  if (followSystem || theme === "default" || theme === "system") {
    return "system";
  }
  return theme;
}

function buildSignature(userId, preferences, localeCode) {
  return `${userId}:${JSON.stringify({ locale: localeCode || null, preferences: preferences ?? null })}`;
}

function hasPreferenceDiff(local, cloudPrefs, cloudLocale) {
  if (cloudLocale && cloudLocale !== local.locale) return true;
  if (!cloudPrefs) return false;
  if (cloudPrefs.theme !== undefined) {
    if (normalizeTheme(cloudPrefs.theme, cloudPrefs.followSystem) !== local.theme) {
      return true;
    }
  }
  if (
    cloudPrefs.followSystem !== undefined &&
    cloudPrefs.followSystem !== local.followSystem
  ) {
    return true;
  }
  if (
    cloudPrefs.commentMonospace !== undefined &&
    cloudPrefs.commentMonospace !== local.commentMonospace
  ) {
    return true;
  }
  if (
    cloudPrefs.gameAudio !== undefined &&
    cloudPrefs.gameAudio !== local.gameAudio
  ) {
    return true;
  }
  if (
    cloudPrefs.gameProfileSource !== undefined &&
    normalizeGameProfileSource(cloudPrefs.gameProfileSource, "account") !==
      local.gameProfileSource
  ) {
    return true;
  }
  if (
    typeof cloudPrefs.analyticsConsent === "boolean" &&
    typeof local.analyticsConsent === "boolean" &&
    cloudPrefs.analyticsConsent !== local.analyticsConsent
  ) {
    return true;
  }
  if (
    typeof cloudPrefs.adminSidebarCollapsed === "boolean" &&
    cloudPrefs.adminSidebarCollapsed !== local.adminSidebarCollapsed
  ) {
    return true;
  }
  if (cloudPrefs.sinhalaIme) {
    if (
      cloudPrefs.sinhalaIme.unicodeMode !== undefined &&
      cloudPrefs.sinhalaIme.unicodeMode !== local.sinhalaIme.unicodeMode
    ) {
      return true;
    }
    if (
      cloudPrefs.sinhalaIme.legacyMode !== undefined &&
      cloudPrefs.sinhalaIme.legacyMode !== local.sinhalaIme.legacyMode
    ) {
      return true;
    }
    if (
      typeof cloudPrefs.sinhalaIme.fuzzy === "boolean" &&
      cloudPrefs.sinhalaIme.fuzzy !== local.sinhalaIme.fuzzy
    ) {
      return true;
    }
  }
  if (cloudPrefs.reader) {
    if (
      cloudPrefs.reader.fontStyle !== undefined &&
      local.reader.fontStyle !== undefined &&
      cloudPrefs.reader.fontStyle !== local.reader.fontStyle
    ) {
      return true;
    }
    if (
      cloudPrefs.reader.fontSize !== undefined &&
      cloudPrefs.reader.fontSize !== local.reader.fontSize
    ) {
      return true;
    }
    if (
      cloudPrefs.reader.lineHeight !== undefined &&
      Number(cloudPrefs.reader.lineHeight.toFixed(2)) !== local.reader.lineHeight
    ) {
      return true;
    }
    if (
      cloudPrefs.reader.mobileReadingMode !== undefined &&
      cloudPrefs.reader.mobileReadingMode !== local.reader.mobileReadingMode
    ) {
      return true;
    }
  }
  return false;
}

export const usePreferenceSyncStore = defineStore("preference-sync", () => {
  const auth = useMoriAuth();
  const themes = useThemeStore();
  const readerStore = useReaderStore();
  const consent = useCookieConsentStore();
  const { t, locale, switchLocale } = useLocale();
  const toast = useToast({ soft: true });
  const { storage: commentMonospace } = useHydratedStorage(
    "mori:comments:monospace",
    false,
  );
  const { storage: sinhalaUnicodeIme } = useHydratedStorage(
    UNICODE_IME_STORAGE_KEY,
    "off",
  );
  const { storage: sinhalaLegacyIme } = useHydratedStorage(
    LEGACY_IME_STORAGE_KEY,
    "wijesekara",
  );
  const { storage: sinhalaImeFuzzy } = useHydratedStorage(
    IME_FUZZY_STORAGE_KEY,
    true,
  );
  const { storage: adminSidebarCollapsed } = useHydratedStorage(
    ADMIN_SIDEBAR_STORAGE_KEY,
    false,
  );
  const { storage: syncPreference, ready: syncPrefReady } = useHydratedStorage(
    SYNC_ENABLED_STORAGE_KEY,
    { enabled: true },
  );

  const syncEnabled = computed(() => syncPreference.value?.enabled !== false);
  const gameAudio = ref(true);
  const gameProfileSource = ref("account");
  const started = ref(false);
  const saving = ref(false);

  let applyingRemote = false;
  let readingGameStorage = false;
  let resolving = false;
  let syncTimer = 0;
  let reconciledUserId = "";
  let reconciledSignature = "";
  let latestCloudUserId = "";
  let hasLatestCloud = false;
  let latestCloudPrefs = null;
  let latestCloudLocale = null;
  let lastSeenAuthProfile = null;
  let conflictToast = null;

  function clearConflictToast() {
    if (!conflictToast) return;
    toast.remove(conflictToast.id, conflictToast.position);
    conflictToast = null;
  }

  function readGameStorage() {
    readingGameStorage = true;
    try {
      gameAudio.value = window.localStorage.getItem(GAME_AUDIO_KEY) !== "false";
      gameProfileSource.value = normalizeGameProfileSource(
        window.localStorage.getItem(PROFILE_SOURCE_STORAGE_KEY),
        "account",
      );
    } catch {
      gameAudio.value = true;
      gameProfileSource.value = "account";
    } finally {
      readingGameStorage = false;
    }
  }

  function writeGameStorage() {
    try {
      window.localStorage.setItem(GAME_AUDIO_KEY, String(gameAudio.value));
      window.localStorage.setItem(
        PROFILE_SOURCE_STORAGE_KEY,
        gameProfileSource.value,
      );
      window.localStorage.removeItem(LEGACY_NICKNAME_STORAGE_KEY);
    } catch {
      /* Storage unavailable. */
    }
  }

  function readLocalSnapshot({ refreshGame = true } = {}) {
    if (refreshGame) readGameStorage();
    const followSystem = Boolean(themes.followSystem);
    const fontStyle = readerStore.styleConfigs.fontStyle;
    const rawSize = Number(readerStore.styleConfigs.fontSize);
    const rawLineHeight = Number(readerStore.styleConfigs.lineHeight);
    const reader = {
      ...(CLOUD_READER_FONTS.includes(fontStyle) ? { fontStyle } : {}),
      fontSize: Math.min(32, Math.max(16, Math.round(Number.isFinite(rawSize) ? rawSize : 18))),
      lineHeight: Math.min(
        3,
        Math.max(1, Number((Number.isFinite(rawLineHeight) ? rawLineHeight : 1.6).toFixed(2))),
      ),
      mobileReadingMode: readerStore.mobileReadingMode,
    };
    return {
      locale: locale.value,
      theme: normalizeTheme(themes.theme, followSystem),
      followSystem,
      commentMonospace: Boolean(commentMonospace.value),
      gameAudio: Boolean(gameAudio.value),
      gameProfileSource: gameProfileSource.value,
      analyticsConsent: consent.hasDecided
        ? Boolean(consent.analyticsAllowed)
        : null,
      adminSidebarCollapsed: Boolean(adminSidebarCollapsed.value),
      sinhalaIme: {
        unicodeMode: normalizeImeMode(sinhalaUnicodeIme.value, "off"),
        legacyMode: normalizeImeMode(sinhalaLegacyIme.value, "wijesekara"),
        fuzzy: sinhalaImeFuzzy.value !== false,
      },
      reader,
    };
  }

  function toCloudPayload(snapshot) {
    return {
      locale: snapshot.locale,
      profileMeta: {
        preferences: {
          theme: snapshot.theme,
          followSystem: snapshot.followSystem,
          commentMonospace: snapshot.commentMonospace,
          gameAudio: snapshot.gameAudio,
          gameProfileSource: snapshot.gameProfileSource,
          ...(typeof snapshot.analyticsConsent === "boolean"
            ? { analyticsConsent: snapshot.analyticsConsent }
            : {}),
          adminSidebarCollapsed: snapshot.adminSidebarCollapsed,
          sinhalaIme: { ...snapshot.sinhalaIme },
          reader: { ...snapshot.reader },
        },
      },
    };
  }

  async function applyToLocal(prefs, targetLocale) {
    applyingRemote = true;
    try {
      if (prefs) {
        if (
          prefs.followSystem === true ||
          prefs.theme === "system" ||
          prefs.theme === "default"
        ) {
          themes.followSystem = true;
        } else if (prefs.theme) {
          themes.setTheme(prefs.theme);
        } else if (prefs.followSystem === false) {
          themes.followSystem = false;
        }
        if (typeof prefs.commentMonospace === "boolean") {
          commentMonospace.value = prefs.commentMonospace;
        }
        if (typeof prefs.gameAudio === "boolean") {
          gameAudio.value = prefs.gameAudio;
        }
        if (prefs.gameProfileSource !== undefined) {
          const normalized = normalizeGameProfileSource(
            prefs.gameProfileSource,
            "",
          );
          if (normalized) gameProfileSource.value = normalized;
        }
        writeGameStorage();
        if (typeof prefs.analyticsConsent === "boolean") {
          consent.applyCloudPreference(prefs.analyticsConsent);
        }
        if (typeof prefs.adminSidebarCollapsed === "boolean") {
          adminSidebarCollapsed.value = prefs.adminSidebarCollapsed;
        }
        if (prefs.sinhalaIme) {
          if (prefs.sinhalaIme.unicodeMode !== undefined) {
            sinhalaUnicodeIme.value = prefs.sinhalaIme.unicodeMode;
          }
          if (prefs.sinhalaIme.legacyMode !== undefined) {
            sinhalaLegacyIme.value = prefs.sinhalaIme.legacyMode;
          }
          if (typeof prefs.sinhalaIme.fuzzy === "boolean") {
            sinhalaImeFuzzy.value = prefs.sinhalaIme.fuzzy;
          }
        }
        if (prefs.reader) {
          if (prefs.reader.fontStyle) {
            readerStore.setStyle("fontStyle", prefs.reader.fontStyle);
          }
          if (Number.isInteger(prefs.reader.fontSize)) {
            readerStore.setStyle("fontSize", prefs.reader.fontSize);
          }
          if (Number.isFinite(prefs.reader.lineHeight)) {
            readerStore.setStyle("lineHeight", prefs.reader.lineHeight);
          }
          if (prefs.reader.mobileReadingMode) {
            readerStore.setMobileReadingMode(prefs.reader.mobileReadingMode);
          }
        }
      }
      if (targetLocale && targetLocale !== locale.value) {
        try {
          await switchLocale(targetLocale);
        } catch {
          /* Keep current locale when language bundle cannot be loaded. */
        }
      }
    } finally {
      await nextTick();
      applyingRemote = false;
    }
  }

  async function persistToCloud(snapshot) {
    if (
      !auth.state.authenticated ||
      !auth.state.profile?.id ||
      auth.state.restriction
    ) {
      return false;
    }
    saving.value = true;
    try {
      const data = await fetchJson("/api/account/profile", {
        method: "PATCH",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toCloudPayload(snapshot)),
      });
      if (data?.user) {
        latestCloudUserId = data.user.id;
        hasLatestCloud = true;
        latestCloudPrefs = data.user.profileMeta?.preferences ?? null;
        latestCloudLocale = data.user.locale || null;
        reconciledUserId = data.user.id;
        reconciledSignature = buildSignature(
          data.user.id,
          latestCloudPrefs,
          latestCloudLocale,
        );
      }
      return true;
    } catch (failure) {
      if (
        failure?.status === 401 ||
        (failure?.status === 403 &&
          failure?.payload?.error === "ACCOUNT_DISABLED")
      ) {
        void auth.retry();
      }
      return false;
    } finally {
      saving.value = false;
    }
  }

  function showConflictToast(cloudPrefs, cloudLocale) {
    clearConflictToast();
    const handle = toast.info(t("common.preferencesSync.conflict"), {
      duration: 0,
      actions: [
        {
          label: t("common.preferencesSync.keepLocal"),
          onClick: async () => {
            if (resolving) return;
            resolving = true;
            window.clearTimeout(syncTimer);
            syncTimer = 0;
            try {
              const ok = await persistToCloud(readLocalSnapshot());
              if (conflictToast === handle) {
                conflictToast = null;
                if (ok) {
                  handle.success(t("common.preferencesSync.keptLocal"), {
                    actions: [],
                    duration: 3000,
                  });
                } else {
                  handle.error(t("common.preferencesSync.syncFailed"), {
                    actions: [],
                    duration: 4000,
                  });
                }
              }
            } finally {
              resolving = false;
            }
          },
        },
        {
          label: t("common.preferencesSync.useCloud"),
          onClick: async () => {
            if (resolving) return;
            resolving = true;
            window.clearTimeout(syncTimer);
            syncTimer = 0;
            try {
              await applyToLocal(cloudPrefs, cloudLocale);
              if (conflictToast === handle) {
                conflictToast = null;
                handle.success(t("common.preferencesSync.switchedToCloud"), {
                  actions: [],
                  duration: 3000,
                });
              }
            } finally {
              resolving = false;
            }
          },
        },
      ],
      onDismiss: () => {
        if (conflictToast === handle) conflictToast = null;
      },
    });
    conflictToast = handle;
  }

  async function reconcile(profile, { preferCachedCloud = false } = {}) {
    if (import.meta.env.DEV && auth.devOverrideActive.value) return;
    if (
      !started.value ||
      !syncPrefReady.value ||
      !consent.ready ||
      !syncEnabled.value ||
      !profile?.id ||
      auth.state.restriction
    ) {
      return;
    }
    if (saving.value || syncTimer || applyingRemote) return;

    const useCached =
      preferCachedCloud && hasLatestCloud && latestCloudUserId === profile.id;
    const cloudPrefs = useCached
      ? latestCloudPrefs
      : (profile.preferences ?? null);
    const cloudLocale = useCached
      ? latestCloudLocale
      : profile.locale || null;
    if (!useCached) {
      latestCloudUserId = profile.id;
      hasLatestCloud = true;
      latestCloudPrefs = cloudPrefs;
      latestCloudLocale = cloudLocale;
    }

    const signature = buildSignature(profile.id, cloudPrefs, cloudLocale);
    if (signature === reconciledSignature) return;
    reconciledSignature = signature;

    const local = readLocalSnapshot();
    reconciledUserId = profile.id;

    if (!cloudPrefs && !cloudLocale) {
      await persistToCloud(local);
      return;
    }

    if (
      local.analyticsConsent === null &&
      typeof cloudPrefs?.analyticsConsent === "boolean"
    ) {
      applyingRemote = true;
      try {
        consent.applyCloudPreference(cloudPrefs.analyticsConsent);
        local.analyticsConsent = cloudPrefs.analyticsConsent;
      } finally {
        await nextTick();
        applyingRemote = false;
      }
    }

    if (!hasPreferenceDiff(local, cloudPrefs, cloudLocale)) {
      const missingBackfill =
        (cloudPrefs?.analyticsConsent === undefined &&
          typeof local.analyticsConsent === "boolean") ||
        cloudPrefs?.adminSidebarCollapsed === undefined ||
        cloudPrefs?.sinhalaIme === undefined;
      if (missingBackfill) {
        await persistToCloud(local);
      }
      return;
    }

    showConflictToast(cloudPrefs, cloudLocale);
  }

  function scheduleCloudSync() {
    if (
      (import.meta.env.DEV && auth.devOverrideActive.value) ||
      !started.value ||
      !syncPrefReady.value ||
      !consent.ready ||
      !syncEnabled.value ||
      applyingRemote ||
      !auth.state.authenticated ||
      auth.state.restriction ||
      reconciledUserId !== auth.state.profile?.id
    ) {
      return;
    }
    clearConflictToast();
    window.clearTimeout(syncTimer);
    syncTimer = window.setTimeout(() => {
      syncTimer = 0;
      void persistToCloud(readLocalSnapshot({ refreshGame: false }));
    }, SYNC_DELAY_MS);
  }

  function setSyncEnabled(enabled) {
    const next = Boolean(enabled);
    if (next === syncEnabled.value) return;
    syncPreference.value = { enabled: next };
    if (!next) {
      window.clearTimeout(syncTimer);
      syncTimer = 0;
      clearConflictToast();
      reconciledUserId = "";
      reconciledSignature = "";
      return;
    }
    if (
      auth.state.authenticated &&
      auth.state.profile &&
      !auth.state.restriction
    ) {
      void reconcile(auth.state.profile, { preferCachedCloud: true });
    }
  }

  function refreshGamePreferences() {
    if (!started.value) return;
    readGameStorage();
    scheduleCloudSync();
  }

  function start() {
    if (started.value) return;
    readGameStorage();
    started.value = true;
    if (auth.state.authenticated && auth.state.profile) {
      void reconcile(auth.state.profile);
    }
  }

  function stop() {
    window.clearTimeout(syncTimer);
    syncTimer = 0;
    clearConflictToast();
    started.value = false;
  }

  watch(
    () => [
      started.value,
      syncPrefReady.value,
      consent.ready,
      syncEnabled.value,
      auth.state.authenticated,
      auth.state.profile,
      Boolean(auth.state.restriction),
    ],
    ([
      isStarted,
      isSyncReady,
      isConsentReady,
      isSyncEnabled,
      authenticated,
      profile,
      restricted,
    ]) => {
      if (import.meta.env.DEV && auth.devOverrideActive.value) return;
      if (!isStarted) return;
      if (!authenticated || !profile) {
        window.clearTimeout(syncTimer);
        syncTimer = 0;
        clearConflictToast();
        reconciledUserId = "";
        reconciledSignature = "";
        latestCloudUserId = "";
        hasLatestCloud = false;
        latestCloudPrefs = null;
        latestCloudLocale = null;
        lastSeenAuthProfile = null;
        return;
      }
      const profileUpdated = profile !== lastSeenAuthProfile;
      if (profileUpdated) lastSeenAuthProfile = profile;
      if (!isSyncReady || !isConsentReady) return;
      if (restricted || !isSyncEnabled) {
        window.clearTimeout(syncTimer);
        syncTimer = 0;
        clearConflictToast();
        reconciledUserId = "";
        reconciledSignature = "";
        return;
      }
      void reconcile(profile, { preferCachedCloud: !profileUpdated });
    },
  );

  watch(
    [gameAudio, gameProfileSource],
    () => {
      if (!started.value || applyingRemote || readingGameStorage) return;
      writeGameStorage();
      scheduleCloudSync();
    },
    { flush: "sync" },
  );

  watch(
    () => [
      locale.value,
      themes.theme,
      themes.followSystem,
      Boolean(commentMonospace.value),
      readerStore.styleConfigs.fontStyle,
      readerStore.styleConfigs.fontSize,
      readerStore.styleConfigs.lineHeight,
      readerStore.mobileReadingMode,
      consent.hasDecided,
      consent.analyticsAllowed,
      Boolean(adminSidebarCollapsed.value),
      sinhalaUnicodeIme.value,
      sinhalaLegacyIme.value,
      sinhalaImeFuzzy.value !== false,
    ],
    () => {
      scheduleCloudSync();
    },
  );

  return {
    commentMonospace,
    gameAudio,
    gameProfileSource,
    syncEnabled,
    saving,
    setSyncEnabled,
    start,
    stop,
    refreshGamePreferences,
  };
});
