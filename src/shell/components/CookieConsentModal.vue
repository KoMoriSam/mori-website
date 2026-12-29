<template>
  <Modal
    :visible="consent.modalOpen"
    :title="t('common.cookies.modalTitle')"
    button-mode="close"
    scroll-content
    panel-class="max-w-lg"
    @close="consent.closeModal()"
  >
    <template #description>
      <ul class="list">
        <li class="list-row px-0 pt-0">
          <div class="list-col-grow min-w-0">
            <div class="text-sm font-semibold">
              {{ t("common.cookies.essentialTitle") }}
            </div>
            <div class="mt-0.5 text-xs opacity-65">
              {{ t("common.cookies.essentialDesc") }}
            </div>
          </div>
          <span class="badge badge-soft badge-sm shrink-0">
            {{ t("common.cookies.alwaysActive") }}
          </span>
        </li>

        <li class="list-row px-0">
          <div class="list-col-grow min-w-0">
            <div class="text-sm font-semibold">
              {{
                t(
                  canToggleCloudSync
                    ? "common.cookies.cloudSyncTitle"
                    : "common.cookies.functionalTitle",
                )
              }}
            </div>
            <div class="mt-0.5 text-xs opacity-65">
              {{ functionalDescription }}
            </div>
          </div>
          <input
            v-if="canToggleCloudSync"
            v-model="syncDraft"
            type="checkbox"
            class="toggle toggle-primary shrink-0"
            :aria-label="t('common.cookies.cloudSyncTitle')"
          />
          <span v-else class="badge badge-soft badge-sm shrink-0">
            {{ t("common.cookies.localOnlyBadge") }}
          </span>
        </li>

        <li class="list-row px-0">
          <div class="list-col-grow min-w-0">
            <div class="text-sm font-semibold">
              {{ t("common.cookies.analyticsTitle") }}
            </div>
            <div class="mt-0.5 text-xs opacity-65">
              {{ t("common.cookies.analyticsDesc") }}
            </div>
          </div>
          <input
            v-model="analyticsDraft"
            type="checkbox"
            class="toggle toggle-primary shrink-0"
            :aria-label="t('common.cookies.analyticsTitle')"
          />
        </li>

        <li class="list-row px-0 pb-0">
          <i18n-t
            keypath="common.cookies.policyHint"
            tag="p"
            class="text-xs leading-relaxed text-base-content/70"
          >
            <template #privacy>
              <RouterLink
                to="/privacy#cookies-storage"
                class="link link-primary link-hover"
                @click="consent.closeModal()"
              >
                {{ t("common.legal.privacy") }}
              </RouterLink>
            </template>
            <template #terms>
              <RouterLink
                to="/terms"
                class="link link-primary link-hover"
                @click="consent.closeModal()"
              >
                {{ t("common.legal.terms") }}
              </RouterLink>
            </template>
          </i18n-t>
        </li>
      </ul>
    </template>

    <template #actions>
      <button type="button" class="btn btn-ghost" @click="handleEssentialOnly">
        {{ t("common.cookies.essentialOnly") }}
      </button>
      <button type="button" class="btn" @click="handleSaveSelection">
        {{ t("common.cookies.saveSelection") }}
      </button>
      <button type="button" class="btn btn-primary" @click="handleAcceptAll">
        {{ t("common.cookies.acceptAll") }}
      </button>
    </template>
  </Modal>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import Modal from "@/ui/overlay/Modal.vue";
import { useLocale } from "@/i18n";
import { useCookieConsentStore } from "@/core/stores/cookie-consent";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { usePreferenceSyncStore } from "@/features/account/preference-sync";

const { t } = useLocale();
const consent = useCookieConsentStore();
const auth = useMoriAuth();
const preferenceSync = usePreferenceSyncStore();

const analyticsDraft = ref(false);
const syncDraft = ref(true);

const isDevBannerPreview = computed(
  () => import.meta.env.DEV && consent.devForceBanner,
);
const canToggleCloudSync = computed(
  () => auth.state.authenticated && !auth.state.restriction,
);
const isRestricted = computed(
  () => auth.state.authenticated && Boolean(auth.state.restriction),
);
const functionalDescription = computed(() => {
  if (canToggleCloudSync.value) return t("common.cookies.cloudSyncDesc");
  if (isRestricted.value) return t("common.cookies.functionalBaseDesc");
  return t("common.cookies.functionalDesc");
});

watch(
  () => consent.modalOpen,
  (open) => {
    if (!open) return;
    analyticsDraft.value = consent.analyticsAllowed;
    syncDraft.value = preferenceSync.syncEnabled;
  },
  { immediate: true },
);

function handleEssentialOnly() {
  if (!isDevBannerPreview.value && canToggleCloudSync.value) {
    preferenceSync.setSyncEnabled(false);
  }
  consent.acceptEssential();
}

function handleSaveSelection() {
  if (isDevBannerPreview.value || !canToggleCloudSync.value) {
    consent.savePreferences({ analytics: analyticsDraft.value });
    return;
  }
  if (!syncDraft.value) {
    preferenceSync.setSyncEnabled(false);
    consent.savePreferences({ analytics: analyticsDraft.value });
    return;
  }
  consent.savePreferences({ analytics: analyticsDraft.value });
  preferenceSync.setSyncEnabled(true);
}

function handleAcceptAll() {
  consent.acceptAll();
  if (!isDevBannerPreview.value && canToggleCloudSync.value) {
    preferenceSync.setSyncEnabled(true);
  }
}
</script>
