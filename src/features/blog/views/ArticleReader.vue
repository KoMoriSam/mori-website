<template>
  <ReadingLayout
    ref="readerRef"
    :toc="{ loading }"
    :aside="showReaderAside"
    :classes="readerLayoutClasses"
  >
    <!-- 文章内容 -->
    <Renderer
      layout="reading"
      v-if="article && (loading || content)"
      ref="scrollRef"
      :content="content"
      :lang="article.lang || article.sourceLocale || 'zh-CN'"
      :is-loading="loading"
      :show-loading="false"
      :header-data="headerData"
      :style-configs="styleConfigs"
      @render-ready="emit('ready', articleId)"
      @pointerdown.capture="handleArticlePointerDown"
      @pointermove.capture="handleArticlePointerMove"
      @pointerup.capture="handleArticlePointerUp"
      @pointercancel.capture="handleArticlePointerCancel"
      @contextmenu.capture="handleArticleContextMenu"
    >
      <template #before>
        <span
          :id="`article-title-${articleId}`"
          data-reader-top-anchor
          aria-hidden="true"
          class="pointer-events-none absolute top-0 left-0 size-0"
        ></span>
        <header
          id="blog-reading-start"
          class="not-prose font-sans relative mb-8 min-h-72 overflow-hidden rounded-lg bg-base-200 shadow-lg sm:min-h-80"
        >
          <template v-if="bannerUrl && !bannerFailed">
            <div
              v-if="!bannerLoaded"
              class="skeleton absolute inset-0 rounded-none"
            ></div>

            <img
              :key="bannerRenderKey"
              :ref="bindBannerRef"
              v-bind="bannerImageAttrs"
              :alt="article.title"
              loading="eager"
              decoding="async"
              draggable="false"
              class="absolute inset-0 size-full object-cover object-center transition-opacity duration-700 motion-reduce:transition-none"
              :class="bannerRevealed ? 'opacity-100' : 'opacity-0'"
            />

            <div
              class="absolute inset-0 bg-linear-to-t from-black/85 via-black/40 to-black/10 transition-opacity duration-700"
              :class="bannerLoaded ? 'opacity-100' : 'opacity-0'"
            ></div>
          </template>

          <CoverBackdrop v-else variant="hero" />

          <div
            class="relative flex min-h-72 flex-col p-5 sm:min-h-80 sm:p-8"
            :class="hasVisibleBanner ? 'text-white' : 'text-base-content'"
          >
            <div class="mb-6 flex items-start justify-between gap-3">
              <div
                class="flex min-h-8 min-w-0 flex-1 flex-wrap items-center gap-2"
              >
                <Tooltip
                  as="nav"
                  trigger-class=""
                  activation-class="tooltip"
                  class="tooltip-right"
                  :text="translate('blog.article.back')"
                >
                  <RouterLink
                    class="btn btn-sm btn-circle shrink-0"
                    :aria-label="translate('blog.article.back')"
                    :class="
                      hasVisibleBanner
                        ? 'border-white/20 bg-white/15 text-white backdrop-blur-sm'
                        : 'btn-primary btn-soft'
                    "
                    :to="listRoute"
                  >
                    <i class="ri-arrow-left-line"></i>
                  </RouterLink>
                </Tooltip>

                <span
                  v-for="tag in article.tags"
                  :key="tag"
                  data-pagefind-body
                  data-pagefind-filter="tag"
                  class="badge h-auto min-h-5 max-w-full whitespace-normal wrap-break-word text-left max-lg:badge-sm"
                  :class="
                    hasVisibleBanner
                      ? 'border-white/20 bg-white/15 text-white backdrop-blur-sm'
                      : 'badge-primary badge-soft'
                  "
                >
                  {{ tag }}
                </span>
              </div>
              <label v-if="articleLocales.length > 1" class="shrink-0">
                <span class="sr-only">{{
                  translate("blog.article.language")
                }}</span>
                <select
                  class="select select-sm w-auto max-w-36 shadow-sm backdrop-blur-sm [appearance:base-select] [--select-picker-inset:calc(var(--spacing)+var(--border))] [&::picker(select)]:[appearance:base-select] [&::picker(select)]:mt-1 [&::picker(select)]:border [&::picker(select)]:shadow-lg [&::picker(select)]:backdrop-blur-sm [&::picker(select)]:p-1"
                  :class="
                    hasVisibleBanner
                      ? `border-white/20 bg-white/15 text-white
         [&::picker(select)]:border-white/20
         [&::picker(select)]:bg-white/15
         [&::picker(select)]:text-white`
                      : `bg-base-100/90 text-base-content
         [&::picker(select)]:border-base-300
         [&::picker(select)]:bg-base-100/90
         [&::picker(select)]:text-base-content`
                  "
                  :value="article.lang"
                  :disabled="loading"
                  @change="emit('language', $event.target.value)"
                >
                  <option
                    v-for="lang in articleLocales"
                    :key="lang"
                    :value="lang"
                    :lang="lang"
                    class="[&::checkmark]:font-mono"
                  >
                    {{ languageNames[lang] }}
                  </option>
                </select>
              </label>
            </div>

            <div class="mt-auto">
              <h1
                :data-reader-heading-id="`article-title-${articleId}`"
                data-pagefind-body
                data-pagefind-meta="title"
                data-pagefind-weight="10"
                class="max-w-4xl text-balance font-serif text-3xl leading-tight font-black tracking-tight sm:text-4xl lg:text-5xl"
                :class="hasVisibleBanner ? 'drop-shadow-sm' : ''"
              >
                {{ article?.title }}
              </h1>

              <p
                v-if="article?.summary"
                data-pagefind-body
                data-pagefind-meta="summary"
                data-pagefind-weight="2"
                class="sr-only"
              >
                {{ article.summary }}
              </p>

              <span
                v-if="articleTagsText"
                data-pagefind-meta="tags"
                class="sr-only"
              >
                {{ articleTagsText }}
              </span>

              <span
                v-if="publicationYear"
                data-pagefind-filter="year"
                class="sr-only"
              >
                {{ publicationYear }}
              </span>

              <time
                v-if="publicationDate"
                :datetime="publicationDate"
                data-pagefind-meta="date"
                data-pagefind-sort="date"
                class="sr-only"
              >
                {{ formatLocalizedDate(publicationDate) }}
              </time>

              <p
                v-if="aliasList.length"
                class="mt-3 flex max-w-3xl flex-wrap text-sm leading-relaxed sm:text-base"
              >
                <Tooltip
                  as="span"
                  trigger-class=""
                  v-for="alias in aliasList"
                  :key="alias"
                  :text="alias"
                  :aria-label="alias"
                  class="badge scrollbar-none mr-2 mb-2 inline-flex max-w-full items-center justify-start overflow-x-auto px-2 text-left font-bold whitespace-nowrap"
                  :class="
                    hasVisibleBanner
                      ? 'border-white/15 bg-white/10 text-white/85'
                      : 'border-base-300 bg-base-100 text-base-content/75'
                  "
                >
                  <span class="min-w-max">{{ alias }}</span>
                </Tooltip>
              </p>

              <div
                class="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm"
                :class="
                  hasVisibleBanner ? 'text-white/70' : 'text-base-content/55'
                "
              >
                <time
                  v-if="article?.date"
                  class="inline-flex items-center gap-1"
                >
                  <i class="ri-calendar-line"></i>
                  {{ formatLocalizedDate(article.date) }}
                </time>

                <span
                  v-if="article?.length"
                  class="inline-flex items-center gap-1"
                >
                  <i class="ri-font-size-2" aria-hidden="true"></i>
                  {{
                    translate(
                      "common.counts.aboutCharacters",
                      { count: formatNumber(article.length) },
                      article.length,
                    )
                  }}
                </span>

                <span
                  v-if="article?.length"
                  class="inline-flex items-center gap-1"
                >
                  <i class="ri-time-line"></i>
                  {{
                    translate(
                      "common.counts.readingTime",
                      { count: estimateReadingTime(article.length) },
                      estimateReadingTime(article.length),
                    )
                  }}
                </span>

                <span
                  v-if="analyticsAvailable"
                  class="inline-flex items-center gap-1"
                >
                  <i class="ri-eye-line" aria-hidden="true"></i>

                  <I18nT
                    keypath="common.counts.reads"
                    :plural="Number.isFinite(articleReads) ? articleReads : 2"
                    tag="span"
                    scope="global"
                  >
                    <template #count>
                      <template v-if="Number.isFinite(articleReads)">
                        {{ formatReadCount(articleReads) }}
                      </template>
                      <span
                        v-else-if="articleReadStatus !== 'error'"
                        class="loading loading-dots w-[1ch] align-middle"
                        :aria-label="translate('blog.article.loadingReads')"
                      ></span>
                      <template v-else>–</template>
                    </template>
                  </I18nT>
                </span>

                <span
                  v-if="commentCountsAvailable"
                  class="inline-flex items-center gap-1"
                >
                  <i class="ri-chat-3-line" aria-hidden="true"></i>

                  <I18nT
                    keypath="common.counts.comments"
                    :plural="
                      Number.isFinite(articleComments) ? articleComments : 2
                    "
                    tag="span"
                    scope="global"
                  >
                    <template #count>
                      <template v-if="Number.isFinite(articleComments)">
                        {{ formatReadCount(articleComments) }}
                      </template>
                      <span
                        v-else-if="articleCommentStatus !== 'error'"
                        class="loading loading-dots w-[1ch] align-middle"
                        :aria-label="translate('blog.article.loadingComments')"
                      ></span>
                      <template v-else>–</template>
                    </template>
                  </I18nT>
                </span>
              </div>
            </div>
          </div>
        </header>
        <p
          v-if="missingTranslation"
          role="status"
          class="alert alert-soft not-prose mb-4 font-sans text-sm"
        >
          <i class="ri-information-line" aria-hidden="true"></i>
          <span>{{
            translate("blog.article.fallbackNotice", {
              requestedLanguage: localizedLanguageNames[uiLocale],
              currentLanguage:
                localizedLanguageNames[
                  article.lang || article.sourceLocale || "zh-CN"
                ],
            })
          }}</span>
        </p>
        <div
          v-if="article.machineTranslated === true"
          class="not-prose mb-6 font-sans"
        >
          <p role="note" class="alert alert-soft text-sm">
            <i class="ri-translate-2" aria-hidden="true"></i>
            <I18nT
              keypath="blog.article.machineNotice"
              tag="span"
              scope="global"
            >
              <template #original>
                <RouterLink
                  :to="getArticlePath(article, getSourceLocale(article))"
                  class="link link-primary link-hover"
                >
                  {{ translate("blog.article.original") }}
                </RouterLink>
              </template>
            </I18nT>
          </p>
        </div>
      </template>

      <template #loading>
        <LoadingPlaceholder :page="false" :show-header="false" />
      </template>

      <template #after>
        <span ref="endMarker" class="block h-0" aria-hidden="true"></span>
        <ContentRights
          kind="blog"
          :license="article.license"
          :title="article.title"
          :url="`https://komori.cc${getArticleRoute(article)}`"
          author="KoMoriSam (Wishwa Luo)"
          :published-at="publicationDate"
          class="not-prose mt-8"
        />
        <ModificationAge
          v-if="!loading"
          :modified-at="article.modified || article.modifiedDate"
          :notice-after-days="timelinessNoticeAfterDays"
        />
        <div class="divider" aria-hidden="true"></div>
        <nav
          v-if="previousArticle || nextArticle"
          class="not-prose font-sans flex min-w-0 flex-col items-start gap-2 md:flex-row md:items-stretch md:justify-between"
          :aria-label="translate('blog.article.navigation')"
        >
          <RouterLink
            v-if="previousArticle"
            :to="getArticleRoute(previousArticle)"
            class="btn btn-sm h-fit min-w-0 max-w-full justify-start gap-2 py-1 md:btn-md md:max-w-[calc(50%-0.25rem)] lg:gap-3"
            :aria-label="
              translate('blog.article.previousTitle', {
                p0: previousArticle.title,
              })
            "
            @click="handleArticleNavigation(previousArticle, $event)"
          >
            <i class="ri-arrow-left-s-line shrink-0 text-lg md:text-xl"></i>

            <div
              class="flex min-w-0 flex-1 flex-col items-start gap-0.5 leading-[1.1]"
            >
              <span
                class="text-base-content/50 hidden text-[0.5625rem] font-semibold tracking-wide md:block"
              >
                {{ translate("blog.article.previous") }}
              </span>

              <span class="max-w-full truncate text-left">
                {{ previousArticle.title }}
              </span>

              <time
                v-if="getArticleDate(previousArticle)"
                :datetime="getArticleDate(previousArticle)"
                class="text-base-content/50 text-[0.5625rem] font-semibold tracking-wide"
              >
                {{ translate("blog.article.published") }}
                {{ formatArticleDate(previousArticle) }}
              </time>
            </div>
          </RouterLink>

          <RouterLink
            v-if="nextArticle"
            :to="getArticleRoute(nextArticle)"
            class="btn btn-neutral btn-sm h-fit min-w-0 max-w-full self-end justify-end gap-2 py-1 md:btn-md md:ml-auto md:max-w-[calc(50%-0.25rem)] md:self-auto lg:gap-3"
            :aria-label="
              translate('blog.article.nextTitle', {
                p0: nextArticle.title,
              })
            "
            @click="handleArticleNavigation(nextArticle, $event)"
          >
            <div
              class="flex min-w-0 flex-1 flex-col items-end gap-0.5 leading-[1.1]"
            >
              <span
                class="text-neutral-content/50 hidden text-[0.5625rem] font-semibold tracking-wide md:block"
              >
                {{ translate("blog.article.next") }}
              </span>

              <span class="max-w-full truncate text-right">
                {{ nextArticle.title }}
              </span>

              <time
                v-if="getArticleDate(nextArticle)"
                :datetime="getArticleDate(nextArticle)"
                class="text-neutral-content/50 text-[0.5625rem] font-semibold tracking-wide"
              >
                {{ translate("blog.article.published") }}
                {{ formatArticleDate(nextArticle) }}
              </time>
            </div>

            <i class="ri-arrow-right-s-line shrink-0 text-lg md:text-xl"></i>
          </RouterLink>
        </nav>
        <RelatedArticles
          v-if="!loading"
          :article="article"
          :articles="sourceArticles"
          :content="content"
          @navigate="handleArticleNavigation"
        />
      </template>
    </Renderer>

    <LoadingPlaceholder v-else-if="loading" :page="false" :article="article" />

    <!-- 错误状态 -->
    <div v-else-if="error" class="alert alert-error my-16">
      <i class="ri-error-warning-line text-3xl"></i>

      <div>
        <h2 class="font-bold">
          {{ translate("blog.article.loadFailed") }}
        </h2>
        <p class="text-sm">{{ error }}</p>
      </div>
    </div>

    <!-- 空状态 -->
    <div v-else class="my-32 text-center text-base-content/50">
      <i class="ri-file-unknow-line mb-4 block text-5xl"></i>
      <p>
        {{ translate("blog.article.loadFailedHint") }}
      </p>
    </div>

    <ReaderContextMenu
      v-if="contextMenuMounted"
      v-model="contextMenuOpen"
      :context="textContext"
      :share-meta="articleShareMeta"
      @search="openContextSearch"
    />

    <template #floating>
      <FloatingActionButton :actions="fabActions" />
    </template>

    <template #format-setting>
      <FormatSetting />
    </template>

    <template #aside v-if="loading || (content && article?.id != null)">
      <CommentsPlaceholder
        v-if="loading || !commentsReady"
        sidebar
        :compact-editor="mobile"
      />
      <Thread
        v-else
        :key="article.id"
        scroll-mode="sidebar"
        :compact-editor="mobile"
        scope="article"
        :target="String(article.id)"
      />
    </template>
  </ReadingLayout>

  <Modal
    :visible="mobile && commentsModalOpen"
    :title="translate('comments.title')"
    button-mode="close"
    scroll-content="nested"
    :panel-class="RESPONSIVE_COMMENT_DIALOG_SIZE_CLASS"
    @close="commentsModalOpen = false"
  >
    <template #description>
      <Thread
        v-if="mobile && article?.id != null"
        :key="`article-comments-dialog-${article.id}`"
        scroll-mode="dialog"
        compact-editor
        scope="article"
        :target="String(article.id)"
      />
    </template>
  </Modal>
</template>

<script setup>
import {
  computed,
  defineAsyncComponent,
  h,
  nextTick,
  onMounted,
  ref,
  watch,
} from "vue";
import { storeToRefs } from "pinia";
import { useMediaQuery } from "@vueuse/core";
import { Translation as I18nT } from "vue-i18n";
import { useRoute } from "vue-router";

import ModificationAge from "@/features/blog/components/ModificationAge.vue";
import RelatedArticles from "@/features/blog/components/RelatedArticles.vue";
import CoverBackdrop from "@/ui/display/CoverBackdrop.vue";
import Tooltip from "@/ui/display/Tooltip.vue";
import FloatingActionButton from "@/ui/controls/FloatingActionButton.vue";
import Modal from "@/ui/overlay/Modal.vue";
import Renderer from "@/features/markdown/components/Renderer.vue";
import ContentRights from "@/features/site/components/ContentRights.vue";
import { isAppHydrated } from "@/core/utils/dom/hydration-bridge";
import CommentsPlaceholder from "@/features/comments/components/CommentsPlaceholder.vue";

const Thread = defineAsyncComponent({
  loader: () => import("@/features/comments/components/Thread.vue"),
  loadingComponent: {
    setup: (_, { attrs }) => () =>
      h(CommentsPlaceholder, {
        sidebar: attrs["scroll-mode"] === "sidebar",
        compactEditor: attrs["compact-editor"] != null && attrs["compact-editor"] !== false,
      }),
  },
  delay: 0,
});
const commentsReady = ref(isAppHydrated());
onMounted(() => {
  commentsReady.value = true;
});
import LoadingPlaceholder from "@/features/reader/components/LoadingPlaceholder.vue";
import FormatSetting from "@/features/reader/components/FormatSetting.vue";
import ReadingLayout from "@/features/reader/components/ReadingLayout.vue";
import { provideMarkdownAvatars } from "@/features/markdown/composables/useMarkdownAvatars";
import {
  ReaderContextMenu,
  buildReaderShareMeta,
  useReaderShell,
} from "@/features/reader/composables/useReaderShell";
import { RESPONSIVE_COMMENT_DIALOG_SIZE_CLASS } from "@/features/reader/layout";
import { useLocale } from "@/i18n";
import { useReaderStore } from "@/features/reader/store";
import { normalizeArticleDate } from "@/features/blog/utils/article-fields";
import { sortArticleNavigation } from "@/features/blog/utils/article-navigation";
import { getArticleTimelinessDays } from "@/features/blog/utils/article-timeliness";
import {
  getArticleLocales,
  getArticlePath,
  getSourceLocale,
} from "@/features/blog/utils/article-versions";
import { estimateReadingTime } from "@/features/blog/utils/reading-time";
import { useImageLoad } from "@/core/composables/useImageLoad";

provideMarkdownAvatars(import.meta.env.VITE_BLOG_RAW);

const {
  t: translate,
  locale: uiLocale,
  localeRestored,
  number: formatNumber,
  date: formatLocalizedDate,
} = useLocale();

const readerRef = ref(null);
const readerLayoutClasses = {
  aside:
    "lg:[&>aside]:flex lg:[&>aside]:h-[calc(100dvh-2*var(--reader-sticky-top))] lg:[&>aside]:max-h-none lg:[&>aside]:flex-col lg:[&>aside]:overflow-hidden",
};

const props = defineProps({
  article: {
    type: Object,
    default: null,
  },
  articles: {
    type: Array,
    default: () => [],
  },
  sourceArticles: {
    type: Array,
    default: () => [],
  },
  content: {
    type: String,
    default: "",
  },
  listRoute: {
    type: String,
    default: "/blog",
  },
  loading: {
    type: Boolean,
    default: false,
  },
  error: {
    type: String,
    default: "",
  },
});

const emit = defineEmits(["back", "refresh", "navigate", "ready", "language"]);
const articleLocales = computed(() => getArticleLocales(props.article));
const missingTranslation = computed(
  () =>
    localeRestored.value &&
    props.article &&
    !articleLocales.value.includes(uiLocale.value),
);
const languageNames = { "zh-CN": "中文（简体）", en: "English", si: "සිංහල" };
const localizedLanguageNames = computed(() => ({
  "zh-CN": translate("blog.article.languages.zh-CN"),
  en: translate("blog.article.languages.en"),
  fr: translate("blog.article.languages.fr"),
  si: translate("blog.article.languages.si"),
}));

const articleId = computed(() => String(props.article?.id || "").trim());
const timelinessNoticeAfterDays = computed(() => {
  const source = props.sourceArticles.find(
    (article) => String(article.id) === articleId.value,
  );
  return getArticleTimelinessDays(source || props.article || {});
});
const articleReady = computed(
  () =>
    Boolean(articleId.value) &&
    Boolean(props.content) &&
    !props.loading &&
    !props.error,
);

const route = useRoute();
const readerStore = useReaderStore();
const { styleConfigs } = storeToRefs(readerStore);

const handleRefresh = () => {
  emit("refresh");
};

const handleBack = () => {
  emit("back");
};

const mobile = useMediaQuery("(width < 1024px)");
const commentsModalOpen = ref(false);
const canOpenCommentsModal = computed(
  () => !props.loading && Boolean(props.content) && props.article?.id != null,
);

const openCommentsModal = () => {
  if (!mobile.value || !canOpenCommentsModal.value) return;
  commentsModalOpen.value = true;
};

watch([articleId, mobile], ([id, isMobile], [prevId]) => {
  if (!isMobile || id !== prevId) {
    commentsModalOpen.value = false;
  }
});

const {
  scrollRef,
  endMarker,
  contextMenuMounted,
  contextMenuOpen,
  textContext,
  openContextSearch,
  handleContextMenu: handleArticleContextMenu,
  handlePointerCancel: handleArticlePointerCancel,
  handlePointerDown: handleArticlePointerDown,
  handlePointerMove: handleArticlePointerMove,
  handlePointerUp: handleArticlePointerUp,
  analyticsAvailable,
  contentReads: articleReads,
  contentReadStatus: articleReadStatus,
  commentCountsAvailable,
  contentComments: articleComments,
  contentCommentStatus: articleCommentStatus,
  formatCount: formatReadCount,
  engagementItems,
  fabActions,
} = useReaderShell({
  readerRef,
  contentType: "article",
  contentId: articleId,
  ready: articleReady,
  loading: () => props.loading,
  refreshLabelKey: "blog.article.refresh",
  onRefresh: handleRefresh,
  backKey: "back",
  backLabelKey: "blog.article.back",
  onBack: handleBack,
  showCommentsAction: mobile,
  commentsDisabled: () => !canOpenCommentsModal.value,
  onOpenComments: openCommentsModal,
});

const showReaderAside = computed(
  () => props.loading || (Boolean(props.content) && props.article?.id != null),
);

const bannerUrl = computed(() => String(props.article?.banner || "").trim());
const {
  isLoading: bannerLoading,
  isError: bannerFailed,
  revealed: bannerRevealed,
  imageAttrs: bannerImageAttrs,
  bindImageRef: bindBannerRef,
  renderKey: bannerRenderKey,
} = useImageLoad(bannerUrl, {
  sizes: "(min-width: 1024px) 960px, calc(100vw - 2rem)",
  retryable: false,
});
const bannerLoaded = computed(() => !bannerLoading.value && !bannerFailed.value);
const hasVisibleBanner = computed(
  () => Boolean(bannerUrl.value) && !bannerFailed.value,
);

const aliasList = computed(() => {
  const aliases = props.article?.aliases;

  if (Array.isArray(aliases)) {
    return aliases.map((item) => String(item).trim()).filter(Boolean);
  }

  if (typeof aliases === "string") {
    return aliases
      .split(/[\n，,；;]/)
      .map((item) => String(item).trim())
      .filter(Boolean);
  }

  return [];
});

const articleShareMeta = computed(() => {
  const date = normalizeArticleDate(props.article?.date);
  const length = Number(props.article?.length);
  const tags = Array.isArray(props.article?.tags)
    ? props.article.tags.map((tag) => String(tag).trim()).filter(Boolean)
    : [];
  const tagsText = tags.join(" · ");
  const displayDate = date ? formatLocalizedDate(props.article?.date) : "";
  const lengthText =
    Number.isFinite(length) && length > 0
      ? translate(
          "common.counts.characters",
          { count: formatNumber(length) },
          length,
        )
      : "";
  const readingTimeText = lengthText
    ? translate(
        "common.counts.readingTime",
        { count: estimateReadingTime(length) },
        estimateReadingTime(length),
      )
    : "";
  const aliasesText = aliasList.value.join(" ");
  const renderedMetadata = [displayDate, lengthText, readingTimeText].filter(
    Boolean,
  );
  const publicationInfo = date
    ? translate("blog.article.publishDate", { p0: displayDate })
    : "";
  const contentInfo = [
    Number.isFinite(length) && length > 0
      ? translate(
          "common.counts.aboutCharacters",
          { count: formatNumber(length) },
          length,
        )
      : "",
    tagsText ? tagsText : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return buildReaderShareMeta({
    sourceLabel: translate("blog.article.blog"),
    title: props.article?.title || "",
    publicationInfo,
    contentInfo,
    engagementItems: engagementItems.value,
    extraExcludes: [
      ...aliasList.value,
      aliasesText,
      ...tags,
      tags.join(" "),
      ...renderedMetadata,
      renderedMetadata.join(" "),
    ],
    path: route.path,
  });
});

const articleTagsText = computed(() => {
  const tags = Array.isArray(props.article?.tags) ? props.article.tags : [];

  return tags
    .map((tag) => String(tag).trim())
    .filter(Boolean)
    .join(" · ");
});

const publicationDate = computed(() => {
  return normalizeArticleDate(props.article?.date);
});

const publicationYear = computed(() => {
  return publicationDate.value.slice(0, 4);
});

const getArticleDate = (article) => normalizeArticleDate(article?.date);

const chronologicalArticles = computed(() =>
  sortArticleNavigation(
    Array.isArray(props.articles) ? props.articles : [],
    normalizeArticleDate,
  ),
);

const currentArticleIndex = computed(() => {
  const currentId = String(props.article?.id ?? "");
  if (!currentId) return -1;

  return chronologicalArticles.value.findIndex(
    (article) => String(article.id) === currentId,
  );
});

const previousArticle = computed(() => {
  if (currentArticleIndex.value <= 0) return null;
  return chronologicalArticles.value[currentArticleIndex.value - 1] || null;
});

const nextArticle = computed(() => {
  const nextIndex = currentArticleIndex.value + 1;
  if (currentArticleIndex.value < 0) return null;
  return chronologicalArticles.value[nextIndex] || null;
});

const getArticleRoute = (article) => {
  const generatedPath = String(article?.routePath || "").trim();
  if (generatedPath) return generatedPath;

  const articleId = String(article?.id || "").trim();
  return articleId
    ? getArticlePath(article, article.lang || article.sourceLocale || "zh-CN")
    : "/blog";
};

const formatArticleDate = (article) => {
  return formatLocalizedDate(getArticleDate(article));
};

const handleArticleNavigation = (article, event) => {
  if (
    event?.button !== 0 ||
    event?.metaKey ||
    event?.ctrlKey ||
    event?.shiftKey ||
    event?.altKey
  ) {
    return;
  }

  const articleId = String(article?.id || "").trim();
  if (articleId) emit("navigate", articleId);
};

// 从 article 构建 headerData，传给 Markdown 组件
const headerData = computed(() => {
  if (!props.article) return null;

  return {
    title: props.article.title || "",
    uuid: props.article.id || "",
    page: 1,
    sourceType: "article",
    meta: props.article.tags || [],
    stats: [
      {
        icon: "ri-calendar-line",
        text: props.article.date || "",
      },
    ],
  };
});
</script>
