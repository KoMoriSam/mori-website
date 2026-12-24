import { computed, ref } from "vue";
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

  const hasDecided = computed(
    () => Number(storage.value?.version) >= COOKIE_CONSENT_VERSION,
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

  return {
    ready,
    hasDecided,
    analyticsAllowed,
    updatedAt,
    modalOpen,
    savePreferences,
    acceptAll,
    acceptEssential,
    applyCloudPreference,
    openModal,
    closeModal,
  };
});
