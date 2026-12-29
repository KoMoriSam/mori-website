<template>
  <Modal
    :visible="visible"
    :title="t(showSummary ? 'announcements.editor.summaryAndSettings' : 'announcements.editor.settings')"
    button-mode="close"
    panel-class="max-w-xl"
    scroll-content
    @close="emit('close')"
  >
    <template #description>
      <div class="space-y-4">
        <fieldset v-if="showSummary" class="fieldset">
          <legend class="fieldset-legend">
            {{ t("announcements.editor.fields.summary") }}
          </legend>
          <textarea
            ref="summaryInput"
            v-model="draft.summary"
            :aria-label="t('announcements.editor.fields.summary')"
            class="textarea validator field-sizing-content w-full"
            rows="2"
            required
            :disabled="busy"
            :maxlength="limits.summary"
            :placeholder="t('announcements.editor.announcementSummaryPlaceholder')"
          ></textarea>
          <p class="validator-hint hidden">{{ t("announcements.editor.requiredHint") }}</p>
        </fieldset>

        <SettingsFields
          v-model="draft"
          :item="item"
          :ends-before-start="endsBeforeStart"
          :action-invalid="actionInvalid"
          :show-id="showId"
        />
      </div>
    </template>
    <template #actions>
      <button type="button" class="btn btn-primary" @click="emit('close')">
        {{ t("announcements.editor.done") }}
      </button>
    </template>
  </Modal>
</template>

<script setup>
import { ref, watch } from "vue";
import { useLocale } from "@/i18n";
import Modal from "@/ui/overlay/Modal.vue";
import { ANNOUNCEMENT_TEXT_LIMITS as limits } from "../../../../shared/announcements.js";
import SettingsFields from "./SettingsFields.vue";

defineProps({
  visible: Boolean,
  item: Object,
  busy: Boolean,
  endsBeforeStart: Boolean,
  actionInvalid: Boolean,
  showSummary: Boolean,
  showId: Boolean,
});
const emit = defineEmits(["close"]);
const draft = defineModel({ type: Object, required: true });
const { t } = useLocale();
const summaryInput = ref(null);

watch(
  [() => draft.value.summary, () => t("announcements.editor.requiredHint")],
  ([summary, hint]) => {
    summaryInput.value?.setCustomValidity(
      summary && !summary.trim() ? hint : "",
    );
  },
  { flush: "post", immediate: true },
);
</script>
