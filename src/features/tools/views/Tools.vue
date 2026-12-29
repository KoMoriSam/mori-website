<template>
  <ContentPage
    eyebrow="Tool List"
    :title="translate('tools.title')"
    :description="translate('tools.description')"
    :metas-label="translate('tools.info')"
  >
    <template #meta>
      <CatalogMeta icon="ri-tools-line">
        {{ translate("tools.count", { count: formatNumber(TOOLS.length) }, TOOLS.length) }}
      </CatalogMeta>
      <CatalogMeta icon="ri-price-tag-3-line">
        {{
          translate(
            "common.counts.categories",
            { count: formatNumber(categoryCount) },
            categoryCount,
          )
        }}
      </CatalogMeta>
      <CatalogMeta v-if="localToolCount" icon="ri-device-line">
        {{
          translate(
            "common.counts.localTools",
            { count: formatNumber(localToolCount) },
            localToolCount,
          )
        }}
      </CatalogMeta>
      <CatalogMeta
        v-if="pausedCount"
        icon="ri-error-warning-line"
        class="text-warning"
      >
        {{
          translate(
            "common.counts.maintenance",
            { count: formatNumber(pausedCount) },
            pausedCount,
          )
        }}
      </CatalogMeta>
    </template>

    <CatalogSearchBar
      ref="searchBar"
      v-model="searchText"
      class="my-3.5 sm:my-6"
      input-id="tool-search"
      :label="translate('tools.searchLabel')"
      :placeholder="translate('tools.searchPlaceholder')"
      :chips="filterChips"
      results-id="tool-results"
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
          {{ translate("common.search.tagOnlyHint") }}
        </p>
      </template>

      <template v-if="layeredFilterGroups.length" #filter>
        <CatalogLayeredFilter
          :groups="layeredFilterGroups"
          :active-group="activeDimension"
          :selected-children="activeDimensionSelection"
          :primary-label="translate('tools.filterDimensions.label')"
          :secondary-label="translate('common.search.filterByCategory')"
          :reset-label="translate('common.search.resetFilter')"
          @update:active-group="activeDimension = $event"
          @update:selected-children="handleDimensionSelection"
        />
      </template>
    </CatalogSearchBar>

    <div
      class="mb-4 flex min-h-7 flex-wrap items-center justify-between gap-2 text-sm text-base-content/70"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <p class="flex flex-wrap items-center gap-x-1 gap-y-0">
        <I18nT
          :keypath="hasFilter ? 'tools.filteredSummary' : 'tools.summary'"
          :plural="filteredTools.length"
          tag="span"
          scope="global"
        >
          <template #count>
            <strong class="font-semibold text-base-content">{{
              formatNumber(filteredTools.length)
            }}</strong>
          </template>
        </I18nT>
        <I18nT
          v-if="keyword.trim()"
          keypath="common.search.keywordSummary"
          tag="span"
          scope="global"
          class="ml-2"
        >
          <template #keyword>
            <span class="badge badge-primary badge-soft badge-xs">{{
              keyword.trim()
            }}</span>
          </template>
        </I18nT>
      </p>
    </div>

    <section
      v-if="filteredTools.length"
      id="tool-results"
      class="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3 xl:gap-6"
      :aria-label="translate('tools.available')"
    >
      <CatalogCard
        v-for="tool in filteredTools"
        :key="tool.name"
        :to="canEnter(tool.name) ? tool.to : null"
        :role="canEnter(tool.name) ? undefined : 'button'"
        :tabindex="canEnter(tool.name) ? undefined : 0"
        :class="
          isPaused(tool.name)
            ? 'cursor-pointer border-warning/40 hover:border-warning/65 [&_[data-card-motion=actions]_.text-primary]:text-warning [&_[data-card-motion=cover]_img]:opacity-65 [&_[data-card-motion=cover]_img]:grayscale'
            : ''
        "
        :title="translate(tool.titleKey)"
        :cover="{
          src: tool.cover,
          icon: tool.icon,
          class: 'min-h-44 flex-1 sm:min-h-56',
        }"
        layout="responsive"
        :action="actionLabel(tool.name)"
        @click="onCardClick(tool)"
        @keydown.enter="onCardKeydown($event, tool)"
        @keydown.space="onCardKeydown($event, tool)"
      >
        <template #title>
          <HighlightedText :text="translate(tool.titleKey)" :keyword="keyword" />
        </template>
        <template #tags>
          <span
            v-if="isPaused(tool.name)"
            class="badge badge-warning badge-sm gap-1 font-medium"
          >
            <i class="ri-tools-line text-xs" aria-hidden="true"></i>
            {{ translate("common.moduleMaintenance.badge") }}
          </span>
          <CatalogBadge>
            <HighlightedText
              :text="translate(tool.categoryKey)"
              :keyword="keyword"
            />
          </CatalogBadge>
        </template>
        <template #description>
          <template v-if="isPaused(tool.name) && siteConfig.moduleNotice(tool.name)">
            <span class="font-medium text-warning">{{ siteConfig.moduleNotice(tool.name) }}</span>
            <span> · </span>
          </template>
          <HighlightedText
            :text="translate(tool.descriptionKey)"
            :keyword="keyword"
          />
        </template>
      </CatalogCard>
    </section>

    <div
      v-else
      id="tool-results"
      class="rounded-box border border-dashed border-base-300 bg-base-100 px-6 py-20 text-center"
    >
      <i
        class="ri-search-eye-line mb-4 block text-5xl text-base-content/25"
        aria-hidden="true"
      ></i>
      <h2 class="text-lg font-semibold">{{ translate("tools.noMatches") }}</h2>
      <p class="mt-2 text-sm text-base-content/50">
        {{ translate("tools.noMatchesHint") }}
      </p>
      <button
        type="button"
        class="btn btn-primary btn-soft mt-6"
        @click="resetAll"
      >
        <i class="ri-refresh-line" aria-hidden="true"></i>
        {{ translate("tools.clearFilters") }}
      </button>
    </div>
  </ContentPage>
</template>

<script setup>
import { computed, ref } from "vue";
import { Translation as I18nT } from "vue-i18n";
import CatalogLayeredFilter from "@/ui/controls/CatalogLayeredFilter.vue";
import CatalogSearchBar from "@/ui/controls/CatalogSearchBar.vue";
import HighlightedText from "@/ui/display/HighlightedText.vue";
import CatalogBadge from "@/ui/navigation/CatalogBadge.vue";
import CatalogCard from "@/ui/navigation/CatalogCard.vue";
import CatalogMeta from "@/ui/navigation/CatalogMeta.vue";
import ContentPage from "@/features/site/components/ContentPage.vue";
import { moriSession } from "@/features/auth/composables/useMoriAuth";
import { TOOLS } from "@/features/tools/catalog";
import { useCatalogFilter } from "@/core/composables/useCatalogFilter";
import { useFilterTokenInput } from "@/core/composables/useFilterTokenInput";
import { useLocale } from "@/i18n";
import { useSiteConfigStore } from "@/core/stores/site-config";

const FILTER_TRIGGERS = { "#": "category" };
const CATEGORY_TAGS = [
  ...new Set(TOOLS.map((tool) => `cat:${tool.categoryKey}`)),
];
const MODE_TAGS = ["mode:local", "mode:online"];
const CANONICAL_TAGS = [...CATEGORY_TAGS, ...MODE_TAGS];

const { t: translate, number: formatNumber } = useLocale();
const siteConfig = useSiteConfigStore();

const isPaused = (id) => !siteConfig.isModuleEnabled(id);
const canEnter = (id) => siteConfig.isModuleEnabled(id) || moriSession.isAdmin;
const actionLabel = (id) =>
  translate(canEnter(id) ? "tools.open" : "common.moduleMaintenance.viewDetails");

const categoryCount = computed(
  () => new Set(TOOLS.map((tool) => tool.categoryKey)).size,
);
const localToolCount = computed(
  () => TOOLS.filter((tool) => tool.localOnly).length,
);
const pausedCount = computed(
  () => TOOLS.filter((tool) => isPaused(tool.name)).length,
);

const getTagLabel = (tag) => {
  if (tag === "mode:local") return translate("tools.filterLocal");
  if (tag === "mode:online") return translate("tools.filterOnline");
  if (tag.startsWith("cat:")) return translate(tag.slice(4));
  return translate(tag);
};

const {
  keyword,
  selectedTags,
  tagCounts,
  advancedFilterCount,
  hasFilter,
  filteredItems: filteredTools,
  removeTag,
  clearKeyword,
  resetFilter,
} = useCatalogFilter(TOOLS, {
  syncUrl: true,
  routeActive: (route) => route.name === "tools",
  getTags: (tool) => [
    `cat:${tool.categoryKey}`,
    tool.localOnly ? "mode:local" : "mode:online",
  ],
  getTagGroup: (tag) => tag.split(":")[0],
  extraValidTags: CANONICAL_TAGS,
  sortTags: (a, b) => CANONICAL_TAGS.indexOf(a) - CANONICAL_TAGS.indexOf(b),
  getSearchFields: (tool) => ({
    title: translate(tool.titleKey),
    summary: translate(tool.descriptionKey),
    tags: [translate(tool.categoryKey)],
    content: [
      tool.name,
      ...(tool.searchKeywords || []),
      tool.localOnly
        ? translate("tools.filterLocal")
        : translate("tools.filterOnline"),
    ].join(" "),
  }),
});

const activeDimension = ref("");

const layeredFilterGroups = computed(() => {
  const groups = [];
  if (CATEGORY_TAGS.length) {
    groups.push({
      value: "category",
      label: translate("tools.filterDimensions.category"),
      children: CATEGORY_TAGS.map((tag) => ({
        value: tag,
        label: getTagLabel(tag),
      })),
    });
  }
  groups.push({
    value: "runtime",
    label: translate("tools.filterDimensions.runtime"),
    children: MODE_TAGS.map((tag) => ({
      value: tag,
      label: getTagLabel(tag),
    })),
  });
  return groups;
});

const activeDimensionTagPool = computed(() =>
  activeDimension.value === "category"
    ? CATEGORY_TAGS
    : activeDimension.value === "runtime"
      ? MODE_TAGS
      : [],
);

const activeDimensionSelection = computed(() =>
  selectedTags.value.filter((tag) => activeDimensionTagPool.value.includes(tag)),
);

const handleDimensionSelection = (values) => {
  const pool = new Set(activeDimensionTagPool.value);
  selectedTags.value = [
    ...selectedTags.value.filter((tag) => !pool.has(tag)),
    ...values,
  ];
};

const filterChips = computed(() =>
  selectedTags.value.map((tag) => ({
    key: `category-${tag}`,
    value: tag,
    label: getTagLabel(tag),
    removeLabel: translate("tools.removeCategory", {
      p0: getTagLabel(tag),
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
    return CANONICAL_TAGS
      .filter((tag) => !selected.has(tag))
      .filter((tag) => {
        if (!normalizedQuery) return true;
        return getTagLabel(tag)
          .normalize("NFKC")
          .toLocaleLowerCase()
          .includes(normalizedQuery);
      })
      .map((tag) => {
        const label = getTagLabel(tag);
        const count = tagCounts.value.get(tag) || 0;
        return {
          type: "category",
          value: tag,
          label,
          ariaLabel: label,
          groupKey: "",
          groupLabel: "",
          prefix: "#",
          count,
          countText: translate("common.counts.items", { count }, count),
        };
      });
  },
  onSelectOption: (option) => {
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
  idPrefix: "tool-filter",
  header: {
    icon: "ri-price-tag-3-line",
    label: translate("tools.chooseCategory"),
    ariaLabel: translate("tools.categorySuggestions"),
  },
  groups: filterOptionGroups.value.map((group) => ({
    ...group,
    countText: translate(
      "common.counts.items",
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

function onCardClick(tool) {
  if (!canEnter(tool.name)) siteConfig.notifyModuleMaintenance(tool.name, tool.to);
}

function onCardKeydown(event, tool) {
  if (canEnter(tool.name)) return;
  event.preventDefault();
  siteConfig.notifyModuleMaintenance(tool.name, tool.to);
}
</script>
