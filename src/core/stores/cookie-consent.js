import { computed, readonly, ref } from "vue";
import { defineStore } from "pinia";
import { useHydratedStorage } from "@/core/composables/storage/useHydratedStorage";

const COOKIE_CONSENT_STORAGE_KEY = "mori:cookie-consent";
const COOKIE_CONSENT_VERSION = 1;

export const useCookieConsentStore = defineStore("cookie-consent", () => {
  const { storage, ready } = useHydratedStorage(COOKIE_CONSENT_STORAGE_KEY, {
    version: 0,
    analytics: false,
    updatedAt: 0,
  });

  const modalOpen = ref(false);
  const devForceBanner = ref(false);

  const hasDecided = computed(
    () =>
      !(import.meta.env.DEV && devForceBanner.value) &&
      Number(storage.value?.version) >= COOKIE_CONSENT_VERSION,
  );
  const analyticsAllowed = computed(
    () => hasDecided.value && Boolean(storage.value?.analytics),
  );
  const updatedAt = computed(() =>
    hasDecided.value && Number.isFinite(storage.value?.updatedAt)
      ? storage.value.updatedAt
      : 0,
  );

  function savePreferences({ analytics }) {
    if (import.meta.env.DEV && devForceBanner.value) {
      devForceBanner.value = false;
      modalOpen.value = false;
      return;
    }
    storage.value = {
      version: COOKIE_CONSENT_VERSION,
      analytics: Boolean(analytics),
      updatedAt: Date.now(),
    };
    modalOpen.value = false;
  }

  function acceptAll() {
    savePreferences({ analytics: true });
  }

  function acceptEssential() {
    savePreferences({ analytics: false });
  }

  function applyCloudPreference(analytics) {
    if (import.meta.env.DEV && devForceBanner.value) return;
    storage.value = {
      version: COOKIE_CONSENT_VERSION,
      analytics: Boolean(analytics),
      updatedAt: Date.now(),
    };
  }

  function openModal() {
    modalOpen.value = true;
  }

  function closeModal() {
    modalOpen.value = false;
  }

  function setDevForceBanner(active) {
    if (!import.meta.env.DEV) return;
    devForceBanner.value = Boolean(active);
  }

  return {
    ready,
    hasDecided,
    analyticsAllowed,
    updatedAt,
    modalOpen,
    devForceBanner: readonly(devForceBanner),
    savePreferences,
    acceptAll,
    acceptEssential,
    applyCloudPreference,
    openModal,
    closeModal,
    setDevForceBanner,
  };
});
