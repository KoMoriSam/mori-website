<template>
  <form
    class="min-w-0 text-sm"
    :class="[
      expanded ? 'flex min-h-0 flex-1 flex-col' : 'flex flex-col',
      !embedded &&
        !expanded &&
        'comment-surface card card-border border-base-300 bg-base-100 focus-within:border-primary',
      embedded ? 'border-t border-base-300' : '',
    ]"
    :data-inline-comment-editor="embedded || undefined"
    :inert="loading"
    :aria-hidden="loading || undefined"
    @submit.prevent="emit('submit')"
  >
    <MarkdownEditor
      ref="editorRef"
      v-model="body"
      variant="framed"
      :disabled="!isAuthenticated"
      :loading="loading"
      :max-length="10000"
      :placeholder="placeholder"
      :aria-label="fieldLabel"
      :layout="editorLayout"
      :render-options="renderOptions"
      @submit="handleSubmitShortcut"
    >
      <template #footer>
        <p v-if="expanded && error" role="alert" class="px-3 pb-2 text-error">
          {{ t(error) }}
        </p>
        <footer
          class="flex min-h-9 flex-wrap items-center justify-between gap-2 border-t border-base-300 p-(--comment-inset)"
          :class="!embedded && !expanded && 'comment-surface-bottom'"
        >
          <Tooltip
            content-class="max-w-[min(20rem,calc(100cqw-2rem))]"
            :text="t('comments.markdownHelp')"
            align="start"
            activation-class="@max-[22rem]/comments:tooltip"
          >
            <a
              href="https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax"
              target="_blank"
              rel="noopener noreferrer"
              :aria-label="t('comments.markdownHelp')"
              class="btn btn-ghost btn-sm inline-flex font-normal text-base-content/65 @max-[22rem]/comments:btn-square"
            >
              <i class="ri-markdown-line text-base" aria-hidden="true"></i>
              <span
                class="@max-[22rem]/comments:hidden"
                :class="{ 'skeleton skeleton-text': loading }"
                >{{ t("comments.markdownHelp") }}</span
              >
            </a>
          </Tooltip>
          <Tooltip
            v-if="hasAttachmentTarget && !loading"
            :text="t('comments.attachments')"
            activation-class="@max-[25rem]/comments:tooltip"
          >
            <ActionMenu
              :label="t('comments.attachments')"
              :groups="attachmentMenu"
              :disabled="!isAuthenticated || isBusy"
              align="center"
              preserve-selection
              trigger-class="btn btn-ghost btn-sm inline-flex font-normal text-base-content/65 @max-[25rem]/comments:btn-square"
              @select="emit('choose-attachment', $event)"
              @link-error="emit('attachment-link-error', $event)"
            >
              <template #trigger>
                <i class="ri-attachment-2 text-base" aria-hidden="true"></i>
                <span class="@max-[25rem]/comments:hidden">{{
                  t("comments.attachments")
                }}</span>
              </template>
            </ActionMenu>
          </Tooltip>
          <div class="ms-auto flex flex-wrap items-center justify-end gap-2">
            <Tooltip v-if="inlineOpen" :text="t('comments.collapseEditor')">
              <button
                type="button"
                class="btn btn-ghost btn-sm btn-square"
                :aria-label="t('comments.collapseEditor')"
                :disabled="isBusy"
                @click="emit('collapse')"
              >
                <i class="ri-fullscreen-exit-line" aria-hidden="true"></i>
              </button>
            </Tooltip>
            <button
              v-if="cancelable && !expanded"
              type="button"
              class="btn btn-ghost btn-sm"
              :disabled="isBusy"
              @click="emit('cancel')"
            >
              {{ t("comments.cancel") }}
            </button>
            <button
              v-if="isAuthenticated"
              type="submit"
              class="btn btn-primary btn-sm"
              :disabled="loading || isBusy || attachmentsPending || !body.trim()"
            >
              <span :class="{ 'skeleton skeleton-text': loading }">{{
                submitLabel
              }}</span>
            </button>
            <LoginButton
              v-else
              class="btn-sm"
              :class="{ 'skeleton skeleton-text': loading }"
              :disabled="isBusy"
              :return-hash="returnHash"
              :login-action="loginAction"
              :label="t('comments.loginToComment')"
            />
          </div>
        </footer>
      </template>
    </MarkdownEditor>
  </form>
</template>

<script setup>
import { computed, inject, ref } from "vue";
import LoginButton from "@/features/auth/components/LoginButton.vue";
import MarkdownEditor from "@/features/markdown/components/Editor.vue";
import ActionMenu from "@/ui/display/ActionMenu.vue";
import Tooltip from "@/ui/display/Tooltip.vue";
import { useLocale } from "@/i18n";
import { COMMENT_MARKDOWN } from "@/features/comments/utils/comment-markdown";
import { COMMENT_THREAD_CONTEXT } from "../composables/useCommentContext";

const body = defineModel({ type: String, required: true });
const props = defineProps({
  action: { type: String, default: "post" },
  attachmentMenu: { type: Array, default: () => [] },
  attachmentsPending: Boolean,
  cancelable: Boolean,
  embedded: Boolean,
  expanded: Boolean,
  inlineOpen: Boolean,
  loading: Boolean,
  authenticated: { type: Boolean, default: undefined },
});
const emit = defineEmits([
  "submit",
  "cancel",
  "collapse",
  "choose-attachment",
  "attachment-link-error",
]);

const threadContext = inject(COMMENT_THREAD_CONTEXT, null);
const isAuthenticated = computed(
  () => props.authenticated ?? Boolean(threadContext?.authenticated.value),
);
const isBusy = computed(() => Boolean(threadContext?.editorBusy.value));
const error = computed(() => threadContext?.error.value || "");
const returnHash = computed(() => threadContext?.returnHash.value || "");
const loginAction = computed(() => threadContext?.loginAction);
const hasAttachmentTarget = computed(() =>
  Boolean(threadContext?.attachmentTarget.value),
);

const editorRef = ref(null);
const { t } = useLocale();
const fieldLabel = computed(() => t(`comments.editor.${props.action}.label`));
const placeholder = computed(() =>
  t(`comments.editor.${props.action}.placeholder`),
);
const submitLabel = computed(() => t(`comments.editor.${props.action}.submit`));

const editorLayout = computed(() => ({
  topBarClass:
    !props.embedded && !props.expanded
      ? "comment-surface-top bg-base-200/50"
      : "",
  fillHeight: props.expanded,
  showCount: false,
  previewDisabled: !isAuthenticated.value,
  autofocus: props.expanded,
  maxHeight: props.expanded
    ? undefined
    : "var(--comment-editor-max-height, none)",
}));

const renderOptions = Object.freeze({
  mode: "custom",
  customMarkdown: COMMENT_MARKDOWN,
  scopeAnchors: true,
  proseSize: "sm",
});

function focusTextarea(options) {
  editorRef.value?.focus(options);
}

function getSelectionStart() {
  return editorRef.value?.getSelection().start ?? body.value.length;
}

function handleSubmitShortcut() {
  if (
    isAuthenticated.value &&
    !props.loading &&
    !isBusy.value &&
    !props.attachmentsPending &&
    body.value.trim()
  ) {
    emit("submit");
  }
}

defineExpose({
  focusTextarea,
  getSelectionStart,
});
</script>

<style scoped>
form {
  --comment-editor-bg: var(--color-base-100);
  --md-editor-surface: var(--comment-editor-bg);
  --md-editor-inset: var(--comment-inset);
}

form[data-inline-comment-editor] {
  --comment-editor-bg: var(--comment-reply-bg, var(--color-base-100));
}
</style>
