<template>
  <Drawer
    :visible="visible"
    :title="t(item ? 'admin.edit' : 'admin.newAnnouncement')"
    :busy="busy"
    panel-class="max-w-3xl"
    :scroll-key="item?.id ?? 'new'"
    @close="emit('close')"
  >
    <form
      :id="formId"
      class="space-y-5"
      @submit.prevent="submit"
      @keydown="handleShortcut"
    >
      <div
        v-if="error"
        class="alert alert-error alert-soft sm:alert-horizontal"
        role="alert"
      >
        <i
          class="ri-error-warning-line shrink-0 text-lg"
          aria-hidden="true"
        ></i>
        <span class="min-w-0 flex-1">{{ error }}</span>
        <button
          class="btn btn-sm"
          type="button"
          :disabled="busy"
          @click="emit('reload')"
        >
          {{ t("admin.refresh") }}
        </button>
      </div>

      <fieldset :disabled="busy || !visible" class="space-y-4">
        <div class="grid gap-3 sm:grid-cols-2">
          <fieldset class="fieldset sm:col-span-2">
            <legend class="fieldset-legend">
              {{ t("admin.fields.title") }}
            </legend>
            <input
              v-model.trim="draft.title"
              class="input validator w-full"
              required
              :maxlength="limits.title"
              :placeholder="t('admin.announcementTitlePlaceholder')"
            />
            <p class="validator-hint hidden">{{ t("admin.requiredHint") }}</p>
          </fieldset>
          <fieldset class="fieldset">
            <legend class="fieldset-legend">
              {{ t("admin.fields.summary") }}
            </legend>
            <input
              v-model.trim="draft.summary"
              class="input validator w-full"
              required
              :maxlength="limits.summary"
              :placeholder="t('admin.announcementSummaryPlaceholder')"
            />
            <p class="validator-hint hidden">{{ t("admin.requiredHint") }}</p>
          </fieldset>
          <fieldset class="fieldset">
            <legend class="fieldset-legend">{{ t("admin.fields.id") }}</legend>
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
                :placeholder="t('admin.autoId')"
                :maxlength="limits.id"
              />
              <p class="validator-hint hidden">{{ announcementIdHint }}</p>
            </template>
          </fieldset>
        </div>

        <div class="grid gap-4 border-t border-base-300/70 pt-4 sm:grid-cols-2">
          <fieldset class="fieldset">
            <legend class="fieldset-legend">
              {{ t("admin.fields.tone") }}
            </legend>
            <div
              class="join w-full"
              role="radiogroup"
              :aria-label="t('admin.fields.tone')"
            >
              <button
                v-for="tone in ANNOUNCEMENT_TONES"
                :key="tone"
                type="button"
                role="radio"
                :aria-checked="draft.tone === tone"
                class="btn join-item flex-1"
                :class="
                  draft.tone === tone
                    ? toneActive[tone]
                    : 'btn-outline border-base-300'
                "
                @click="draft.tone = tone"
              >
                <i
                  :class="toneIcons[tone]"
                  class="text-base"
                  aria-hidden="true"
                ></i
                >{{ t("admin.tones." + tone) }}
              </button>
            </div>
          </fieldset>

          <fieldset class="fieldset">
            <legend class="fieldset-legend">
              {{ t("admin.fields.priority") }}
            </legend>
            <div
              class="join w-full"
              role="radiogroup"
              :aria-label="t('admin.fields.priority')"
            >
              <button
                v-for="priority in ANNOUNCEMENT_PRIORITIES"
                :key="priority"
                type="button"
                role="radio"
                :aria-checked="draft.priority === priority"
                class="btn join-item flex-1"
                :class="
                  draft.priority === priority
                    ? priority === 'important'
                      ? 'btn-warning'
                      : 'btn-neutral'
                    : 'btn-outline border-base-300'
                "
                @click="draft.priority = priority"
              >
                <i
                  :class="
                    priority === 'important'
                      ? 'ri-notification-badge-line'
                      : 'ri-file-list-line'
                  "
                  class="text-base"
                  aria-hidden="true"
                ></i>
                {{ t("admin.priorities." + priority) }}
              </button>
            </div>
          </fieldset>

          <fieldset class="fieldset">
            <legend class="fieldset-legend">
              {{ t("admin.fields.startsAt") }}
            </legend>
            <input
              v-model="draft.startsAt"
              type="datetime-local"
              step="60"
              class="input validator w-full"
              required
            />
            <p class="validator-hint hidden">{{ t("admin.requiredHint") }}</p>
          </fieldset>

          <fieldset class="fieldset">
            <legend
              class="fieldset-legend flex w-full items-center justify-between gap-2"
            >
              <span>{{ t("admin.fields.endsAt") }}</span>
              <span class="flex items-center gap-1 font-normal">
                <button
                  type="button"
                  class="btn btn-ghost btn-xs"
                  @click="applyDuration(0)"
                >
                  {{ t("admin.durationPermanent") }}
                </button>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs"
                  @click="applyDuration(7)"
                >
                  {{ t("admin.durationDays", { count: 7 }) }}
                </button>
                <button
                  type="button"
                  class="btn btn-ghost btn-xs"
                  @click="applyDuration(30)"
                >
                  {{ t("admin.durationDays", { count: 30 }) }}
                </button>
              </span>
            </legend>
            <input
              v-model="draft.endsAt"
              type="datetime-local"
              step="60"
              :min="draft.startsAt || undefined"
              :aria-invalid="endsBeforeStart ? 'true' : undefined"
              class="input validator w-full"
            />
            <p class="validator-hint hidden">{{ t("admin.endsAtHint") }}</p>
          </fieldset>

          <div
            class="flex flex-wrap items-center gap-x-6 gap-y-2 sm:col-span-2"
          >
            <label
              class="inline-flex cursor-pointer items-center gap-2 text-sm"
            >
              <input
                v-model="draft.pinned"
                type="checkbox"
                class="toggle toggle-primary"
              />{{ t("admin.pin") }}
            </label>
            <label
              v-if="item"
              class="inline-flex cursor-pointer items-center gap-2 text-sm"
            >
              <input
                v-model="bumpRevision"
                type="checkbox"
                class="toggle toggle-warning"
              />{{ t("admin.bump", { revision: item.revision }) }}
            </label>
          </div>
        </div>

        <div class="border-t border-base-300/70 pt-4">
          <div
            class="overflow-hidden rounded-box border border-base-300 bg-base-100 focus-within:border-primary"
          >
            <div
              class="flex flex-wrap items-center justify-between gap-2 min-h-9 border-b border-base-300 bg-base-200/45 px-2.5 py-2"
            >
              <div
                class="tabs tabs-box tabs-sm"
                role="tablist"
                :aria-label="t('admin.write')"
              >
                <button
                  type="button"
                  role="tab"
                  class="tab gap-1"
                  :class="{ 'tab-active font-medium': !preview }"
                  :aria-selected="!preview"
                  @click="preview = false"
                >
                  <i class="ri-edit-2-line" aria-hidden="true"></i
                  >{{ t("admin.write") }}
                </button>
                <button
                  type="button"
                  role="tab"
                  class="tab gap-1"
                  :class="{ 'tab-active font-medium': preview }"
                  :aria-selected="preview"
                  @click="preview = true"
                >
                  <i class="ri-eye-line" aria-hidden="true"></i
                  >{{ t("admin.preview") }}
                </button>
              </div>
              <MarkdownToolbar
                v-if="!preview"
                v-model="monospace"
                :disabled="busy"
                :exclude="['mention']"
                :label="toolbarLabel"
                class="min-w-0 flex-1 justify-end"
                @format="format"
              />
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                @click="notice = true"
              >
                <i class="ri-window-line text-sm" aria-hidden="true"></i
                >{{ t("admin.noticePreview") }}
              </button>
            </div>

            <div v-if="preview" class="min-h-64 px-3 py-2">
              <Renderer
                v-if="draft.body.trim()"
                :content="draft.body"
                content-id="announcement-editor"
                mode="standard"
                prose-size="sm"
                :manage-route-anchor="false"
                class="max-w-none"
              />
              <p v-else class="py-6 text-center text-sm text-base-content/55">
                {{ t("admin.emptyPreview") }}
              </p>
            </div>
            <textarea
              v-else
              ref="field"
              v-model="draft.body"
              :aria-label="t('admin.write')"
              :placeholder="t('admin.bodyPlaceholder')"
              :disabled="busy"
              class="textarea textarea-ghost min-h-64 w-full rounded-none border-0 focus:outline-none"
              :class="{ 'font-mono': monospace }"
              :maxlength="limits.body"
            />

            <div
              class="flex items-center justify-end border-t border-base-300 bg-base-200/45 px-3 py-1.5 text-xs text-base-content/60"
            >
              <span class="tabular-nums"
                >{{ draft.body.length }} / {{ limits.body }}</span
              >
            </div>
          </div>
        </div>
      </fieldset>
    </form>

    <template #footer>
      <div class="flex justify-end gap-2">
        <button
          type="button"
          class="btn btn-ghost"
          :disabled="busy"
          @click="emit('close')"
        >
          {{ t("admin.cancel") }}
        </button>
        <button
          type="submit"
          :form="formId"
          class="btn btn-primary"
          :disabled="busy || !draft.body.trim()"
        >
          {{ t("admin.save") }}
        </button>
      </div>
    </template>
  </Drawer>
  <NoticeDialog
    v-if="noticeMounted"
    :mode="notice ? 'detail' : ''"
    :selected-announcement="sample"
    @close="notice = false"
  />
</template>

<script setup>
import {
  computed,
  defineAsyncComponent,
  h,
  nextTick,
  ref,
  useId,
  watch,
} from "vue";
import MarkdownToolbar from "@/features/markdown/components/MarkdownToolbar.vue";
import { editMarkdown } from "@/features/markdown/utils/edit-markdown";
import { useLocale } from "@/i18n";
import {
  ANNOUNCEMENT_PRIORITIES,
  ANNOUNCEMENT_TEXT_LIMITS as limits,
  ANNOUNCEMENT_TONES,
} from "../../../../shared/announcements.js";
import Drawer from "./Drawer.vue";

const loadRenderer = () => import("@/features/markdown/components/Renderer.vue");
const PreviewLoading = {
  name: "AnnouncementPreviewLoading",
  setup() {
    return () =>
      h(
        "div",
        {
          class: "flex min-h-56 items-center justify-center",
          role: "status",
          "aria-busy": "true",
        },
        [
          h("span", {
            class: "loading loading-spinner loading-sm text-base-content/50",
            "aria-hidden": "true",
          }),
        ],
      );
  },
};
const Renderer = defineAsyncComponent({
  loader: loadRenderer,
  loadingComponent: PreviewLoading,
  delay: 120,
});
const NoticeDialog = defineAsyncComponent(
  () => import("@/features/announcements/components/NoticeDialog.vue"),
);
const props = defineProps({
  item: Object,
  visible: Boolean,
  busy: Boolean,
  error: String,
});
const emit = defineEmits(["close", "save", "reload"]);
const { t } = useLocale();
const formId = useId();
const toneIcons = {
  info: "ri-information-line",
  warning: "ri-alert-line",
  error: "ri-error-warning-line",
};
const toneActive = {
  info: "btn-info",
  warning: "btn-warning",
  error: "btn-error",
};
const shortcuts = { b: "bold", i: "italic", e: "code", k: "link" };
const toolbarLabel = (action) => t("admin.toolbar." + action);

const localDate = (iso) => {
  if (!iso) return "";
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
};
const editDraft = (item) => ({
  id: item?.id ?? "",
  title: item?.title ?? "",
  summary: item?.summary ?? "",
  body: item?.body ?? "",
  tone: item?.tone ?? "info",
  priority: item?.priority ?? "normal",
  pinned: item?.pinned ?? false,
  startsAt: localDate(item?.startsAt ?? new Date().toISOString()),
  endsAt: localDate(item?.endsAt),
});
const draft = ref(editDraft(props.item));
const field = ref(null);
const bumpRevision = ref(false);
const monospace = ref(false);
const preview = ref(false);
const notice = ref(false);
const noticeMounted = ref(false);
watch(notice, (open) => {
  if (open) noticeMounted.value = true;
});
const announcementIdHint = computed(() => {
  const value = draft.value.id.trim();
  if (value === "backups" || value === "batch") {
    return t("admin.announcementIdUnavailableHint");
  }
  return t("admin.announcementIdFormatHint");
});
const endsBeforeStart = computed(() =>
  Boolean(
    draft.value.startsAt &&
    draft.value.endsAt &&
    Date.parse(draft.value.endsAt) <= Date.parse(draft.value.startsAt),
  ),
);
const sample = computed(() => ({
  ...draft.value,
  revision: props.item?.revision ?? 1,
  active: true,
  startsAt: draft.value.startsAt
    ? new Date(draft.value.startsAt).toISOString()
    : new Date().toISOString(),
  endsAt: draft.value.endsAt
    ? new Date(draft.value.endsAt).toISOString()
    : null,
}));

watch(
  () => [props.visible, props.item],
  ([visible, item]) => {
    if (!visible) return;
    void loadRenderer().catch((error) => {
      console.warn("公告预览渲染器预加载失败", error);
    });
    draft.value = editDraft(item);
    bumpRevision.value = false;
    preview.value = false;
    notice.value = false;
  },
);

function applyDuration(days) {
  if (!days) {
    draft.value.endsAt = "";
    return;
  }
  const base = draft.value.startsAt
    ? Date.parse(draft.value.startsAt)
    : Date.now();
  const origin = Number.isFinite(base) ? base : Date.now();
  draft.value.endsAt = localDate(
    new Date(origin + days * 86_400_000).toISOString(),
  );
}

function format(action) {
  const input = field.value;
  if (!input) return;
  const edit = editMarkdown(
    action,
    input.value,
    input.selectionStart,
    input.selectionEnd,
  );
  if (
    !edit ||
    input.value.length + edit.text.length - (edit.end - edit.start) >
      limits.body
  )
    return;
  input.setRangeText(edit.text, edit.start, edit.end);
  draft.value.body = input.value;
  input.focus();
  input.setSelectionRange(edit.selectionStart, edit.selectionEnd);
}

function handleShortcut(event) {
  if (
    props.busy ||
    (!event.ctrlKey && !event.metaKey) ||
    event.altKey ||
    event.isComposing
  )
    return;
  const key = event.key.toLowerCase();
  if (key === "p" && event.shiftKey) {
    event.preventDefault();
    preview.value = !preview.value;
    if (!preview.value) void nextTick(() => field.value?.focus());
  } else if (
    event.target === field.value &&
    !event.shiftKey &&
    shortcuts[key]
  ) {
    event.preventDefault();
    format(shortcuts[key]);
  }
}

function submit() {
  if (endsBeforeStart.value) return;
  const { revision, active, ...item } = sample.value;
  emit("save", item, bumpRevision.value);
}
</script>
