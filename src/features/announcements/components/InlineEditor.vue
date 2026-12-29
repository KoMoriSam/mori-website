<template>
  <form
    :id="readonly ? undefined : formId"
    ref="formRef"
    class="min-w-0"
    @submit.prevent="submit"
    @keydown="handleShortcut"
  >
    <slot name="error" />

    <fieldset :disabled="busy" class="min-w-0">
      <!-- 详情页无感原位编辑：管理员阅读态常驻禁用格式栏，切入编辑时原地启用并切换至编辑器（0 跳动） -->
      <template v-if="mode === 'detail'">
        <MarkdownEditor
          ref="bodyEditor"
          v-model="bodyModel"
          variant="seamless"
          :disabled="busy"
          :max-length="limits.body"
          :exclude="['mention']"
          :placeholder="t('announcements.editor.bodyPlaceholder')"
          :aria-label="t('announcements.editor.write')"
          :layout="{ readonly }"
          :render-options="{
            mode: 'standard',
            contentId: 'announcement-editor',
          }"
          class="-mt-1 md:-mt-2"
          @save="requestSubmit"
          @cancel="emit('cancel')"
        >
          <template #toolbar-extra>
            <button
              type="button"
              class="btn btn-ghost btn-xs shrink-0 font-normal"
              :class="!readonly && hasModalSettingsError && 'text-error'"
              :disabled="readonly || busy"
              @click="openSettings"
            >
              <i class="ri-equalizer-line" aria-hidden="true"></i>
              <span>{{ t("announcements.editor.summaryAndSettings") }}</span>
            </button>
          </template>
          <template #readonly>
            <slot name="readonly" />
          </template>
        </MarkdownEditor>
      </template>

      <!-- 列表行无感原位编辑：编辑已有公告仅修改可见的标题、摘要和发布设置弹窗（0 高度跳动）；新建时下方附带正文编辑 -->
      <template v-else-if="draft">
        <div class="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <textarea
                ref="titleInput"
                v-model="draft.title"
                data-announcement-editor
                rows="1"
                required
                :maxlength="limits.title"
                :aria-label="t('announcements.editor.fields.title')"
                :placeholder="
                  t('announcements.editor.announcementTitlePlaceholder')
                "
                class="min-w-44 flex-1 resize-none border-0 -mb-px border-b border-dashed border-base-content/25 bg-transparent p-0 font-serif text-lg font-semibold text-base-content transition-colors field-sizing-content placeholder:text-base-content/40 hover:border-base-content/45 focus:border-solid focus:border-primary focus:outline-none"
                @input="onTitleInput"
                @keydown.enter.prevent
              ></textarea>
              <NoticeBadges
                :announcement="previewItem"
                read
                size="sm"
                hide-default-tone
              />
            </div>

            <textarea
              ref="summaryInput"
              v-model="draft.summary"
              rows="1"
              required
              :maxlength="limits.summary"
              :aria-label="t('announcements.editor.fields.summary')"
              :placeholder="
                t('announcements.editor.announcementSummaryPlaceholder')
              "
              class="mt-1 block w-full resize-none border-0 -mb-px border-b border-dashed border-base-content/20 bg-transparent p-0 text-sm leading-relaxed text-base-content/70 transition-colors field-sizing-content placeholder:text-base-content/40 hover:border-base-content/40 focus:border-solid focus:border-primary focus:outline-none"
            ></textarea>

            <div
              class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-base-content/55 sm:text-sm"
            >
              <span
                class="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5"
              >
                <span class="inline-flex items-center gap-1">
                  <i
                    :class="
                      previewItem.status === 'scheduled'
                        ? 'ri-time-line'
                        : 'ri-calendar-line'
                    "
                    aria-hidden="true"
                  ></i>
                  <time :datetime="previewItem.startsAt">
                    {{
                      formatAnnouncementDate(previewItem.startsAt, true, locale)
                    }}
                  </time>
                </span>
                <span
                  v-if="previewItem.endsAt"
                  class="inline-flex items-center gap-1"
                >
                  {{ t("common.modal.to") }}
                  <time :datetime="previewItem.endsAt">
                    {{
                      formatAnnouncementDate(previewItem.endsAt, true, locale)
                    }}
                  </time>
                </span>
              </span>

              <button
                type="button"
                class="link link-hover link-primary inline-flex items-center gap-1"
                :class="hasModalSettingsError && 'text-error'"
                @click="settingsOpen = true"
              >
                <i class="ri-equalizer-line" aria-hidden="true"></i>
                <span>{{ t("announcements.editor.settings") }}</span>
              </button>
            </div>
          </div>

          <div class="flex shrink-0 items-center gap-1.5">
            <slot name="row-actions" />
          </div>
        </div>

        <div v-if="!item" class="mt-3 border-t border-base-300/70 pt-2.5">
          <MarkdownEditor
            ref="bodyEditor"
            v-model="draft.body"
            variant="seamless"
            :disabled="busy"
            :max-length="limits.body"
            :exclude="['mention']"
            :placeholder="t('announcements.editor.bodyPlaceholder')"
            :aria-label="t('announcements.editor.write')"
            :layout="{ compact: true }"
            :render-options="{
              mode: 'standard',
              proseSize: 'sm',
              contentId: 'announcement-editor',
            }"
            @save="requestSubmit"
            @cancel="emit('cancel')"
          />
        </div>
      </template>
    </fieldset>

    <slot name="actions" />

    <SettingsModal
      v-if="draft"
      v-model="draft"
      :visible="settingsOpen"
      :item="item"
      :busy="busy"
      :ends-before-start="validation.endsBeforeStart"
      :action-invalid="validation.actionInvalid"
      :show-summary="mode === 'detail'"
      :show-id="!item"
      @close="settingsOpen = false"
    />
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
import { announcementToneKey, formatAnnouncementDate } from "../utils/format";
import SettingsModal from "./SettingsModal.vue";
import NoticeBadges from "./NoticeBadges.vue";

const props = defineProps({
  item: Object,
  busy: Boolean,
  readonly: Boolean,
  formId: String,
  mode: {
    type: String,
    default: "row",
    validator: (value) => value === "detail" || value === "row",
  },
});
const emit = defineEmits(["save", "cancel"]);
const draft = defineModel({ type: Object, default: null });
const { t, locale } = useLocale();

const formRef = ref(null);
const titleInput = ref(null);
const summaryInput = ref(null);
const bodyEditor = ref(null);
const settingsOpen = ref(false);

const bodyModel = computed({
  get: () =>
    props.readonly ? (props.item?.body ?? "") : (draft.value?.body ?? ""),
  set: (value) => {
    if (!props.readonly && draft.value) {
      draft.value.body = value;
    }
  },
});

const validation = computed(() =>
  validateAnnouncementDraft(draft.value, { isNew: !props.item }),
);

const hasModalSettingsError = computed(
  () =>
    Boolean(draft.value) &&
    (validation.value.endsBeforeStart ||
      validation.value.missingStartsAt ||
      validation.value.idInvalid ||
      validation.value.actionInvalid ||
      (props.mode === "detail" && !String(draft.value.summary ?? "").trim())),
);

const previewItem = computed(() =>
  draft.value
    ? previewAnnouncementFromDraft(draft.value, props.item)
    : (props.item ?? {}),
);

watch(
  [
    () => draft.value?.title,
    () => draft.value?.summary,
    () => t("announcements.editor.requiredHint"),
  ],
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
  if (!draft.value) return;
  const normalized = normalizeSingleLine(draft.value.title);
  if (normalized !== draft.value.title) {
    draft.value.title = normalized;
  }
}

function openSettings() {
  if (!draft.value || props.readonly) return;
  settingsOpen.value = true;
}

function requestSubmit() {
  if (props.busy || props.readonly || !draft.value) return;
  if (hasModalSettingsError.value) {
    settingsOpen.value = true;
    return;
  }
  void nextTick(() => formRef.value?.requestSubmit());
}

function handleShortcut(event) {
  if (props.busy || props.readonly || !draft.value || event.isComposing) return;
  if (
    event.key === "Escape" &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey
  ) {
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
  if (props.busy || props.readonly || !draft.value) return;
  if (hasModalSettingsError.value) {
    settingsOpen.value = true;
    return;
  }
  if (!validation.value.valid) return;
  emit(
    "save",
    announcementChanges(draft.value, props.item),
    draft.value.bumpRevision,
  );
}
</script>
