<template>
  <ContentPage eyebrow="Writing & Notes" :title="translate('blog.list.title')">
    <template #meta>
      <span class="inline-flex items-center gap-1">
        <i class="ri-stack-line" aria-hidden="true"></i>
        <span
          v-if="loading && !articles.length"
          class="skeleton h-4 w-16 motion-reduce:animate-none"
          aria-hidden="true"
        ></span>
        <template v-else>
          {{
            translate(
              "common.counts.articles",
              { count: articles.length },
              articles.length,
            )
          }}
        </template>
      </span>
      <client-only>
        <span
          v-if="analyticsAvailable && articleReadsStatus !== 'error'"
          class="inline-flex items-center gap-1"
        >
          <i class="ri-eye-line" aria-hidden="true"></i>
          <template v-if="Number.isFinite(articleTotalReads)">
            {{
              translate(
                "common.counts.reads",
                { count: formatReadCount(articleTotalReads) },
                articleTotalReads,
              )
            }}
          </template>
          <span
            v-else
            class="loading loading-dots loading-xs"
            :aria-label="translate('blog.list.loadingReads')"
          ></span>
        </span>
      </client-only>
      <client-only>
        <span
          v-if="commentCountsAvailable && articleCommentsStatus !== 'error'"
          class="inline-flex items-center gap-1"
        >
          <i class="ri-chat-3-line" aria-hidden="true"></i>
          <template v-if="Number.isFinite(articleTotalComments)">
            {{
              translate(
                "common.counts.comments",
                { count: formatReadCount(articleTotalComments) },
                articleTotalComments,
              )
            }}
          </template>
          <span
            v-else
            class="loading loading-dots loading-xs"
            :aria-label="translate('blog.list.loadingComments')"
          ></span>
        </span>
      </client-only>
    </template>

    <template v-if="loading || articles.length">
      <!-- 检索区域 -->
      <CatalogSearchBar
        ref="searchBar"
        v-model="searchText"
        class="my-3.5 sm:my-6"
        input-id="article-search"
        :label="translate('blog.list.searchLabel')"
        :placeholder="translate('blog.list.searchPlaceholder')"
        :chips="filterChips"
        results-id="article-results"
        :suggestions="suggestionPanel"
        :clear-label="translate('common.search.clearFilters')"
        :show-clear="advancedFilterCount > 0"
        @remove-chip="handleRemoveChip"
        @clear="resetFilter"
        @input="handleInput"
        @focus="updateFilterQuery()"
        @click="updateFilterQuery()"
        @keydown="handleKeydown"
        @compositionstart="handleCompositionStart"
        @compositionend="handleCompositionEnd"
        @update:active-suggestion-index="activeFilterIndex = $event"
        @select-suggestion="selectFilterOption"
        @close-suggestions="closeFilterMenu"
      >
        <template #actions>
          <Tooltip
            as="div"
            trigger-class=""
            activation-class="max-sm:tooltip"
            class="tooltip-end"
            :text="translate('home.rss')"
          >
            <a
              id="rss-feed"
              class="btn btn-primary btn-soft h-auto min-h-12 shrink-0"
              href="/rss.xml"
              type="application/rss+xml"
            >
              <i class="ri-rss-fill" aria-hidden="true"></i>
              <span class="hidden whitespace-nowrap sm:block">{{
                translate("home.rss")
              }}</span>
            </a>
          </Tooltip>
        </template>

        <template #hint>
          <p>
            {{ translate("common.search.enter") }} <kbd class="kbd kbd-xs">#</kbd>
            {{ translate("blog.list.tagHint") }}
            <kbd class="kbd kbd-xs">/</kbd>
            {{ translate("common.search.yearHint") }}
          </p>
        </template>

        <template v-if="layeredTagGroups.length || loading" #filter>
          <CatalogLayeredFilter
            v-if="layeredTagGroups.length"
            :groups="layeredTagGroups"
            :active-group="activeTopLevelTag"
            :selected-children="selectedSecondaryTags"
            :primary-label="translate('blog.list.primaryCategoryFilter')"
            :secondary-label="translate('blog.list.subTagFilter')"
            :reset-label="translate('common.search.resetFilter')"
            @update:active-group="handlePrimaryTagChange"
            @update:selected-children="handleSecondaryTagChange"
          />
          <div
            v-else
            class="flex flex-wrap items-center gap-1"
            aria-hidden="true"
          >
            <span
              v-for="index in 4"
              :key="index"
              class="skeleton h-6 w-12 rounded-field motion-reduce:animate-none"
            ></span>
          </div>
        </template>
      </CatalogSearchBar>

      <!-- 结果信息 -->
      <div
        class="mb-4 flex flex-wrap items-center justify-between gap-2 min-h-9 text-sm text-base-content/70"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <!-- 左侧：一句话概括全部关键信息 -->
        <p class="flex flex-wrap items-center gap-x-1 gap-y-0">
          <I18nT
            :keypath="
              hasFilter ? 'blog.list.filteredSummary' : 'blog.list.summary'
            "
            :plural="filteredArticles.length"
            tag="span"
            scope="global"
          >
            <template #count
              ><strong class="font-semibold text-base-content">{{
                formatNumber(filteredArticles.length)
              }}</strong></template
            >
            <template #start
              ><span class="text-base-content/50">{{
                formatNumber(pageStart)
              }}</span></template
            >
            <template #end
              ><span class="text-base-content/50">{{
                formatNumber(pageEnd)
              }}</span></template
            >
          </I18nT>
          <I18nT
            v-if="keyword.trim()"
            keypath="blog.list.keywordSummary"
            tag="span"
            scope="global"
            class="ml-2"
          >
            <template #keyword
              ><span class="badge badge-primary badge-soft badge-xs">{{
                keyword.trim()
              }}</span></template
            >
          </I18nT>
        </p>

        <p class="text-xs text-base-content/50">
          <template v-if="filteredArticles.length">
            {{
              translate("common.pagination.position", {
                p0: formatNumber(currentPage),
                p1: formatNumber(totalPages),
              })
            }}
          </template>
        </p>
      </div>

      <div id="article-results" :aria-busy="loading">
        <!-- 加载状态仅替换文章结果区域 -->
        <section
          v-if="loading"
          class="min-w-0"
          role="status"
          aria-live="polite"
          aria-busy="true"
          :aria-label="translate('blog.list.loading')"
        >
          <span class="sr-only">{{ translate("blog.list.loading") }}</span>

          <div
            class="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3 lg:gap-6"
            aria-hidden="true"
          >
            <article
              v-for="index in BLOG_PAGE_SIZE"
              :key="index"
              class="card card-border max-md:card-xs md:card-md relative min-w-0 overflow-hidden bg-base-100 [--preview-width:min(40%,9rem)] max-md:min-h-24 max-md:pl-(--preview-width)"
            >
              <div
                class="relative bg-base-200 max-md:absolute max-md:inset-y-0 max-md:left-0 max-md:w-(--preview-width) md:flex md:h-52 md:w-full md:flex-col md:justify-end md:p-5"
              >
                <div
                  class="skeleton absolute inset-0 rounded-none motion-reduce:animate-none"
                ></div>
                <div class="relative z-1 hidden space-y-2 md:block">
                  <div class="flex gap-1.5">
                    <span class="skeleton h-4 w-12 rounded-selector motion-reduce:animate-none"></span>
                    <span class="skeleton h-4 w-14 rounded-selector motion-reduce:animate-none"></span>
                  </div>
                  <div class="skeleton h-6 w-4/5 motion-reduce:animate-none"></div>
                </div>
              </div>

              <div class="card-body min-w-0 gap-2">
                <div class="skeleton h-5 w-4/5 md:hidden motion-reduce:animate-none"></div>
                <div class="skeleton h-3.5 w-full motion-reduce:animate-none"></div>
                <div class="skeleton h-3.5 w-5/6 motion-reduce:animate-none"></div>

                <div class="mt-2 flex flex-wrap items-center gap-3 md:mt-auto md:pt-2">
                  <div class="skeleton h-3.5 w-20 motion-reduce:animate-none"></div>
                  <div class="skeleton h-3.5 w-16 motion-reduce:animate-none"></div>
                  <div class="skeleton ml-auto h-3.5 w-16 motion-reduce:animate-none"></div>
                </div>
              </div>
            </article>
          </div>
        </section>

        <!-- 文章列表 -->
        <template v-else-if="filteredArticles.length">
          <div
            class="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3 lg:gap-6"
          >
            <CatalogCard
              v-for="item in paginatedArticles"
              :key="getArticleKey(item)"
              class="md:[&>.card-body]:flex-1"
              :to="getArticleRoute(item)"
              :title="item.title"
              :cover="{
                src: item.banner || '',
                class: 'h-52 min-h-52 flex-none',
              }"
              layout="responsive"
            >
              <template #action>
                <span class="max-md:sr-only">{{
                  translate("blog.list.readMore")
                }}</span>
              </template>

              <template v-if="item.tags?.length" #tags>
                <CatalogBadge v-for="tag in item.tags" :key="tag">
                  <HighlightedText :text="formatTag(tag)" :keyword="keyword" />
                </CatalogBadge>
              </template>

              <template #title>
                <HighlightedText :text="item.title" :keyword="keyword" />
              </template>

              <template #description>
                <HighlightedText
                  :text="getResultSummary(item)"
                  :keyword="keyword"
                />
              </template>

              <template #meta>
                <Tooltip
                  as="time"
                  trigger-class=""
                  activation-class="max-md:tooltip"
                  placement="top"
                  align="start"
                  class="flex min-w-0 items-center gap-1 md:gap-1.5"
                  :text="formatLocalizedDate(item.date)"
                  :aria-label="formatLocalizedDate(item.date)"
                >
                  <i
                    class="ri-calendar-line hidden md:inline-block"
                    aria-hidden="true"
                  ></i>
                  <span class="whitespace-nowrap md:hidden">{{
                    formatLocalizedDate(item.date, { dateStyle: "short" })
                  }}</span>
                  <span class="hidden md:inline">{{
                    formatLocalizedDate(item.date)
                  }}</span>
                </Tooltip>

                <span
                  class="flex shrink-0 items-center gap-1 whitespace-nowrap md:gap-1.5"
                >
                  <i
                    class="ri-t-box-line hidden md:inline-block"
                    aria-hidden="true"
                  ></i>
                  <span aria-hidden="true" class="md:hidden">{{
                    translate(
                      "common.counts.characters",
                      { count: formatCompactCount(item.length || 0) },
                      item.length || 0,
                    )
                  }}</span>
                  <span class="max-md:sr-only">{{
                    translate(
                      "common.counts.characters",
                      { count: formatNumber(item.length || 0) },
                      item.length || 0,
                    )
                  }}</span>
                </span>

                <span
                  class="flex shrink-0 items-center gap-1 whitespace-nowrap md:gap-1.5"
                >
                  <i
                    class="ri-time-line hidden md:inline-block"
                    aria-hidden="true"
                  ></i>
                  <span aria-hidden="true" class="md:hidden">{{
                    formatCompactReadingTime(estimateReadingTime(item.length))
                  }}</span>
                  <span class="max-md:sr-only">{{
                    translate(
                      "common.counts.minutes",
                      { count: estimateReadingTime(item.length) },
                      estimateReadingTime(item.length),
                    )
                  }}</span>
                </span>

                <client-only>
                  <span
                    v-if="
                      analyticsAvailable &&
                      getArticleReadStatus(item) !== 'error'
                    "
                    class="flex min-w-0 items-center gap-1 md:gap-1.5"
                  >
                    <i
                      class="ri-eye-line hidden md:inline-block"
                      aria-hidden="true"
                    ></i>
                    <template v-if="Number.isFinite(getArticleReads(item))">
                      <span
                        aria-hidden="true"
                        class="whitespace-nowrap md:hidden"
                        >{{
                          translate(
                            "common.counts.compactReads",
                            {
                              count: formatCompactCount(getArticleReads(item)),
                            },
                            getArticleReads(item),
                          )
                        }}</span
                      >
                      <span class="max-md:sr-only">{{
                        translate(
                          "common.counts.reads",
                          { count: formatReadCount(getArticleReads(item)) },
                          getArticleReads(item),
                        )
                      }}</span>
                    </template>
                    <span
                      v-else
                      class="loading loading-dots loading-xs max-md:hidden"
                      :aria-label="
                        translate('reader.chapters.loadingReads', {
                          p0: item.title,
                        })
                      "
                    ></span>
                  </span>
                </client-only>

                <client-only>
                  <span
                    v-if="
                      commentCountsAvailable &&
                      getArticleCommentStatus(item) !== 'error'
                    "
                    class="flex min-w-0 items-center gap-1 md:gap-1.5"
                  >
                    <i
                      class="ri-chat-3-line hidden md:inline-block"
                      aria-hidden="true"
                    ></i>
                    <template v-if="Number.isFinite(getArticleComments(item))">
                      <span
                        aria-hidden="true"
                        class="whitespace-nowrap md:hidden"
                        >{{
                          translate(
                            "common.counts.compactComments",
                            {
                              count: formatCompactCount(
                                getArticleComments(item),
                              ),
                            },
                            getArticleComments(item),
                          )
                        }}</span
                      >
                      <span class="max-md:sr-only">{{
                        translate(
                          "common.counts.comments",
                          { count: formatReadCount(getArticleComments(item)) },
                          getArticleComments(item),
                        )
                      }}</span>
                    </template>
                    <span
                      v-else
                      class="loading loading-dots loading-xs max-md:hidden"
                      :aria-label="
                        translate('reader.chapters.loadingComments', {
                          p0: item.title,
                        })
                      "
                    ></span>
                  </span>
                </client-only>

                <Tooltip
                  as="span"
                  trigger-class=""
                  overflow-only
                  placement="top"
                  align="end"
                  v-for="meta in getAdditionalMetadata(item)"
                  :key="`${item.id}-${meta.key}`"
                  class="hidden min-w-0 max-w-full items-center gap-1.5 md:flex"
                  :text="`${meta.label}：${meta.value}`"
                  :aria-label="`${meta.label}：${meta.value}`"
                >
                  <i class="shrink-0" :class="meta.icon"></i>
                  <span class="shrink-0">{{ meta.label }}</span>
                  <span class="max-w-48 truncate">{{ meta.value }}</span>
                </Tooltip>
              </template>
            </CatalogCard>
          </div>

          <Pagination
            v-if="totalPages > 1"
            :aria-label="translate('blog.list.pagination')"
            :current-page="currentPage"
            :total-pages="totalPages"
            :get-page-route="getPageRoute"
            @change="handlePageChange"
          />
        </template>

        <!-- 无匹配结果 -->
        <div
          v-else
          class="rounded-box border border-dashed border-base-300 bg-base-100 px-6 py-20 text-center"
        >
          <i
            class="ri-search-eye-line mb-4 block text-5xl text-base-content/25"
          ></i>

          <h2 class="text-lg font-semibold">
            {{ translate("blog.list.noMatches") }}
          </h2>

          <p class="mt-2 text-sm text-base-content/50">
            {{ translate("blog.list.noMatchesHint") }}
          </p>

          <button
            type="button"
            class="btn btn-primary btn-soft mt-6"
            @click="resetFilter"
          >
            <i class="ri-refresh-line"></i>
            {{ translate("blog.list.clearFilters") }}
          </button>
        </div>
      </div>
    </template>

    <!-- 空状态 -->
    <div
      v-else
      class="my-24 rounded-box border border-dashed border-base-300 px-6 py-20 text-center"
    >
      <i class="ri-article-line mb-4 block text-5xl text-base-content/25"></i>
      <h2 class="text-lg font-semibold">
        {{ translate("blog.list.empty") }}
      </h2>
      <p class="mt-2 text-sm text-base-content/50">
        {{ translate("blog.list.emptyHint") }}
      </p>
    </div>
  </ContentPage>
</template>

<script setup>
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  toRef,
  watch,
} from "vue";
import { storeToRefs } from "pinia";
import { Translation as I18nT } from "vue-i18n";
import HighlightedText from "@/ui/display/HighlightedText.vue";
import Tooltip from "@/ui/display/Tooltip.vue";
import CatalogLayeredFilter from "@/ui/controls/CatalogLayeredFilter.vue";
import CatalogSearchBar from "@/ui/controls/CatalogSearchBar.vue";
import CatalogBadge from "@/ui/navigation/CatalogBadge.vue";
import CatalogCard from "@/ui/navigation/CatalogCard.vue";
import Pagination from "@/ui/navigation/Pagination.vue";
import ContentPage from "@/features/site/components/ContentPage.vue";
import { useArticleFilter } from "@/features/blog/composables/useArticleFilter";
import { useFilterTokenInput } from "@/core/composables/useFilterTokenInput";
import { BLOG_PAGE_SIZE } from "@/features/blog/pagination";
import { useLocale } from "@/i18n";
import { createSearchExcerpt } from "@/core/utils/content-meta";
import { useAnalyticsStore } from "@/core/stores/analytics";
import { useCommentCountsStore } from "@/features/comments/counts-store";
import {
  formatArticleTag,
  normalizeArticleTag,
} from "@/features/blog/utils/article-fields";
import { getArticlePath } from "@/features/blog/utils/article-versions";
import { estimateReadingTime } from "@/features/blog/utils/reading-time";
import { getNavbarScrollOffset } from "@/core/utils/layout/navbar";

const FILTER_TRIGGERS = { "#": "tag", "/": "year" };

const {
  t: translate,
  locale: uiLocale,
  number: formatNumber,
  date: formatLocalizedDate,
} = useLocale();

const props = defineProps({
  articles: {
    type: Array,
    default: () => [],
  },
  loading: {
    type: Boolean,
    default: false,
  },
});

const {
  keyword,
  selectedTags,
  selectedYears,
  tagCounts,
  allTags,
  topLevelTags,
  subTagsByTopLevel,
  yearCounts,
  allYears,
  advancedFilterCount,
  hasFilter,
  filteredArticles,
  paginatedArticles,
  currentPage,
  totalPages,
  getPageRoute,
  setCurrentPage,
  removeTag,
  removeYear,
  clearKeyword,
  resetFilter: clearFilter,
} = useArticleFilter(toRef(props, "articles"), {
  pageSize: BLOG_PAGE_SIZE,
  loading: toRef(props, "loading"),
});

const analyticsStore = useAnalyticsStore();
const commentCountsStore = useCommentCountsStore();
const { analyticsAvailable } = storeToRefs(analyticsStore);
const { commentCountsAvailable } = storeToRefs(commentCountsStore);

const formatReadCount = (value) => formatNumber(Number(value));
const formatCompactCount = (value) =>
  uiLocale.value === "si"
    ? formatNumber(value)
    : formatNumber(value, { notation: "compact", maximumFractionDigits: 1 });
const formatCompactReadingTime = (count) =>
  uiLocale.value === "en" || uiLocale.value === "fr"
    ? formatNumber(count, {
        style: "unit",
        unit: "minute",
        unitDisplay: "short",
      })
    : translate("common.counts.minutes", { count }, count);

const articleTotalReads = computed(() =>
  analyticsStore.getContentTypeReads("article"),
);
const articleReadsStatus = computed(() =>
  analyticsStore.getContentTypeStatus("article"),
);
const getArticleAnalyticsId = (article) => String(article?.id ?? "").trim();
const getArticleReads = (article) =>
  analyticsStore.getContentReads("article", getArticleAnalyticsId(article));
const getArticleReadStatus = (article) =>
  analyticsStore.getContentStatus("article", getArticleAnalyticsId(article));
const articleCommentContents = computed(() =>
  props.articles
    .map((article) => {
      const contentId = getArticleAnalyticsId(article);
      return { contentId, discussionTerm: contentId };
    })
    .filter(({ contentId }) => Boolean(contentId)),
);
const articleCommentIds = computed(() =>
  articleCommentContents.value.map(({ contentId }) => contentId),
);
const articleTotalComments = computed(() =>
  commentCountsStore.getContentCollectionTotal(
    "article",
    articleCommentIds.value,
  ),
);
const articleCommentsStatus = computed(() =>
  commentCountsStore.getContentCollectionStatus(
    "article",
    articleCommentIds.value,
  ),
);
const getArticleComments = (article) =>
  commentCountsStore.getContentCommentTotal(
    "article",
    getArticleAnalyticsId(article),
  );
const getArticleCommentStatus = (article) =>
  commentCountsStore.getContentCommentStatus(
    "article",
    getArticleAnalyticsId(article),
  );

watch(
  () => paginatedArticles.value.map(getArticleAnalyticsId).filter(Boolean),
  (contentIds) => {
    void analyticsStore.loadContentStats("article", contentIds);
  },
  { immediate: true },
);

watch(
  articleCommentContents,
  (contents) => {
    void commentCountsStore.loadContentCommentTotals("article", contents);
  },
  { immediate: true },
);

const pageStart = computed(() => {
  if (!filteredArticles.value.length) return 0;
  return (currentPage.value - 1) * BLOG_PAGE_SIZE + 1;
});

const pageEnd = computed(() =>
  Math.min(currentPage.value * BLOG_PAGE_SIZE, filteredArticles.value.length),
);

const handlePageChange = async (page) => {
  await setCurrentPage(page);
  await nextTick();

  window.requestAnimationFrame(() => {
    const results = document.getElementById("article-results");
    if (!results) return;

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const top = Math.max(
      0,
      window.scrollY +
        results.getBoundingClientRect().top -
        getNavbarScrollOffset(),
    );

    window.scrollTo({
      top,
      behavior: prefersReducedMotion ? "auto" : "smooth",
    });
  });
};

const formatTag = formatArticleTag;
const getResultSummary = (article) =>
  createSearchExcerpt(article?.content, keyword.value, article?.summary) ||
  translate("blog.list.noSummary");
const getAdditionalMetadata = (article) =>
  (Array.isArray(article?.metadata) ? article.metadata : []).filter(
    (item) => !["date", "length"].includes(item.key),
  );

const searchBar = ref(null);
const searchInput = computed(() => searchBar.value?.inputRef ?? null);

const layeredTagGroups = computed(() =>
  topLevelTags.value.map((item) => {
    const children = subTagsByTopLevel.value.get(item.value) || [];
    return {
      value: item.value,
      label: item.value,
      children: children.map((child) => ({
        value: child.value,
        label: child.label,
      })),
    };
  }),
);

const activeTopLevelTag = computed(() => {
  if (!selectedTags.value.length) return "";
  const parents = new Set(
    selectedTags.value.map((tag) => tag.split("/")[0]).filter(Boolean),
  );
  return parents.size === 1 ? [...parents][0] : "";
});

const selectedSecondaryTags = computed(() => {
  const parent = activeTopLevelTag.value;
  if (!parent) return [];
  return selectedTags.value.filter((tag) => tag.startsWith(`${parent}/`));
});

const handlePrimaryTagChange = (value) => {
  selectedTags.value = value ? [value] : [];
};

const handleSecondaryTagChange = (values) => {
  if (!values.length) {
    selectedTags.value = activeTopLevelTag.value
      ? [activeTopLevelTag.value]
      : [];
    return;
  }
  selectedTags.value = values;
};

const filterChips = computed(() => [
  ...selectedTags.value.map((tag) => ({
    key: `tag-${tag}`,
    type: "tag",
    value: tag,
    label: formatTag(tag),
    removeLabel: translate("blog.list.removeTag", { p0: tag }),
    badgeClass: "badge-primary badge-soft",
  })),
  ...selectedYears.value.map((year) => ({
    key: `year-${year}`,
    type: "year",
    value: year,
    label: year,
    removeLabel: translate("common.search.removeYear", { p0: year }),
    badgeClass: "badge-secondary badge-soft",
  })),
]);

const handleRemoveChip = (chip) => {
  if (chip.type === "tag") removeTag(chip.value);
  else if (chip.type === "year") removeYear(chip.value);
};

const tagGroupCounts = computed(() => {
  const counts = new Map();

  for (const article of props.articles) {
    const tags = Array.isArray(article?.tags)
      ? article.tags
      : article?.tags
        ? [article.tags]
        : [];
    const articleGroups = new Set();

    for (const tag of tags) {
      const segments = normalizeArticleTag(tag).split("/").filter(Boolean);

      for (let depth = 1; depth < segments.length; depth += 1) {
        articleGroups.add(segments.slice(0, depth).join("/"));
      }
    }

    for (const groupKey of articleGroups) {
      counts.set(groupKey, (counts.get(groupKey) || 0) + 1);
    }
  }

  return counts;
});

const {
  searchText,
  activeFilterQuery,
  activeFilterIndex,
  isFilterMenuOpen,
  filteredFilterOptions,
  filterOptionGroups,
  updateFilterQuery,
  closeFilterMenu,
  resetSearchText,
  selectFilterOption,
  handleInput,
  handleCompositionStart,
  handleCompositionEnd,
  handleKeydown,
} = useFilterTokenInput({
  inputRef: searchInput,
  keyword,
  triggers: FILTER_TRIGGERS,
  syncFromKeyword: true,
  getOptions: (filterQuery, normalizedQuery) => {
    if (filterQuery.type === "tag") {
      const selected = new Set(selectedTags.value);

      return allTags.value
        .filter((tag) => !selected.has(tag))
        .filter((tag) => {
          if (!normalizedQuery) return true;

          return formatTag(tag)
            .normalize("NFKC")
            .toLocaleLowerCase()
            .includes(normalizedQuery);
        })
        .map((tag) => {
          const segments = tag
            .split("/")
            .map((segment) => segment.trim())
            .filter(Boolean);
          const groupKey =
            segments.length > 1 ? segments.slice(0, -1).join("/") : "";
          const fullLabel = formatTag(tag);
          const count = tagCounts.value.get(tag) || 0;

          return {
            type: "tag",
            value: tag,
            label: segments.at(-1) || fullLabel,
            fullLabel,
            ariaLabel: translate("blog.list.tag", { p0: fullLabel }),
            groupKey,
            groupLabel: groupKey ? formatTag(groupKey) : "",
            prefix: "#",
            count,
            countText: translate("common.counts.articles", { count }, count),
          };
        });
    }

    const selected = new Set(selectedYears.value);

    return allYears.value
      .filter((year) => !selected.has(year))
      .filter((year) => !normalizedQuery || year.includes(normalizedQuery))
      .map((year) => {
        const count = yearCounts.value.get(year) || 0;
        return {
          type: "year",
          value: year,
          label: year,
          fullLabel: year,
          ariaLabel: translate("common.search.year", { p0: year }),
          groupKey: "",
          groupLabel: "",
          prefix: "/",
          count,
          countText: translate("common.counts.articles", { count }, count),
        };
      });
  },
  getGroupCount: (groupKey) => tagGroupCounts.value.get(groupKey) || 0,
  onSelectOption: (option) => {
    if (option.type === "tag" && !selectedTags.value.includes(option.value)) {
      const parent = option.value.includes("/")
        ? option.value.split("/")[0]
        : "";
      selectedTags.value = [
        ...selectedTags.value.filter((tag) => !parent || tag !== parent),
        option.value,
      ];
    }

    if (option.type === "year" && !selectedYears.value.includes(option.value)) {
      selectedYears.value = [...selectedYears.value, option.value];
    }
  },
  onBackspaceEmpty: () => {
    const lastYear = selectedYears.value.at(-1);
    const lastTag = selectedTags.value.at(-1);

    if (lastYear) {
      removeYear(lastYear);
      return true;
    }
    if (lastTag) {
      removeTag(lastTag);
      return true;
    }
    return false;
  },
  onEscapeClosed: () => {
    if (searchText.value) {
      searchText.value = "";
      clearKeyword();
    }
  },
});

const suggestionHeader = computed(() =>
  activeFilterQuery.value?.type === "tag"
    ? {
        icon: "ri-price-tag-3-line",
        label: translate("blog.list.chooseTags"),
        ariaLabel: translate("common.search.tagSuggestions"),
      }
    : {
        icon: "ri-calendar-line",
        label: translate("common.search.chooseYear"),
        ariaLabel: translate("common.search.yearSuggestions"),
      },
);

const suggestionGroups = computed(() =>
  filterOptionGroups.value.map((group) => ({
    ...group,
    countText: translate(
      "common.counts.articles",
      { count: group.count },
      group.count,
    ),
  })),
);

const suggestionEmptyText = computed(() =>
  activeFilterQuery.value?.query
    ? translate("common.search.noOptions", {
        p0: activeFilterQuery.value.query,
      })
    : translate("common.search.noFilters"),
);

const suggestionPanel = computed(() => ({
  open: isFilterMenuOpen.value,
  idPrefix: "article-filter",
  header: suggestionHeader.value,
  groups: suggestionGroups.value,
  activeIndex: activeFilterIndex.value,
  emptyText: suggestionEmptyText.value,
  optionCount: filteredFilterOptions.value.length,
}));

const resetFilter = () => {
  clearFilter();
  resetSearchText();
};

const getArticleKey = (article) =>
  String(article.id ?? article.slug ?? article.path ?? article.title ?? "");

const getArticleRoute = (article) => {
  const generatedPath = String(article?.routePath || "").trim();

  if (generatedPath) return generatedPath;

  const articleId = String(article?.id || "").trim();
  return articleId
    ? getArticlePath(article, article.lang || article.sourceLocale || "zh-CN")
    : "/blog";
};

const isPrerenderBot =
  typeof navigator !== "undefined" &&
  /HeadlessChrome|Prerender/i.test(navigator.userAgent);
let cancelReaderPrefetch = null;

onMounted(() => {
  if (isPrerenderBot) return;
  const prefetchReader = () => {
    void import("@/features/blog/views/ArticleReader.vue").catch((error) => {
      console.warn("文章阅读器预加载失败", error);
    });
  };
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(prefetchReader, { timeout: 2500 });
    cancelReaderPrefetch = () => window.cancelIdleCallback(id);
  } else {
    const id = window.setTimeout(prefetchReader, 300);
    cancelReaderPrefetch = () => window.clearTimeout(id);
  }
});

onBeforeUnmount(() => {
  cancelReaderPrefetch?.();
  cancelReaderPrefetch = null;
});
</script>
