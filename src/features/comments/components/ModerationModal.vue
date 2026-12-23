<template>
  <Modal
    ref="modalRef"
    :visible="Boolean(action)"
    :title="t('comments.moderation.' + (displayedAction ?? 'lock'))"
    button-mode="confirm"
    scroll-content
    :button-text="t('comments.moderation.confirm')"
    :cancel-text="t('common.modal.cancel')"
    :on-submit="submitConfirm"
    @close="emit('close')"
  >
    <template #description>
      <form v-if="options.length" :id="formId" @submit.prevent="submitForm">
        <label class="grid gap-1">{{ t("comments.moderation.reason") }}
          <select
            v-model="reason"
            class="select w-full"
            :class="{ validator: displayedAction === 'minimize' }"
            :required="displayedAction === 'minimize'"
          >
            <option value="">{{ t(displayedAction === "minimize" ? "comments.moderation.chooseReason" : "comments.moderation.noReason") }}</option>
            <option v-for="option in options" :key="option" :value="option">
              {{ t(option === "TOO_HEATED" ? "comments.moderation.tooHeated" : "comments.minimizedReasons." + option.toLowerCase().replaceAll("_", "-")) }}
            </option>
          </select>
          <p v-if="displayedAction === 'minimize'" class="validator-hint hidden">
            {{ t("comments.moderation.chooseReason") }}
          </p>
        </label>
      </form>
      <p v-else>{{ t("comments.moderation.confirmAction") }}</p>
    </template>
    <template v-if="options.length" #actions>
      <button type="submit" :form="formId" class="btn btn-primary">{{ t("comments.moderation.confirm") }}</button>
      <button type="button" class="btn" @click="modalRef?.close()">{{ t("common.modal.cancel") }}</button>
    </template>
  </Modal>
</template>

<script setup>
import { computed, ref, useId, watch } from "vue";
import Modal from "@/ui/overlay/Modal.vue";
import { useLocale } from "@/i18n";
import { discussionLockReasons, discussionMinimizeReasons } from "../../../../shared/discussions.js";

const props = defineProps({ action: { type: String, default: null } });
const emit = defineEmits(["confirm", "close"]);
const { t } = useLocale();
const modalRef = ref(null);
const formId = `moderation-form-${useId()}`;
const displayedAction = ref(props.action);
const reason = ref("");
watch(
  () => props.action,
  (next) => {
    if (!next) return;
    displayedAction.value = next;
    reason.value = "";
  },
  { flush: "sync" },
);
const options = computed(() =>
  displayedAction.value === "lock"
    ? discussionLockReasons
    : displayedAction.value === "minimize"
      ? discussionMinimizeReasons
      : [],
);
function submitConfirm() {
  emit("confirm", reason.value || undefined);
}
function submitForm() {
  emit("confirm", reason.value || undefined);
  modalRef.value?.close();
}
</script>
