<template>
  <section
    class="min-w-0"
    aria-labelledby="chapter-directory-title"
    :aria-busy="isLoadingList"
  >
    <header class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div class="min-w-0">
        <p
          class="mb-2 font-sans text-xs font-semibold tracking-widest text-base-content/55 uppercase"
          lang="en"
        >
          Contents
        </p>
        <div class="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-2">
          <h2
            id="chapter-directory-title"
            class="font-serif text-2xl font-bold text-balance md:text-3xl"
          >
            {{ translate("reader.chapters.title") }}
          </h2>
          <CatalogMeta
            icon="ri-stack-line"
            class="text-xs text-base-content/55"
          >
            <span
              v-if="isLoadingList && !chapterVolumes.length"
              class="skeleton h-3.5 w-20 motion-reduce:animate-none"
              aria-hidden="true"
            ></span>
            <template v-else>
              {{
                translate("reader.chapters.summary", {
                  volumes: formatNumber(chapterVolumes.length),
                  chapters: formatNumber(chapterCount),
                })
              }}
            </template>
          </CatalogMeta>
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-1">
        <Tooltip
          as="div"
          trigger-class=""
          activation-class="tooltip"
          class="tooltip-left"
          :text="translate('reader.chapters.refresh')"
        >
          <button
            type="button"
            class="btn btn-ghost btn-sm btn-square text-base-content/55"
            :aria-label="translate('reader.chapters.refresh')"
            :disabled="isLoadingList"
            @click="novelStore.refreshChapters()"
          >
            <i
              class="ri-refresh-line"
              :class="
                isLoadingList ? 'animate-spin motion-reduce:animate-none' : ''
              "
              aria-hidden="true"
            ></i>
          </button>
        </Tooltip>
        <Tooltip
          as="div"
          trigger-class=""
          activation-class="tooltip"
          class="tooltip-left"
          :text="translate('reader.chapters.clearHistory')"
        >
          <button
            type="button"
            class="btn btn-ghost btn-sm btn-square text-base-content/55"
            :aria-label="translate('reader.chapters.clearHistory')"
            :disabled="isLoadingList"
            @click="novelStore.refreshReadChapters()"
          >
            <i class="ri-delete-bin-6-line" aria-hidden="true"></i>
          </button>
        </Tooltip>
      </div>
    </header>

    <CatalogSearchBar
      v-if="isLoadingList || chapterVolumes.length"
      ref="searchBar"
      v-model="searchText"
      class="mb-5"
      input-id="chapter-search"
      :label="translate('reader.chapters.searchLabel')"
      :placeholder="translate('reader.chapters.searchPlaceholder')"
      :chips="filterChips"
      results-id="chapter-results"
      :suggestions="suggestionPanel"
      :clear-label="translate('common.search.clearFilters')"
      :show-clear="advancedFilterCount > 0"
      @remove-chip="handleRemoveChip"
      @clear="resetAll"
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
      <template #hint>
        <p>
          {{ translate("common.search.enter") }} <kbd class="kbd kbd-xs">#</kbd>
          {{ translate("reader.chapters.filterHint") }}
        </p>
      </template>

      <template v-if="layeredFilterGroups.length" #filter>
        <CatalogLayeredFilter
          :groups="layeredFilterGroups"
          :active-group="activeDimension"
          :selected-children="activeDimensionSelection"
          :multiple-children="activeDimension !== 'reading'"
          :primary-label="translate('reader.chapters.filterLabel')"
          :secondary-label="translate('reader.chapters.filterLabel')"
          :reset-label="translate('common.search.resetFilter')"
          @update:active-group="activeDimension = $event"
          @update:selected-children="handleDimensionSelection"
        />
      </template>
    </CatalogSearchBar>

    <div
      v-if="!isLoadingList && chapterVolumes.length && hasFilter"
      class="mb-4 flex min-h-6 flex-wrap items-center gap-2 text-sm text-base-content/70"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <I18nT
        keypath="reader.chapters.filteredSummary"
        :plural="filteredChapterCount"
        tag="span"
        scope="global"
      >
        <template #count>
          <strong class="font-semibold text-base-content">{{
            formatNumber(filteredChapterCount)
          }}</strong>
        </template>
      </I18nT>
      <I18nT
        v-if="keyword.trim()"
        keypath="common.search.keywordSummary"
        tag="span"
        scope="global"
      >
        <template #keyword>
          <span class="badge badge-primary badge-soft badge-xs">{{
            keyword.trim()
          }}</span>
        </template>
      </I18nT>
    </div>

    <div
      v-if="isLoadingList"
      class="space-y-4"
      role="status"
      :aria-label="translate('reader.chapters.loading')"
    >
      <span class="sr-only">{{ translate("reader.chapters.loading") }}</span>
      <div
        v-for="volumeIndex in 2"
        :key="volumeIndex"
        class="rounded-box border border-base-300 bg-base-100 p-4"
        aria-hidden="true"
      >
        <div class="mb-4 flex items-center justify-between gap-3">
          <span class="skeleton h-6 w-40 max-w-2/3"></span>
          <span class="skeleton h-4 w-12"></span>
        </div>
        <div class="grid gap-3 md:grid-cols-2">
          <div
            v-for="chapterIndex in SKELETON_CHAPTER_COUNT"
            :key="chapterIndex"
            class="space-y-3 p-3"
          >
            <span class="skeleton block h-4 w-4/5"></span>
            <div class="flex gap-3">
              <span class="skeleton h-3 w-12"></span>
              <span class="skeleton h-3 w-20"></span>
              <span class="skeleton h-3 w-12"></span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div
      v-else-if="filteredVolumes.length"
      id="chapter-results"
      class="space-y-4"
    >
      <details
        v-for="volume in filteredVolumes"
        :key="volume.volumeInfo.uuid"
        open
        class="collapse collapse-arrow min-w-0 rounded-box border border-base-300 bg-base-100"
      >
        <summary
          class="collapse-title min-w-0 transition-colors hover:bg-base-200/50 [&::-webkit-details-marker]:hidden"
        >
          <span class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
            <span
              class="min-w-0 wrap-break-word font-serif text-lg font-bold"
            >
              <HighlightedText
                :text="volume.volumeInfo.title"
                :keyword="keyword"
              />
            </span>
            <CatalogMeta
              icon="ri-book-open-line"
              class="text-xs font-normal text-base-content/50"
            >
              {{
                translate(
                  "common.counts.chapters",
                  { count: formatNumber(volume.chapters?.length || 0) },
                  volume.chapters?.length || 0,
                )
              }}
            </CatalogMeta>
          </span>
        </summary>
        <ul
          v-if="volume.chapters?.length"
          class="collapse-content grid grid-cols-1 gap-2 px-3 pt-1 pb-3 md:grid-cols-2 md:gap-3 md:px-4 md:pb-4"
        >
          <li
            v-for="chapter in volume.chapters"
            :key="chapter.uuid"
            class="min-w-0"
          >
            <button
              v-if="chapter"
              type="button"
              class="group/chapter btn btn-ghost h-auto min-h-0 w-full items-start gap-2 rounded-field border-0 p-3 text-start font-normal"
              :class="chapter.uuid === currentChapterUuid ? 'bg-base-200' : ''"
              :aria-current="
                chapter.uuid === currentChapterUuid ? 'page' : undefined
              "
              :disabled="isDisabled"
              @click="onClick(chapter.uuid)"
            >
              <span class="min-w-0 flex-1">
                <span class="flex min-w-0 flex-wrap items-start gap-2">
                  <span
                    class="min-w-0 grow basis-40 wrap-break-word text-sm leading-snug font-semibold text-pretty"
                  >
                    <HighlightedText
                      :text="chapter.title"
                      :keyword="keyword"
                    />
                  </span>
                  <span class="flex shrink-0 flex-wrap gap-1">
                    <ChapterStatusBadges
                      :chapter="chapter"
                      :latest-chapter-uuid="latestChapter?.uuid"
                      :read="isRead(chapter.uuid)"
                      :recent="isRecent(chapter.uuid, chapter.uploadDate)"
                      :revision-label="translate('common.badges.revised')"
                    />
                  </span>
                </span>
                <span
                  class="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-base-content/50"
                >
                  <CatalogMeta
                    :icon="
                      isRead(chapter.uuid)
                        ? 'ri-check-double-line'
                        : 'ri-book-open-line'
                    "
                    :class="
                      isRead(chapter.uuid)
                        ? 'text-base-content/45'
                        : 'text-primary'
                    "
                  >
                    {{
                      isRead(chapter.uuid)
                        ? translate("reader.chapters.read")
                        : translate("reader.chapters.unread")
                    }}
                  </CatalogMeta>
                  <CatalogMeta icon="ri-calendar-line">{{
                    formatLocalizedDate(chapter.uploadDate)
                  }}</CatalogMeta>
                  <CatalogMeta icon="ri-file-text-line">{{
                    translate(
                      "common.counts.characters",
                      { count: formatNumber(chapter.length) },
                      chapter.length,
                    )
                  }}</CatalogMeta>
                  <client-only>
                    <CatalogMeta
                      v-if="
                        analyticsAvailable &&
                        getChapterReadStatus(chapter.uuid) !== 'error'
                      "
                      icon="ri-eye-line"
                    >
                      <template
                        v-if="Number.isFinite(getChapterReads(chapter.uuid))"
                        >{{
                          translate(
                            "common.counts.reads",
                            {
                              count: formatReadCount(
                                getChapterReads(chapter.uuid),
                              ),
                            },
                            getChapterReads(chapter.uuid),
                          )
                        }}</template
                      >
                      <span
                        v-else
                        class="loading loading-dots loading-xs"
                        :aria-label="
                          translate('reader.chapters.loadingReads', {
                            p0: chapter.title,
                          })
                        "
                      ></span>
                    </CatalogMeta>
                    <CatalogMeta
                      v-if="
                        commentCountsAvailable &&
                        getChapterCommentStatus(chapter) !== 'error'
                      "
                      icon="ri-chat-3-line"
                    >
                      <template
                        v-if="Number.isFinite(getChapterComments(chapter))"
                        >{{
                          translate(
                            "common.counts.comments",
                            {
                              count: formatReadCount(
                                getChapterComments(chapter),
                              ),
                            },
                            getChapterComments(chapter),
                          )
                        }}</template
                      >
                      <span
                        v-else
                        class="loading loading-dots loading-xs"
                        :aria-label="
                          translate('reader.chapters.loadingComments', {
                            p0: chapter.title,
                          })
                        "
                      ></span>
                    </CatalogMeta>
                  </client-only>
                </span>
              </span>
              <i
                class="ri-arrow-right-line mt-0.5 shrink-0 text-base-content/25 transition-[color,transform] group-hover/chapter:translate-x-0.5 group-hover/chapter:text-primary motion-reduce:transform-none motion-reduce:transition-none"
                aria-hidden="true"
              ></i>
            </button>
          </li>
        </ul>
      </details>
    </div>

    <div
      v-else-if="chapterVolumes.length && hasFilter"
      id="chapter-results"
      class="rounded-box border border-dashed border-base-300 bg-base-100 px-6 py-16 text-center"
    >
      <i
        class="ri-search-eye-line mb-3 block text-4xl text-base-content/25"
        aria-hidden="true"
      ></i>
      <h3 class="text-base font-semibold">
        {{ translate("reader.chapters.noMatches") }}
      </h3>
      <p class="mt-1.5 text-sm text-base-content/50">
        {{ translate("reader.chapters.noMatchesHint") }}
      </p>
      <button
        type="button"
        class="btn btn-primary btn-soft btn-sm mt-5"
        @click="resetAll"
      >
        <i class="ri-refresh-line" aria-hidden="true"></i>
        {{ translate("reader.chapters.clearFilters") }}
      </button>
    </div>

    <div
      v-else
      class="card card-border min-h-48 items-center justify-center gap-2 bg-base-100 px-6 py-10 text-center text-base-content/50"
    >
      <i class="ri-book-open-line text-3xl text-primary" aria-hidden="true"></i>
      <p class="font-semibold text-base-content/70">
        {{ translate("reader.chapters.empty") }}
      </p>
      <p class="text-sm">{{ translate("reader.chapters.emptyHint") }}</p>
    </div>
  </section>
</template>
<script setup>
import { computed, ref } from "vue";
import { Translation as I18nT } from "vue-i18n";
import CatalogLayeredFilter from "@/ui/controls/CatalogLayeredFilter.vue";
import CatalogSearchBar from "@/ui/controls/CatalogSearchBar.vue";
import HighlightedText from "@/ui/display/HighlightedText.vue";
import Tooltip from "@/ui/display/Tooltip.vue";

import { useLocale } from "@/i18n";
const {
  t: translate,
  number: formatNumber,
  date: formatLocalizedDate,
} = useLocale();

import { storeToRefs } from "pinia";

import { useNovelStore } from "@/features/novel/store";
import { useAnalyticsStore } from "@/core/stores/analytics";
import { useCommentCountsStore } from "@/features/comments/counts-store";
import { useCatalogFilter } from "@/core/composables/useCatalogFilter";
import { useFilterTokenInput } from "@/core/composables/useFilterTokenInput";

import { useChapters } from "@/features/novel/composables/useChapters";
import { useClickLimit } from "@/core/composables/useClickLimit";

import ChapterStatusBadges from "@/features/novel/components/ChapterStatusBadges.vue";
import CatalogMeta from "@/ui/navigation/CatalogMeta.vue";

const FILTER_TRIGGERS = { "#": "facet" };

const novelStore = useNovelStore();
const analyticsStore = useAnalyticsStore();
const commentCountsStore = useCommentCountsStore();
const { analyticsAvailable } = storeToRefs(analyticsStore);
const { commentCountsAvailable } = storeToRefs(commentCountsStore);
const readCountFormatter = { format: (value) => formatNumber(value) };
const formatReadCount = (value) => readCountFormatter.format(Number(value));
const getChapterReads = (chapterId) =>
  analyticsStore.getContentReads("novel", chapterId);
const getChapterReadStatus = (chapterId) =>
  analyticsStore.getContentStatus("novel", chapterId);
const getChapterComments = (chapter) =>
  commentCountsStore.getContentCommentTotal("novel", chapter?.uuid);
const getChapterCommentStatus = (chapter) =>
  commentCountsStore.getContentCommentStatus("novel", chapter?.uuid);
const SKELETON_CHAPTER_COUNT = 5;
const {
  chapterCount,
  chapterVolumes,
  currentChapterUuid,
  isLoadingList,
  latestChapter,
} = storeToRefs(novelStore);

const { isRead, handleAnyChapter, isRecent } = useChapters();
const { isDisabled, handleClick } = useClickLimit();

const indexedChapters = computed(() =>
  chapterVolumes.value.flatMap((volume) =>
    (volume.chapters || []).map((chapter) => ({
      ...chapter,
      __volumeUuid: volume.volumeInfo.uuid,
      __volumeTitle: volume.volumeInfo.title,
    })),
  ),
);

const volumeOrder = computed(
  () =>
    new Map(
      chapterVolumes.value.map((volume, index) => [
        `vol:${volume.volumeInfo.uuid}`,
        index,
      ]),
    ),
);
const volumeTitles = computed(
  () =>
    new Map(
      chapterVolumes.value.map((volume) => [
        `vol:${volume.volumeInfo.uuid}`,
        volume.volumeInfo.title,
      ]),
    ),
);

const READING_TAGS = ["reading:unread", "reading:read"];
const UPDATE_TAGS = ["update:recent", "update:revised", "update:original"];
const CANONICAL_STATIC_TAGS = [...READING_TAGS, ...UPDATE_TAGS];

const getFacetLabel = (value) => {
  if (value === "reading:unread") return translate("reader.chapters.unread");
  if (value === "reading:read") return translate("reader.chapters.read");
  if (value === "update:recent") return translate("reader.chapters.recent");
  if (value === "update:revised") return translate("common.badges.revised");
  if (value === "update:original") return translate("reader.badges.original");
  return volumeTitles.value.get(value) || value;
};

const {
  keyword,
  selectedTags,
  tagCounts,
  advancedFilterCount,
  hasFilter,
  filteredItems: filteredChapterList,
  removeTag,
  clearKeyword,
  resetFilter,
} = useCatalogFilter(indexedChapters, {
  getTags: (chapter) => {
    const tags = [
      isRead.value(chapter.uuid) ? "reading:read" : "reading:unread",
      chapter.modifiedDate ? "update:revised" : "update:original",
    ];
    if (isRecent(chapter.uuid, chapter.uploadDate)) tags.push("update:recent");
    if (chapterVolumes.value.length > 1) tags.push(`vol:${chapter.__volumeUuid}`);
    return tags;
  },
  getTagGroup: (tag) => tag.split(":")[0],
  extraValidTags: CANONICAL_STATIC_TAGS,
  sortTags: (a, b) => {
    const aOrder = CANONICAL_STATIC_TAGS.includes(a)
      ? CANONICAL_STATIC_TAGS.indexOf(a)
      : 100 + (volumeOrder.value.get(a) ?? 99);
    const bOrder = CANONICAL_STATIC_TAGS.includes(b)
      ? CANONICAL_STATIC_TAGS.indexOf(b)
      : 100 + (volumeOrder.value.get(b) ?? 99);
    return aOrder - bOrder;
  },
  getSearchFields: (chapter) => ({
    title: chapter.title,
    summary: chapter.__volumeTitle || "",
    tags: [
      chapter.__volumeTitle || "",
      isRead.value(chapter.uuid)
        ? translate("reader.chapters.read")
        : translate("reader.chapters.unread"),
    ],
    content: chapter.uploadDate || "",
  }),
});

const matchedUuids = computed(
  () => new Set(filteredChapterList.value.map((chapter) => chapter.uuid)),
);

const filteredVolumes = computed(() => {
  if (!hasFilter.value) return chapterVolumes.value;
  return chapterVolumes.value
    .map((volume) => ({
      ...volume,
      chapters: (volume.chapters || []).filter((chapter) =>
        matchedUuids.value.has(chapter.uuid),
      ),
    }))
    .filter((volume) => volume.chapters.length > 0);
});

const filteredChapterCount = computed(() => filteredChapterList.value.length);

const activeDimension = ref("");

const layeredFilterGroups = computed(() => {
  const groups = [
    {
      value: "reading",
      label: translate("reader.chapters.filterDimensions.status"),
      children: READING_TAGS.map((tag) => ({
        value: tag,
        label: getFacetLabel(tag),
      })),
    },
  ];
  if (chapterVolumes.value.length > 1) {
    groups.push({
      value: "volume",
      label: translate("reader.chapters.filterDimensions.volume"),
      children: chapterVolumes.value.map((volume) => ({
        value: `vol:${volume.volumeInfo.uuid}`,
        label: volume.volumeInfo.title,
      })),
    });
  }
  groups.push({
    value: "update",
    label: translate("reader.chapters.filterDimensions.update"),
    children: UPDATE_TAGS.map((tag) => ({
      value: tag,
      label: getFacetLabel(tag),
    })),
  });
  return groups;
});

const activeDimensionSelection = computed(() => {
  if (activeDimension.value === "reading") {
    return selectedTags.value.find((tag) => tag.startsWith("reading:")) || "";
  }
  if (activeDimension.value === "volume") {
    return selectedTags.value.filter((tag) => tag.startsWith("vol:"));
  }
  if (activeDimension.value === "update") {
    return selectedTags.value.filter((tag) => tag.startsWith("update:"));
  }
  return [];
});

const handleDimensionSelection = (value) => {
  if (activeDimension.value === "reading") {
    selectedTags.value = [
      ...selectedTags.value.filter((tag) => !tag.startsWith("reading:")),
      ...(value ? [value] : []),
    ];
    return;
  }
  const prefix = activeDimension.value === "volume" ? "vol:" : "update:";
  const list = Array.isArray(value) ? value : value ? [value] : [];
  selectedTags.value = [
    ...selectedTags.value.filter((tag) => !tag.startsWith(prefix)),
    ...list,
  ];
};

const filterChips = computed(() =>
  selectedTags.value.map((tag) => ({
    key: `facet-${tag}`,
    value: tag,
    label: getFacetLabel(tag),
    removeLabel: translate("common.search.removeFilter", {
      p0: getFacetLabel(tag),
    }),
    badgeClass: "badge-primary badge-soft",
  })),
);

const handleRemoveChip = (chip) => {
  removeTag(chip.value);
};

const searchBar = ref(null);
const searchInput = computed(() => searchBar.value?.inputRef ?? null);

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
  getOptions: (_filterQuery, normalizedQuery) => {
    const selected = new Set(selectedTags.value);
    const candidates = [
      ...READING_TAGS,
      ...(chapterVolumes.value.length > 1
        ? chapterVolumes.value.map((volume) => `vol:${volume.volumeInfo.uuid}`)
        : []),
      ...UPDATE_TAGS,
    ];
    return candidates
      .filter((tag) => !selected.has(tag))
      .filter((tag) => {
        if (!normalizedQuery) return true;
        return getFacetLabel(tag)
          .normalize("NFKC")
          .toLocaleLowerCase()
          .includes(normalizedQuery);
      })
      .map((tag) => {
        const label = getFacetLabel(tag);
        const count = tagCounts.value.get(tag) || 0;
        return {
          type: "facet",
          value: tag,
          label,
          ariaLabel: label,
          groupKey: "",
          groupLabel: "",
          prefix: "#",
          count,
          countText: translate("common.counts.chapters", { count }, count),
        };
      });
  },
  onSelectOption: (option) => {
    if (option.value.startsWith("reading:")) {
      selectedTags.value = [
        ...selectedTags.value.filter((tag) => !tag.startsWith("reading:")),
        option.value,
      ];
      return;
    }
    if (!selectedTags.value.includes(option.value)) {
      selectedTags.value = [...selectedTags.value, option.value];
    }
  },
  onBackspaceEmpty: () => {
    const last = selectedTags.value.at(-1);
    if (!last) return false;
    removeTag(last);
    return true;
  },
  onEscapeClosed: () => {
    if (searchText.value) {
      searchText.value = "";
      clearKeyword();
    }
  },
});

const suggestionPanel = computed(() => ({
  open: isFilterMenuOpen.value,
  idPrefix: "chapter-filter",
  header: {
    icon: "ri-book-open-line",
    label: translate("reader.chapters.filterLabel"),
    ariaLabel: translate("common.search.tagSuggestions"),
  },
  groups: filterOptionGroups.value.map((group) => ({
    ...group,
    countText: translate(
      "common.counts.chapters",
      { count: group.count },
      group.count,
    ),
  })),
  activeIndex: activeFilterIndex.value,
  emptyText: activeFilterQuery.value?.query
    ? translate("common.search.noOptions", {
        p0: activeFilterQuery.value.query,
      })
    : translate("common.search.noFilters"),
  optionCount: filteredFilterOptions.value.length,
}));

const resetAll = () => {
  activeDimension.value = "";
  resetFilter();
  resetSearchText();
};

// 点击事件
const onClick = (newId) => {
  handleClick(handleAnyChapter, newId);
};
</script>
