<template>
  <Modal :visible="Boolean(action)" :title="t('comments.moderation.' + (action ?? 'lock'))"
    button-mode="confirm" scroll-content :button-text="t('comments.moderation.confirm')"
    :cancel-text="t('common.modal.cancel')" :on-submit="submit" @close="emit('close')">
    <template #description>
      <form v-if="options.length" :id="formId" @submit.prevent="submit">
        <label class="grid gap-1">{{ t("comments.moderation.reason") }}
          <select
            v-model="reason"
            class="select w-full"
            :class="{ validator: action === 'minimize' }"
            :required="action === 'minimize'"
          >
            <option value="">{{ t(action === "minimize" ? "comments.moderation.chooseReason" : "comments.moderation.noReason") }}</option>
            <option v-for="option in options" :key="option" :value="option">
              {{ t(option === "TOO_HEATED" ? "comments.moderation.tooHeated" : "comments.minimizedReasons." + option.toLowerCase().replaceAll("_", "-")) }}
            </option>
          </select>
          <p v-if="action === 'minimize'" class="validator-hint hidden">
            {{ t("comments.moderation.chooseReason") }}
          </p>
        </label>
      </form>
      <p v-else>{{ t("comments.moderation.confirmAction") }}</p>
    </template>
    <template v-if="options.length" #actions>
      <button type="submit" :form="formId" class="btn btn-primary">{{ t("comments.moderation.confirm") }}</button>
      <button type="button" class="btn" @click="emit('close')">{{ t("common.modal.cancel") }}</button>
    </template>
  </Modal>
</template>

<script setup>
import { computed, ref, useId, watch } from "vue";
import Modal from "@/components/interaction/overlay/Modal.vue";
import { useLocale } from "@/i18n";
import { discussionLockReasons, discussionMinimizeReasons } from "../../../../shared/discussions.js";

const props = defineProps({ action: { type: String, default: null } });
const emit = defineEmits(["confirm", "close"]);
const { t } = useLocale();
const formId = `moderation-form-${useId()}`;
const reason = ref("");
watch(() => props.action, () => { reason.value = ""; });
const options = computed(() => props.action === "lock" ? discussionLockReasons
  : props.action === "minimize" ? discussionMinimizeReasons : []);
function submit() {
  emit("confirm", reason.value || undefined);
  emit("close");
}
</script>
