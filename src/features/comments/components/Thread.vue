<template>
  <section
    ref="threadElement"
    class="comment-thread @container/comments flex min-h-0 w-full min-w-0 flex-col gap-4 font-sans"
    :class="{
      'flex-1 [--comment-editor-max-height:40dvh]': scrollMode === 'dialog',
      'lg:flex-1 lg:[--comment-editor-max-height:40dvh]':
        scrollMode === 'sidebar',
    }"
    :aria-busy="pending"
    :aria-label="t('comments.title')"
  >
    <div v-if="loaded || showPlaceholder" class="grid min-w-0 shrink-0 gap-6">
      <CommentsPlaceholder v-if="showPlaceholder" part="header" />
      <div
        v-if="loaded"
        class="flex flex-wrap items-center gap-2 border-b border-base-300 pb-3 text-sm"
      >
        <ReactionButtons
          placement="bottom"
          :groups="threadReactions"
          :disabled="
            busy || isRestricted || (permissions && !discussion?.viewerCanReact)
          "
          @react="react(null, $event)"
        />
        <button
          v-if="moriSession.isAdmin && discussion?.viewerCanLock"
          type="button"
          class="btn btn-xs rounded-full"
          :disabled="busy"
          @click="openModeration(discussion.locked ? 'unlock' : 'lock')"
        >
          <i
            :class="discussion.locked ? 'ri-lock-unlock-line' : 'ri-lock-line'"
            aria-hidden="true"
          ></i>
          {{
            t(
              discussion.locked
                ? "comments.moderation.unlock"
                : "comments.moderation.lock",
            )
          }}
        </button>
        <a
          v-if="discussionUrl"
          :href="discussionUrl"
          class="link link-hover ms-auto"
          target="_blank"
          rel="noopener noreferrer"
        >
          <i class="ri-github-fill" aria-hidden="true"></i>
          {{ t("comments.openGithub") }}
          <i class="ri-external-link-line" aria-hidden="true"></i>
        </a>
      </div>
      <div v-if="loaded || editorPosition === 'top'" class="grid min-w-0 gap-4">
        <div
          v-if="loaded"
          class="flex flex-wrap items-center justify-between gap-2 min-h-9"
        >
          <span
            class="flex flex-wrap items-center gap-x-2 text-sm font-semibold"
          >
            <span>{{
              t(
                "common.counts.comments",
                { count: number(commentCount) },
                commentCount,
              )
            }}</span>
            <span aria-hidden="true">·</span>
            <span>{{
              t("comments.replies", { count: number(replyCount) }, replyCount)
            }}</span>
            <span
              v-if="discussion?.locked"
              class="badge badge-sm badge-error badge-soft font-normal"
            >
              <i class="ri-lock-line" aria-hidden="true"></i>
              {{ t("comments.locked") }}
            </span>
          </span>
          <div v-if="discussion" class="flex flex-wrap items-center gap-2">
            <div
              class="tabs tabs-box tabs-sm"
              role="radiogroup"
              :aria-label="t('comments.sort.label')"
            >
              <input
                v-for="order in ['oldest', 'newest', 'top']"
                :key="order"
                v-model="sort"
                :name="sortGroup"
                :value="order"
                :aria-label="t('comments.sort.' + order)"
                :disabled="pending"
                type="radio"
                class="tab whitespace-nowrap"
              />
            </div>
          </div>
        </div>
        <div
          v-if="editorPosition === 'top'"
          ref="topEditorTarget"
          class="empty:hidden"
        ></div>
      </div>
    </div>
    <div
      v-if="error"
      role="alert"
      class="flex flex-wrap items-center gap-2 text-sm text-error"
    >
      <span>{{ t(error) }}</span>
      <button
        v-if="error === 'comments.reauthorize'"
        type="button"
        class="btn btn-sm"
        @click="auth.login({ reauthorize: true, hash: returnHash })"
      >
        {{ t("auth.login") }}
      </button>
      <button
        v-else
        type="button"
        class="btn btn-sm"
        :disabled="pending || busy"
        @click="retryRequest()"
      >
        {{ t("common.navigationStatus.retry") }}
      </button>
    </div>
    <component
      :is="scrollMode ? ScrollableContainer : 'div'"
      :class="{
        'flex-1': scrollMode === 'dialog',
        'lg:flex-1': scrollMode === 'sidebar',
      }"
    >
      <div
        class="grid min-h-0 grid-cols-1 content-start gap-6"
        :class="{
          'flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain pb-0.5 scrollbar-none':
            scrollMode === 'dialog',
          'lg:flex-1 lg:overflow-x-hidden lg:overflow-y-auto lg:overscroll-y-contain lg:pb-0.5 lg:scrollbar-none':
            scrollMode === 'sidebar',
        }"
      >
        <CommentsPlaceholder
          v-if="showPlaceholder"
          :authenticated="moriSession.authenticated"
          part="list"
        />
        <template v-if="loaded">
          <div class="flex min-w-0 flex-col gap-4">
            <p v-if="!comments.length" class="text-sm text-base-content/65">
              {{ t("comments.empty") }}
            </p>
            <div v-else class="flex min-w-0 flex-col gap-4">
              <CommentEntry
                v-for="comment in comments"
                :key="comment.id"
                :comment="comment"
                :can-reply="!discussion.locked && !isRestricted"
                :editing="editor.id === comment.id && editor.action === 'edit'"
                :replies-open="repliesOpen(comment)"
                @toggle-replies="toggleReplies(comment)"
                @reply="replyToComment(comment)"
                @quote="quoteReply(comment, comment)"
                @edit="startEditor('edit', comment)"
                @delete="remove(comment)"
                @react="react(comment.id, $event)"
              >
                <template
                  v-if="
                    !isRestricted &&
                    editor.id === comment.id &&
                    (editor.action !== 'reply' || moriSession.authenticated)
                  "
                  #editor
                >
                  <CommentEditor
                    :ref="(el) => setInlineEditorRef(comment.id, el)"
                    v-model="editor.body"
                    :github-attachment-url="comment.url"
                    :action="editor.action"
                    embedded
                    cancelable
                    @cancel="resetEditor"
                    @submit="submitEditor"
                  />
                </template>
                <template
                  v-if="
                    repliesOpen(comment) &&
                    (comment.replies?.totalCount ||
                      visibleReplies(comment).length)
                  "
                  #replies
                >
                  <div
                    class="ms-4 border-s border-base-300"
                    :aria-busy="replyRequests.has(comment.id)"
                  >
                    <CommentEntry
                      v-for="reply in visibleReplies(comment)"
                      :key="reply.id"
                      :comment="reply"
                      reply
                      :can-quote="
                        !discussion.locked &&
                        !comment.isMinimized &&
                        !isRestricted
                      "
                      :include-permissions="
                        comment.replies.includePermissions !== false
                      "
                      @quote="quoteReply(comment, reply)"
                      @edit="startEditor('edit', reply, comment.id)"
                      @delete="remove(reply)"
                      @react="react(reply.id, $event)"
                    >
                      <template
                        v-if="!isRestricted && editor.id === reply.id"
                        #editor
                      >
                        <CommentEditor
                          :ref="(el) => setInlineEditorRef(reply.id, el)"
                          v-model="editor.body"
                          :github-attachment-url="reply.url"
                          action="edit"
                          embedded
                          cancelable
                          @cancel="resetEditor"
                          @submit="submitEditor"
                        />
                      </template>
                    </CommentEntry>
                    <p
                      v-if="replyRequests.has(comment.id)"
                      role="status"
                      class="px-4 py-2 text-sm"
                    >
                      <span
                        class="loading loading-spinner loading-xs"
                        aria-hidden="true"
                      ></span>
                      {{ t("comments.loadingReplies") }}
                    </p>
                    <button
                      v-else-if="replyErrors.has(comment.id)"
                      type="button"
                      class="btn btn-ghost btn-xs mx-4 mb-2"
                      @click="loadReplies(comment)"
                    >
                      {{ t("common.navigationStatus.retry") }}
                      <i class="ri-refresh-line" aria-hidden="true"></i>
                    </button>
                    <button
                      v-else-if="hasMoreReplies(comment)"
                      type="button"
                      class="btn btn-ghost btn-xs mx-4 mb-2"
                      @click="loadReplies(comment)"
                    >
                      {{ t("comments.loadMoreReplies") }}
                      <i class="ri-arrow-down-s-line" aria-hidden="true"></i>
                    </button>
                  </div>
                </template>
              </CommentEntry>
            </div>
            <button
              v-if="nextCursor"
              type="button"
              class="btn btn-ghost btn-sm self-center"
              :disabled="pending"
              @click="load(nextCursor)"
            >
              {{ t("comments.loadMoreComments") }}
              <i class="ri-arrow-down-s-line" aria-hidden="true"></i>
            </button>
            <button
              v-if="editor.action !== 'post' && !hasEditorTarget"
              type="button"
              class="btn btn-ghost btn-sm"
              @click="resetEditor"
            >
              {{ t("comments.cancel") }}
            </button>
          </div>
        </template>
      </div>
    </component>
    <Teleport
      :to="topEditorTarget"
      :disabled="editorPosition !== 'top' || !topEditorTarget"
    >
      <AccountDisabledNotice
        v-if="loaded && !discussion?.locked && isRestricted"
        class="shrink-0"
        compact
        context="session"
        scope="comments"
        :disabled-at="moriSession.restriction.disabledAt"
        :disabled-until="moriSession.restriction.disabledUntil"
        :reason="moriSession.restriction.disabledReason"
      >
        <template v-if="appealHref" #actions>
          <a :href="appealHref" class="btn btn-sm">
            <i class="ri-mail-line text-base" aria-hidden="true"></i>
            {{ t("auth.disabledNotice.contactAction") }}
          </a>
        </template>
      </AccountDisabledNotice>
      <CommentEditor
        v-else-if="
          showPlaceholder ||
          (loaded && !discussion?.locked && editor.action === 'post')
        "
        v-model="editor.body"
        class="shrink-0"
        :loading="showPlaceholder"
        @submit="submitEditor"
      />
    </Teleport>
    <ModerationModal
      :action="moderation?.action ?? null"
      @confirm="submitModeration"
      @close="moderation = null"
    />
    <Modal
      :visible="Boolean(promptMode)"
      :title="t(promptCopy.title)"
      :description="t(promptCopy.description)"
      button-mode="confirm"
      :button-text="t(promptCopy.action)"
      :cancel-text="t('common.modal.cancel')"
      :on-submit="confirmGate"
      @close="promptMode = null"
    />
  </section>
</template>

<script setup>
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  provide,
  reactive,
  ref,
  useId,
  watch,
} from "vue";
import { useTimestamp } from "@vueuse/core";
import {
  defaultCommentSort,
  discussionAuthorLogins,
  initialReplyCount,
} from "@/../shared/discussions.js";
import ScrollableContainer from "@/ui/display/ScrollableContainer.vue";
import Modal from "@/ui/overlay/Modal.vue";
import CommentsPlaceholder from "./CommentsPlaceholder.vue";
import AccountDisabledNotice from "@/features/auth/components/AccountDisabledNotice.vue";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { useSiteConfigStore } from "@/core/stores/site-config";
import { buildAccountDisabledMailHref } from "@/core/utils/contact-mail";
import { useLocale } from "@/i18n";
import { useToast } from "@/core/composables/useToast";
import { useCommentCountsStore } from "@/features/comments/counts-store";
import { useRouter } from "vue-router";
import { githubDiscussionUrl } from "@/features/comments/utils/github-discussion-url";
import { MARKDOWN_RESOURCE_OVERRIDES } from "@/features/markdown/constants";
import { COMMENT_THREAD_CONTEXT } from "../composables/useCommentContext";
import CommentEntry from "./CommentEntry.vue";
import ReactionButtons from "./ReactionButtons.vue";
import ModerationModal from "./ModerationModal.vue";
import CommentEditor from "./CommentEditor.vue";

const props = defineProps({
  scope: { type: String, required: true },
  target: { type: String, required: true },
  scrollMode: String,
  compactEditor: Boolean,
  editorPosition: {
    type: String,
    default: "bottom",
    validator: (value) => ["top", "bottom"].includes(value),
  },
  preview: Object,
});
const returnHash = computed(() =>
  props.scope.endsWith("-paragraph") ? encodeURIComponent(props.target) : "",
);
const emit = defineEmits(["count"]);
const now = useTimestamp({ interval: 30_000 });
const authorLogin = computed(() =>
  props.scope.startsWith("article")
    ? discussionAuthorLogins.article
    : discussionAuthorLogins.novel,
);
const { t, number, date: formatDate } = useLocale();
const toast = useToast();
const siteConfig = useSiteConfigStore();
const preview = import.meta.env.DEV ? props.preview : null;
const auth = preview?.auth ?? useMoriAuth();
const moriSession = auth.state;
const isRestricted = computed(() =>
  Boolean(moriSession.authenticated && moriSession.restriction),
);
const appealHref = computed(() => {
  if (!isRestricted.value) return "";
  return buildAccountDisabledMailHref({
    recipient: siteConfig.emailAddress("feedback"),
    account: moriSession.profile,
    disabledAt: moriSession.restriction.disabledAt,
    disabledUntil: moriSession.restriction.disabledUntil,
    reason: moriSession.restriction.disabledReason,
    t,
    date: formatDate,
  });
});
const counts = useCommentCountsStore();
const pending = ref(true);
const loaded = ref(false);
const busy = ref(false);
const error = ref("");
const showPlaceholder = computed(
  () => pending.value && !loaded.value && !error.value,
);
const sort = ref(defaultCommentSort);
const sortGroup = useId();
const threadElement = ref(null);
const topEditorTarget = ref(null);
const discussion = ref(null);
const moderation = ref(null);
const router = useRouter();
const promptMode = ref(null);
const promptCopy = computed(() => {
  if (promptMode.value === "email")
    return {
      title: "comments.emailVerificationTitle",
      description: "comments.emailVerificationDescription",
      action: "auth.verifyEmailAction",
    };
  return promptMode.value === "reauthorize"
    ? {
        title: "comments.githubReauthorizeTitle",
        description: "comments.githubReauthorizeDesc",
        action: "comments.githubReauthorizeAction",
      }
    : {
        title: "comments.githubBindTitle",
        description: "comments.githubBindDesc",
        action: "comments.githubBindAction",
      };
});

function promptGate(mode) {
  saveDraft();
  promptMode.value = mode;
}

function requireCommentAccess() {
  if (!moriSession.authenticated) {
    auth.login({ hash: returnHash.value });
    return false;
  }
  if (moriSession.restriction) return false;
  if (moriSession.profile && !moriSession.profile.emailVerified) {
    promptGate("email");
    return false;
  }
  if (moriSession.profile && !moriSession.profile.githubLinked) {
    promptGate("link");
    return false;
  }
  return true;
}

function confirmGate() {
  const mode = promptMode.value;
  promptMode.value = null;
  if (mode === "email") {
    void router.push("/account/security");
  } else if (mode === "reauthorize") {
    auth.login({ reauthorize: true, hash: returnHash.value });
  } else {
    auth.linkProvider("github", { hash: returnHash.value });
  }
}
function openModeration(action, id) {
  if (!moriSession.isAdmin || busy.value) return;
  if (!requireCommentAccess()) return;
  moderation.value = { action, id };
}
async function submitModeration(reason) {
  const { action, id } = moderation.value;
  await mutate(action, { id, reason });
}
const discussionUrl = computed(() =>
  githubDiscussionUrl(discussion.value?.url),
);
const comments = ref([]);
const replyVisibility = reactive(new Map());
const replyLimits = reactive(new Map());
const postedReplies = reactive(new Map());
const replyRequests = reactive(new Map());
const replyErrors = reactive(new Set());
const privateAttachmentPreviews = computed(() => {
  const previews = new Map();
  const collect = (comment) => {
    for (const [url, preview] of Object.entries(
      comment.attachmentPreviews || {},
    ))
      previews.set(url, preview);
    for (const reply of comment.replies?.nodes || []) collect(reply);
  };
  for (const comment of comments.value) collect(comment);
  for (const replies of postedReplies.values())
    for (const reply of replies) collect(reply);
  return previews;
});
let refreshingAttachmentPreviews;
provide(MARKDOWN_RESOURCE_OVERRIDES, {
  get: (url) => privateAttachmentPreviews.value.get(url),
  refresh() {
    refreshingAttachmentPreviews ??= load().finally(() => {
      refreshingAttachmentPreviews = null;
    });
    return refreshingAttachmentPreviews;
  },
});
const count = ref(0);
const commentCount = ref(0);
const replyCount = ref(0);
const nextCursor = ref(null);
const permissions = ref(false);
const emptyEditor = () => ({ id: null, action: "post", body: "" });
const editor = ref(emptyEditor());
const draftKey = computed(() => `mori:comments:${props.scope}:${props.target}`);
const attachmentTarget = computed(() => ({
  scope: props.scope,
  target: props.target,
  editor: editor.value.id || editor.value.action,
  account: moriSession.profile?.id || moriSession.profile?.login || "",
}));
provide(COMMENT_THREAD_CONTEXT, {
  authorLogin,
  viewerLogin: computed(() => moriSession.profile?.login),
  now,
  loadHistory: loadEditHistory,
  historyRevision: computed(() => moriSession.revision),
  permissions,
  isAdmin: computed(() => moriSession.isAdmin),
  openModeration,
  authenticated: computed(() => Boolean(moriSession.authenticated)),
  busy,
  editorBusy: computed(() => Boolean(busy.value || moriSession.checking)),
  error,
  compactEditor: computed(() => Boolean(props.compactEditor)),
  returnHash,
  loginAction: auth.login,
  discussionUrl,
  attachmentTarget,
  prepareDiscussion: prepareAttachmentDiscussion,
  requireCommentAccess,
  promptEmailVerification: () => promptGate("email"),
});
const threadReactions = computed(() =>
  discussion.value?.reactionGroups?.map((group) => ({
    ...group,
    viewerHasReacted: permissions.value && group.viewerHasReacted,
  })),
);
const hasEditorTarget = computed(() =>
  comments.value.some(
    (item) =>
      item.id === editor.value.id ||
      (repliesOpen(item) &&
        (editor.value.parentId === item.id ||
          visibleReplies(item).some((reply) => reply.id === editor.value.id))),
  ),
);
let generation = 0;
let active = false;
let controller;
let submission;
let retryRequest;

function resetEditor() {
  editor.value = emptyEditor();
}

function readDraft() {
  try {
    const saved = preview
      ? preview.draft
      : JSON.parse(sessionStorage.getItem(draftKey.value));
    const draft = saved?.editor;
    if (
      draft &&
      ["post", "reply", "edit"].includes(draft.action) &&
      typeof draft.body === "string"
    ) {
      submission = saved.submission;
      editor.value = { ...emptyEditor(), ...draft };
    }
  } catch {
    /* Draft storage is optional. */
  }
}

function saveDraft() {
  if (!active) return;
  const draft = editor.value;
  if (preview) {
    preview.draft = draft.body ? { editor: { ...draft }, submission } : null;
    return;
  }
  try {
    if (draft.body)
      sessionStorage.setItem(
        draftKey.value,
        JSON.stringify({ editor: draft, submission }),
      );
    else sessionStorage.removeItem(draftKey.value);
  } catch {
    /* Draft storage is optional. */
  }
}
watch(editor, saveDraft, { deep: true, flush: "sync" });

async function request(parameters, options) {
  if (preview) return preview.request(parameters, options);
  const search = new URLSearchParams({
    scope: props.scope,
    target: props.target,
    ...parameters,
  });
  const response = await fetch("/api/comments?" + search, {
    cache: "no-store",
    ...options,
  });
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401) auth.invalidate();
    else if (response.status === 403 && result.error === "ACCOUNT_DISABLED")
      void auth.retry();
    if (result.error === "EMAIL_VERIFICATION_REQUIRED") promptGate("email");
    throw Object.assign(new Error(result.error), { status: response.status });
  }
  return result;
}

async function prepareAttachmentDiscussion() {
  if (discussionUrl.value) return discussionUrl.value;
  if (!requireCommentAccess()) return "";
  const result = await request(
    {},
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "discussion",
        requestId: crypto.randomUUID(),
      }),
    },
  );
  const url = githubDiscussionUrl(result.discussionUrl);
  if (!url) throw new Error("ATTACHMENT_DISCUSSION_UNAVAILABLE");
  void load();
  return url;
}

function loadEditHistory(id, cursor, signal) {
  return request({ history: id, ...(cursor && { cursor }) }, { signal });
}

function report(failure, retry = load) {
  retryRequest = retry;
  error.value =
    failure.message === "COMMENT_RANKING_TOO_LARGE"
      ? "comments.rankingTooLarge"
      : failure.message === "GITHUB_REAUTHORIZE"
        ? "comments.reauthorize"
        : failure.message === "COMMENT_ALREADY_SUBMITTED"
          ? "comments.duplicate"
          : failure.status === 403
            ? "comments.forbidden"
            : failure.status === 429
              ? "comments.rateLimited"
              : "comments.failed";
}

async function load(cursor) {
  if (!active || !props.target) {
    pending.value = false;
    return;
  }
  const id = ++generation;
  controller?.abort();
  controller = new AbortController();
  if (!cursor) cancelReplyRequests();
  pending.value = true;
  error.value = "";
  try {
    const result = await request(
      {
        sort: sort.value,
        ...(cursor && { cursor }),
        // Older drafts without a parent ID still need to find their reply.
        ...(editor.value.action === "edit" &&
        editor.value.parentId === undefined
          ? {}
          : { replyPreview: "1" }),
      },
      { signal: controller.signal },
    );
    if (id !== generation) return;
    const page = result.discussion?.comments;
    discussion.value = result.discussion;
    permissions.value = Boolean(result.includePermissions);
    const pageItems = page?.nodes || [];
    const existingIds = new Set(
      cursor ? comments.value.map(({ id }) => id) : [],
    );
    comments.value = cursor
      ? [
          ...comments.value,
          ...pageItems.filter(({ id }) => !existingIds.has(id)),
        ]
      : pageItems;
    for (const comment of pageItems) {
      if (
        editor.value.parentId === comment.id ||
        comment.replies?.nodes?.some((reply) => reply.id === editor.value.id)
      ) {
        replyVisibility.set(comment.id, true);
      }
    }
    for (const comment of comments.value) {
      if (!repliesOpen(comment) || !comment.replies?.totalCount) continue;
      const nodes = comment.replies.nodes || [];
      const limit = replyLimits.get(comment.id) || initialReplyCount;
      const editTarget =
        editor.value.parentId === comment.id ? editor.value.id : null;
      if (
        !nodes.length ||
        (comment.replies.pageInfo?.hasNextPage &&
          (nodes.length < limit ||
            (editTarget && !nodes.some(({ id }) => id === editTarget))))
      ) {
        void loadReplies(comment, { limit, editTarget });
      }
    }
    nextCursor.value =
      sort.value === "newest"
        ? page?.pageInfo.hasPreviousPage && page.pageInfo.startCursor
        : page?.pageInfo.hasNextPage && page.pageInfo.endCursor;
    count.value = result.count || 0;
    commentCount.value = result.commentCount ?? page?.totalCount ?? 0;
    replyCount.value =
      result.replyCount ?? Math.max(0, count.value - commentCount.value);
    loaded.value = true;
    emit("count", count.value);
  } catch (failure) {
    if (id !== generation) return;
    if (
      !loaded.value &&
      sort.value === "top" &&
      failure.message === "COMMENT_RANKING_TOO_LARGE"
    ) {
      sort.value = "oldest";
    } else {
      report(failure, () => load(cursor));
    }
  } finally {
    if (id === generation) pending.value = false;
  }
}

function cancelReplyRequests() {
  for (const request of replyRequests.values()) request.abort();
  replyRequests.clear();
  replyErrors.clear();
}

function repliesOpen(comment) {
  return replyVisibility.get(comment.id) ?? !comment.isMinimized;
}

function visibleReplies(comment) {
  const nodes = comment.replies?.nodes || [];
  const limit = replyLimits.get(comment.id) || initialReplyCount;
  const posted = new Map(
    (postedReplies.get(comment.id) || []).map((reply) => [reply.id, reply]),
  );
  const visible = nodes.filter(({ id }, index) => {
    const ownReply = posted.delete(id);
    return index < limit || id === editor.value.id || ownReply;
  });
  return [...visible, ...posted.values()];
}

function hasMoreReplies(comment) {
  return (
    comment.replies?.pageInfo?.hasNextPage ||
    comment.replies?.nodes?.length >
      (replyLimits.get(comment.id) || initialReplyCount)
  );
}

function toggleReplies(comment) {
  const open = !repliesOpen(comment);
  replyVisibility.set(comment.id, open);
  if (!open) return;
  const limit = replyLimits.get(comment.id) || initialReplyCount;
  if (
    !comment.replies?.nodes ||
    replyErrors.has(comment.id) ||
    (comment.replies.pageInfo?.hasNextPage &&
      comment.replies.nodes.length < limit)
  ) {
    void loadReplies(comment, { limit });
  }
}

async function loadReplies(comment, { limit, editTarget } = {}) {
  if (replyRequests.has(comment.id)) return;
  if (
    limit === undefined &&
    comment.replies?.nodes?.length >
      (replyLimits.get(comment.id) || initialReplyCount)
  ) {
    replyLimits.set(comment.id, comment.replies.nodes.length);
    return;
  }
  const controller = new AbortController();
  replyRequests.set(comment.id, controller);
  replyErrors.delete(comment.id);
  try {
    do {
      const cursor = comment.replies?.pageInfo?.endCursor;
      const { replies, includePermissions } = await request(
        { parent: comment.id, ...(cursor && { cursor }) },
        { signal: controller.signal },
      );
      if (controller.signal.aborted || !comments.value.includes(comment))
        return;
      const existing = comment.replies?.nodes || [];
      const seen = new Set(existing.map(({ id }) => id));
      comment.replies = {
        ...replies,
        totalCount: replies.totalCount ?? comment.replies?.totalCount,
        nodes: [
          ...existing,
          ...replies.nodes.filter(({ id }) => !seen.has(id)),
        ],
        includePermissions:
          comment.replies?.includePermissions !== false && includePermissions,
      };
      if (limit === undefined)
        replyLimits.set(comment.id, comment.replies.nodes.length);
      if (replies.pageInfo?.endCursor === cursor) break;
    } while (
      comment.replies.pageInfo?.hasNextPage &&
      (comment.replies.nodes.length < limit ||
        (editTarget &&
          !comment.replies.nodes.some(({ id }) => id === editTarget)))
    );
  } catch (failure) {
    if (!controller.signal.aborted) {
      replyErrors.add(comment.id);
      report(failure);
    }
  } finally {
    if (replyRequests.get(comment.id) === controller)
      replyRequests.delete(comment.id);
  }
}

const inlineEditors = new Map();

function setInlineEditorRef(id, instance) {
  if (instance) inlineEditors.set(id, instance);
  else inlineEditors.delete(id);
}

function focusInlineEditor({ toEnd = true } = {}) {
  void nextTick(() => {
    const activeEditor = inlineEditors.get(editor.value.id);
    if (activeEditor?.focus) {
      activeEditor.focus({ toEnd });
      return;
    }
    const fields = threadElement.value?.querySelectorAll(
      "[data-inline-comment-editor]:not([inert]) :is(input[type=text], textarea, [contenteditable='true'])",
    );
    if (fields)
      Array.from(fields)
        .find((field) => field.getClientRects().length)
        ?.focus();
  });
}

function replyToComment(comment) {
  if (busy.value || moriSession.checking) return;
  if (!requireCommentAccess()) return;
  startEditor("reply", comment);
}

function startEditor(action, comment, parentId = null) {
  if (action === "edit" && !requireCommentAccess()) return;
  if (editor.value.action === action && editor.value.id === comment.id) {
    focusInlineEditor({ toEnd: false });
    return;
  }
  editor.value = {
    action,
    id: comment.id,
    parentId,
    body: action === "edit" ? comment.body : "",
  };
  focusInlineEditor({ toEnd: true });
}

function quoteReply(parent, comment) {
  if (busy.value || moriSession.checking) return;
  const quote = comment.body
    .trim()
    .slice(0, 8000)
    .split(/\r?\n/u)
    .map((line) => `> ${line}`)
    .join("\n");
  const current =
    editor.value.action === "reply" && editor.value.id === parent.id
      ? editor.value.body
      : "";
  const body = current
    ? `${current.trimEnd()}\n\n${quote}\n\n`
    : `${quote}\n\n`;
  if (body.length > 10000) {
    toast.error(t("comments.quoteTooLong"));
    return;
  }
  editor.value = { action: "reply", id: parent.id, parentId: null, body };
  if (!requireCommentAccess()) return;
  focusInlineEditor();
}

async function mutate(action, options) {
  if (busy.value || moriSession.checking) return false;
  if (!requireCommentAccess()) return false;
  const revision = moriSession.revision;
  const signature = JSON.stringify([action, options]);
  // Each attempt to delete a specific comment can safely use a fresh request ID.
  if (action === "delete" || submission?.signature !== signature)
    submission = { signature, id: crypto.randomUUID() };
  saveDraft();
  busy.value = true;
  error.value = "";
  try {
    const result = await request(
      {},
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, requestId: submission.id, ...options }),
      },
    );
    submission = null;
    if (!active || revision !== moriSession.revision) return false;
    if (action === "minimize" || action === "unminimize") {
      for (const [parentId, replies] of postedReplies) {
        if (!replies.some(({ id }) => id === options.id)) continue;
        postedReplies.set(
          parentId,
          replies.filter(({ id }) => id !== options.id),
        );
        break;
      }
    } else if (action === "reply") {
      replyVisibility.set(options.id, true);
      if (result.reply?.id) {
        const previous = postedReplies.get(options.id) || [];
        postedReplies.set(options.id, [...previous, result.reply]);
      }
    } else if (action === "delete" || action === "edit") {
      for (const [parentId, replies] of postedReplies) {
        if (action === "delete" && parentId === options.id)
          postedReplies.delete(parentId);
        else if (replies.some(({ id }) => id === options.id)) {
          postedReplies.set(
            parentId,
            action === "delete"
              ? replies.filter(({ id }) => id !== options.id)
              : replies.map((reply) =>
                  reply.id === options.id
                    ? { ...reply, body: options.body }
                    : reply,
                ),
          );
        }
      }
    }
    if (result.count != null || result.delta) {
      const source =
        props.scope === "article" || props.scope === "article-paragraph"
          ? "article"
          : "novel";
      const contentId = props.scope.endsWith("-paragraph")
        ? props.target.replace(/-[1-9]\d*$/, "")
        : props.target;
      if (!preview && props.scope !== "book" && result.delta)
        counts.adjustContentCommentTotal(source, contentId, result.delta);
      count.value = result.count ?? Math.max(0, count.value + result.delta);
      emit("count", count.value);
    }
    void load();
    return true;
  } catch (failure) {
    if (failure.status && failure.status < 500 && failure.status !== 409)
      submission = null;
    if (
      failure.message === "GITHUB_REAUTHORIZE" ||
      failure.message === "GITHUB_NOT_LINKED"
    ) {
      submission = null;
    }
    saveDraft();
    if (active && revision === moriSession.revision) {
      if (failure.message === "GITHUB_NOT_LINKED") {
        promptGate("link");
      } else if (failure.message === "GITHUB_REAUTHORIZE") {
        promptGate("reauthorize");
      } else if (
        failure.message !== "EMAIL_VERIFICATION_REQUIRED" &&
        failure.message !== "ACCOUNT_DISABLED"
      ) {
        const retryDelete =
          action === "delete" &&
          (!failure.status || failure.status >= 500 || failure.status === 429);
        report(
          failure,
          retryDelete ? () => mutate(action, options) : undefined,
        );
      }
    }
    return false;
  } finally {
    busy.value = false;
  }
}

async function submitEditor(onSuccess) {
  const { action, id, body } = editor.value;
  if (await mutate(action, { id, body })) {
    onSuccess?.();
    resetEditor();
  }
}

function remove(comment) {
  if (!requireCommentAccess()) return;
  if (window.confirm(t("comments.confirmDelete")))
    void mutate("delete", { id: comment.id });
}

function react(id, reaction) {
  void mutate(reaction.viewerHasReacted ? "remove" : "add", {
    id,
    reaction: reaction.content,
  });
}

onMounted(() => {
  active = true;
  readDraft();
  if (!moriSession.checking) void load();
});
onBeforeUnmount(() => {
  active = false;
  generation++;
  controller?.abort();
  cancelReplyRequests();
});
watch(sort, () => void load());
watch(
  () => moriSession.revision,
  () => postedReplies.clear(),
);
watch(isRestricted, (restricted) => {
  if (restricted) {
    resetEditor();
    promptMode.value = null;
  }
});
watch(
  () => [moriSession.checking, moriSession.revision, preview?.revision],
  ([checking]) => {
    permissions.value = false;
    if (!checking) void load();
  },
);
</script>
