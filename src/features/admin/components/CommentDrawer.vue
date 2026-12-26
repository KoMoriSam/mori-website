<template>
  <Drawer
    :visible="visible"
    :title="discussion?.title || t('admin.latestComments')"
    panel-class="max-w-md"
    body-class="p-0"
    :scroll-key="discussion?.id ?? ''"
    @close="emit('close')"
  >
    <template v-if="discussion" #title>
      <div class="min-w-0 space-y-1.5">
        <h2 class="font-serif text-lg leading-snug font-bold wrap-anywhere">
          {{ discussion.title }}
        </h2>
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="badge badge-soft badge-sm">
            {{ t("admin.discussionTypes." + discussion.scope) }}
          </span>
          <span
            class="badge badge-soft badge-sm"
            :class="discussion.locked ? 'badge-warning' : 'badge-success'"
          >
            <i
              v-if="discussion.locked"
              class="ri-lock-line"
              aria-hidden="true"
            ></i>
            {{ t(discussion.locked ? "admin.locked" : "admin.discussionOpen") }}
          </span>
        </div>
      </div>
    </template>

    <template v-if="discussion" #header-actions>
      <Tooltip
        placement="bottom"
        :text="t('admin.commentDrawer.prevDiscussion')"
      >
        <button
          type="button"
          class="btn btn-ghost btn-square btn-sm"
          :disabled="!hasPrev"
          :aria-label="t('admin.commentDrawer.prevDiscussion')"
          @click="emit('step', -1)"
        >
          <i class="ri-arrow-up-s-line text-base" aria-hidden="true"></i>
        </button>
      </Tooltip>
      <Tooltip
        placement="bottom"
        :text="t('admin.commentDrawer.nextDiscussion')"
      >
        <button
          type="button"
          class="btn btn-ghost btn-square btn-sm"
          :disabled="!hasNext"
          :aria-label="t('admin.commentDrawer.nextDiscussion')"
          @click="emit('step', 1)"
        >
          <i class="ri-arrow-down-s-line text-base" aria-hidden="true"></i>
        </button>
      </Tooltip>
    </template>

    <template v-if="discussion" #header-details>
      <div class="mt-3 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2 min-h-9">
          <div
            class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-base-content/65"
          >
            <span class="tabular-nums">
              {{
                t("admin.commentDrawer.showingRecent", {
                  shown: discussion.comments.length,
                  total: discussion.commentCount,
                })
              }}
            </span>
            <a
              v-if="discussion.url"
              :href="discussion.url"
              target="_blank"
              rel="noopener noreferrer"
              class="link link-hover font-medium text-base-content/80"
            >
              {{ t("admin.openDiscussion") }}
              <i class="ri-external-link-line" aria-hidden="true"></i>
            </a>
          </div>
          <button
            type="button"
            class="btn btn-outline btn-sm border-base-300"
            :disabled="busy"
            @click="
              emit(
                'moderate',
                discussion,
                discussion.locked ? 'unlock' : 'lock',
              )
            "
          >
            <i
              :class="
                discussion.locked ? 'ri-lock-unlock-line' : 'ri-lock-line'
              "
              class="text-sm"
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
        </div>

        <div
          v-if="discussion.comments.length"
          class="tabs tabs-box tabs-sm w-fit"
          role="tablist"
          :aria-label="t('admin.latestComments')"
        >
          <button
            v-for="tab in filterTabs"
            :key="tab.id"
            type="button"
            role="tab"
            :aria-selected="filter === tab.id"
            class="tab gap-1.5"
            :class="{ 'tab-active font-medium': filter === tab.id }"
            @click="filter = tab.id"
          >
            {{ tab.label }}
            <span class="text-xs opacity-65 tabular-nums">{{
              tab.count
            }}</span>
          </button>
        </div>
      </div>
    </template>

    <template v-if="discussion">
      <p
        v-if="!discussion.comments.length"
        class="px-5 py-12 text-center text-sm text-base-content/60"
      >
        {{ t("admin.commentDrawer.noComments") }}
      </p>
      <p
        v-else-if="!visibleComments.length"
        class="px-5 py-12 text-center text-sm text-base-content/60"
      >
        {{ t("admin.commentDrawer.emptyFiltered") }}
      </p>
      <ul v-else class="divide-y divide-base-300/70">
        <li
          v-for="comment in visibleComments"
          :key="comment.id"
          class="space-y-2 px-5 py-3.5"
        >
          <div class="flex items-center gap-2.5">
            <Avatar
              :src="comment.avatarUrl"
              :name="comment.displayName || comment.author"
            />
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5">
                <span class="truncate text-sm font-semibold">{{
                  comment.displayName || `@${comment.author}`
                }}</span>
                <span
                  v-if="
                    comment.displayName &&
                    comment.displayName.toLowerCase() !==
                      comment.author.toLowerCase()
                  "
                  class="truncate font-mono text-xs text-base-content/55"
                >
                  @{{ comment.author }}
                </span>
                <i
                  v-if="hasAttachment(comment)"
                  class="ri-attachment-2 shrink-0 text-xs text-base-content/55"
                  :title="t('admin.commentDrawer.filterAttachments')"
                  aria-hidden="true"
                ></i>
              </div>
              <p class="text-xs text-base-content/60 tabular-nums">
                {{ formatDate(comment.createdAt) }}
              </p>
            </div>
            <button
              type="button"
              class="btn btn-ghost btn-xs shrink-0"
              :disabled="busy"
              @click="
                emit(
                  'moderate',
                  discussion,
                  comment.isMinimized ? 'unminimize' : 'minimize',
                  comment.id,
                )
              "
            >
              <i
                :class="comment.isMinimized ? 'ri-eye-line' : 'ri-eye-off-line'"
                class="text-xs"
                aria-hidden="true"
              ></i>
              {{
                t(
                  comment.isMinimized
                    ? "comments.moderation.unminimize"
                    : "comments.moderation.minimize",
                )
              }}
            </button>
          </div>

          <p
            v-if="comment.isMinimized"
            class="rounded-field bg-base-200/60 px-3 py-2 text-xs italic text-base-content/65"
          >
            {{ t("admin.minimizedComment") }}
            <span v-if="comment.minimizedReason"
              >({{ comment.minimizedReason }})</span
            >
          </p>
          <Renderer
            v-else-if="comment.body.trim()"
            :content="comment.body"
            mode="custom"
            :custom-markdown="COMMENT_MARKDOWN"
            scope-anchors
            prose-size="sm"
            :manage-route-anchor="false"
            class="admin-comment-prose max-w-none wrap-anywhere"
            dir="auto"
          />
          <p v-else class="text-xs text-base-content/50">—</p>
        </li>
      </ul>
    </template>
  </Drawer>
</template>

<script setup>
import { computed, defineAsyncComponent, h, ref, watch } from "vue";
import Avatar from "@/features/auth/components/Avatar.vue";
import Tooltip from "@/ui/display/Tooltip.vue";
import { useLocale } from "@/i18n";
import { COMMENT_MARKDOWN } from "@/features/comments/utils/comment-markdown";
import Drawer from "./Drawer.vue";

const loadRenderer = () => import("@/features/markdown/components/Renderer.vue");
const CommentBodyPlaceholder = {
  name: "CommentBodyPlaceholder",
  setup() {
    return () =>
      h(
        "div",
        {
          class: "space-y-2 py-1 motion-reduce:[&_.skeleton]:animate-none",
          role: "status",
          "aria-busy": "true",
        },
        [
          h("div", { class: "skeleton h-3.5 w-11/12" }),
          h("div", { class: "skeleton h-3.5 w-3/4" }),
        ],
      );
  },
};
const Renderer = defineAsyncComponent({
  loader: loadRenderer,
  loadingComponent: CommentBodyPlaceholder,
  delay: 0,
});
const ATTACHMENT_PATTERN =
  /!\[[^\]]*\]\([^)]+\)|<(?:img|video|audio)\b|https:\/\/github\.com\/user-attachments\/assets\/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}|\/api\/comments\/attachments\/local\/[\da-f-]{36}\//iu;

const props = defineProps({
  visible: Boolean,
  discussion: { type: Object, default: null },
  busy: Boolean,
  hasPrev: Boolean,
  hasNext: Boolean,
});
const emit = defineEmits(["close", "step", "moderate"]);

const { t, locale } = useLocale();
const filter = ref("all");

const formatDate = (value) =>
  new Intl.DateTimeFormat(locale.value, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
const hasAttachment = (comment) =>
  Boolean(
    !comment.isMinimized &&
    comment.body &&
    ATTACHMENT_PATTERN.test(comment.body),
  );

const filterTabs = computed(() => {
  const comments = props.discussion?.comments ?? [];
  return [
    { id: "all", label: t("admin.all"), count: comments.length },
    {
      id: "minimized",
      label: t("admin.commentDrawer.filterMinimized"),
      count: comments.filter((item) => item.isMinimized).length,
    },
    {
      id: "attachments",
      label: t("admin.commentDrawer.filterAttachments"),
      count: comments.filter(hasAttachment).length,
    },
  ];
});

const visibleComments = computed(() => {
  const comments = props.discussion?.comments ?? [];
  if (filter.value === "minimized")
    return comments.filter((item) => item.isMinimized);
  if (filter.value === "attachments") return comments.filter(hasAttachment);
  return comments;
});

watch(
  () => props.visible,
  (visible) => {
    if (!visible) return;
    void loadRenderer().catch((error) => {
      console.warn("评论渲染器预加载失败", error);
    });
  },
);

watch(
  () => props.discussion?.id,
  () => {
    filter.value = "all";
  },
);
</script>

<style scoped>
.admin-comment-prose :deep(> :first-child) {
  margin-top: 0;
}

.admin-comment-prose :deep(> :last-child) {
  margin-bottom: 0;
}

.admin-comment-prose :deep(p),
.admin-comment-prose :deep(ul),
.admin-comment-prose :deep(ol),
.admin-comment-prose :deep(blockquote),
.admin-comment-prose :deep(pre) {
  margin-block: 0.375rem;
}

.admin-comment-prose :deep(.markdown-figure) {
  margin-block: 0.5rem;
  width: fit-content;
  max-width: 100%;
}

.admin-comment-prose :deep(.markdown-figure img),
.admin-comment-prose :deep(.markdown-figure [data-content-image-sizer]),
.admin-comment-prose :deep(img) {
  max-height: 10rem;
  width: auto;
  max-width: 100%;
  border-radius: var(--radius-field);
  object-fit: cover;
}

.admin-comment-prose :deep(figcaption) {
  margin-top: 0.25rem;
  font-size: 0.75rem;
  text-align: start;
}

.admin-comment-prose :deep(video) {
  max-height: 12rem;
  border-radius: var(--radius-field);
}
</style>
