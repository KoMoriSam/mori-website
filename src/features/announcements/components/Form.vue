<template>
  <form
    :id="formId"
    ref="formRef"
    class="min-w-0 space-y-5"
    @submit.prevent="submit"
    @keydown="handleShortcut"
  >
    <slot name="error" />
    <fieldset :disabled="busy" class="space-y-4">
      <div class="grid gap-3 sm:grid-cols-2">
        <fieldset class="fieldset sm:col-span-2">
          <legend class="fieldset-legend">
            {{ t("announcements.editor.fields.title") }}
          </legend>
          <textarea
            ref="titleInput"
            v-model="draft.title"
            data-announcement-editor
            :aria-label="t('announcements.editor.fields.title')"
            class="textarea validator field-sizing-content w-full"
            rows="1"
            required
            :maxlength="limits.title"
            :placeholder="t('announcements.editor.announcementTitlePlaceholder')"
            @input="onTitleInput"
            @keydown.enter.prevent
          ></textarea>
          <p class="validator-hint hidden">{{ t("announcements.editor.requiredHint") }}</p>
        </fieldset>
        <fieldset class="fieldset">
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
            :maxlength="limits.summary"
            :placeholder="t('announcements.editor.announcementSummaryPlaceholder')"
          ></textarea>
          <p class="validator-hint hidden">{{ t("announcements.editor.requiredHint") }}</p>
        </fieldset>
        <fieldset class="fieldset">
          <legend class="fieldset-legend">{{ t("announcements.editor.fields.id") }}</legend>
          <code
            v-if="item"
            class="flex min-h-10 items-center wrap-anywhere rounded-field bg-base-200/75 px-3 font-mono text-sm text-base-content"
            >{{ item.id }}</code
          >
          <template v-else>
            <input
              v-model.trim="draft.id"
              class="input validator w-full"
              pattern="(?!backups$)(?!batch$)(?!\.\.?$)[^\/\\]+"
              :placeholder="t('announcements.editor.autoId')"
              :maxlength="limits.id"
            />
            <p class="validator-hint hidden">{{ announcementIdHint }}</p>
          </template>
        </fieldset>
      </div>

      <div class="border-t border-base-300/70 pt-4">
        <SettingsFields
          v-model="draft"
          :item="item"
          :ends-before-start="validation.endsBeforeStart"
          :action-invalid="validation.actionInvalid"
        />
      </div>

      <div class="border-t border-base-300/70 pt-4">
        <MarkdownEditor
          v-model="draft.body"
          variant="boxed"
          :disabled="busy"
          :max-length="limits.body"
          :exclude="['mention']"
          :placeholder="t('announcements.editor.bodyPlaceholder')"
          :aria-label="t('announcements.editor.write')"
          :render-options="{
            mode: 'standard',
            proseSize: 'sm',
            contentId: 'announcement-editor',
          }"
          @save="requestSubmit"
          @cancel="emit('cancel')"
        >
          <template #toolbar-extra>
            <button
              type="button"
              class="btn btn-ghost btn-xs"
              @click="emit('preview', sample)"
            >
              <i class="ri-window-line text-sm" aria-hidden="true"></i
              >{{ t("announcements.editor.noticePreview") }}
            </button>
          </template>
        </MarkdownEditor>
      </div>
    </fieldset>
    <slot name="actions" />
  </form>
</template>

<script setup>
import { computed, nextTick, ref, watch } from "vue";
import { useLocale } from "@/i18n";
import MarkdownEditor from "@/features/markdown/components/Editor.vue";
import { ANNOUNCEMENT_TEXT_LIMITS as limits } from "../../../../shared/announcements.js";
import {
  announcementChanges,
  normalizeSingleLine,
  previewAnnouncementFromDraft,
  validateAnnouncementDraft,
} from "../utils/draft";
import SettingsFields from "./SettingsFields.vue";

const props = defineProps({
  item: Object,
  busy: Boolean,
  formId: String,
});
const emit = defineEmits(["save", "preview", "cancel"]);
const draft = defineModel({ type: Object, required: true });
const { t } = useLocale();

const formRef = ref(null);
const titleInput = ref(null);
const summaryInput = ref(null);

const validation = computed(() =>
  validateAnnouncementDraft(draft.value, { isNew: !props.item }),
);

const announcementIdHint = computed(() => {
  const value = draft.value.id.trim();
  if (value === "backups" || value === "batch") {
    return t("announcements.editor.announcementIdUnavailableHint");
  }
  return t("announcements.editor.announcementIdFormatHint");
});

const sample = computed(() =>
  previewAnnouncementFromDraft(draft.value, props.item),
);

watch(
  [() => draft.value.title, () => draft.value.summary, () => t("announcements.editor.requiredHint")],
  ([title, summary, hint]) => {
    titleInput.value?.setCustomValidity(
      title && !normalizeSingleLine(title).trim() ? hint : "",
    );
    summaryInput.value?.setCustomValidity(
      summary && !summary.trim() ? hint : "",
    );
  },
  { flush: "post", immediate: true },
);

function onTitleInput() {
  const normalized = normalizeSingleLine(draft.value.title);
  if (normalized !== draft.value.title) {
    draft.value.title = normalized;
  }
}

function requestSubmit() {
  if (props.busy) return;
  void nextTick(() => formRef.value?.requestSubmit());
}

function handleShortcut(event) {
  if (props.busy || event.isComposing) return;
  if (event.key === "Escape" && !event.ctrlKey && !event.metaKey && !event.altKey) {
    if (!document.querySelector("dialog[open]")) {
      event.preventDefault();
      emit("cancel");
    }
    return;
  }
  if ((!event.ctrlKey && !event.metaKey) || event.altKey) return;
  if (event.key.toLowerCase() === "s" && !event.shiftKey) {
    event.preventDefault();
    requestSubmit();
  }
}

function submit() {
  if (props.busy || !validation.value.valid) return;
  emit("save", announcementChanges(draft.value, props.item), draft.value.bumpRevision);
}
</script>
