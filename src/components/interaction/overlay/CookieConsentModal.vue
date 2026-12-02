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
      <ul class="list rounded-box border border-base-300 bg-base-100">
        <li class="list-row">
          <div class="list-col-grow min-w-0">
            <div class="text-sm font-semibold">{{ t("common.cookies.essentialTitle") }}</div>
            <div class="mt-0.5 text-xs opacity-65">
              {{ t("common.cookies.essentialDesc") }}
            </div>
          </div>
          <span class="badge badge-soft badge-sm shrink-0 self-start">
            {{ t("common.cookies.alwaysActive") }}
          </span>
          <details class="collapse collapse-arrow list-col-wrap col-start-1 col-span-2 bg-base-200/50">
            <summary class="collapse-title text-xs font-medium opacity-75">
              {{ t("common.cookies.viewStorageList") }}
            </summary>
            <div class="collapse-content">
              <ul class="space-y-1 font-mono text-xs opacity-70">
                <li>__Host-mori-session · {{ t("common.cookies.items.session") }}</li>
                <li>__Host-mori-center · {{ t("common.cookies.items.center") }}</li>
                <li>__Host-mori-flow / __Host-mori-oauth · {{ t("common.cookies.items.oauthFlow") }}</li>
                <li>mori:cookie-consent · {{ t("common.cookies.items.consent") }}</li>
              </ul>
            </div>
          </details>
        </li>

        <li class="list-row">
          <div class="list-col-grow min-w-0">
            <div class="text-sm font-semibold">{{ t("common.cookies.functionalTitle") }}</div>
            <div class="mt-0.5 text-xs opacity-65">
              {{ t("common.cookies.functionalDesc") }}
            </div>
          </div>
          <span class="badge badge-soft badge-sm shrink-0 self-start">
            {{ t("common.cookies.localOnlyBadge") }}
          </span>
          <details class="collapse collapse-arrow list-col-wrap col-start-1 col-span-2 bg-base-200/50">
            <summary class="collapse-title text-xs font-medium opacity-75">
              {{ t("common.cookies.viewStorageList") }}
            </summary>
            <div class="collapse-content">
              <ul class="space-y-1 font-mono text-xs opacity-70">
                <li>GLOBAL_INFO · {{ t("common.cookies.items.globalInfo") }}</li>
                <li>READER_SETTINGS / READING_STATE · {{ t("common.cookies.items.reader") }}</li>
                <li>ANNOUNCEMENT_STATE_V1 · {{ t("common.cookies.items.announcements") }}</li>
                <li>mori:comments:monospace / games:* · {{ t("common.cookies.items.interaction") }}</li>
              </ul>
            </div>
          </details>
        </li>

        <li class="list-row">
          <div class="list-col-grow min-w-0">
            <div class="text-sm font-semibold">{{ t("common.cookies.analyticsTitle") }}</div>
            <div class="mt-0.5 text-xs opacity-65">
              {{ t("common.cookies.analyticsDesc") }}
            </div>
          </div>
          <input
            v-model="analyticsDraft"
            type="checkbox"
            class="toggle toggle-primary toggle-sm shrink-0 self-start"
            :aria-label="t('common.cookies.analyticsTitle')"
          />
          <details class="collapse collapse-arrow list-col-wrap col-start-1 col-span-2 bg-base-200/50">
            <summary class="collapse-title text-xs font-medium opacity-75">
              {{ t("common.cookies.viewStorageList") }}
            </summary>
            <div class="collapse-content">
              <ul class="space-y-1 font-mono text-xs opacity-70">
                <li>ANALYTICS_SESSION_V1 · {{ t("common.cookies.items.analytics") }}</li>
              </ul>
            </div>
          </details>
        </li>
      </ul>
    </template>

    <template #actions>
      <button
        type="button"
        class="btn btn-ghost"
        @click="consent.acceptEssential()"
      >
        {{ t("common.cookies.essentialOnly") }}
      </button>
      <button
        type="button"
        class="btn"
        @click="consent.savePreferences({ analytics: analyticsDraft })"
      >
        {{ t("common.cookies.saveSelection") }}
      </button>
      <button
        type="button"
        class="btn btn-primary"
        @click="consent.acceptAll()"
      >
        {{ t("common.cookies.acceptAll") }}
      </button>
    </template>
  </Modal>
</template>

<script setup>
import { ref, watch } from "vue";
import Modal from "@/components/interaction/overlay/Modal.vue";
import { useLocale } from "@/i18n";
import { useCookieConsentStore } from "@/stores/cookie-consent";

const { t } = useLocale();
const consent = useCookieConsentStore();
const analyticsDraft = ref(false);

watch(
  () => consent.modalOpen,
  (open) => {
    if (open) analyticsDraft.value = consent.analyticsAllowed;
  },
  { immediate: true },
);
</script>
