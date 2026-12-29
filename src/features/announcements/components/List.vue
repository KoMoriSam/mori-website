<template>
  <CatalogSearchBar
    v-if="loading || totalItemCount"
    ref="searchBar"
    v-model="searchText"
    class="my-3.5 sm:my-6"
    input-id="announcement-search"
    :label="t('announcements.searchLabel')"
    :placeholder="t('announcements.searchPlaceholder')"
    :chips="filterChips"
    results-id="announcement-list"
    :suggestions="suggestionPanel"
    :clear-label="t('common.search.clearFilters')"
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
        {{ t("common.search.enter") }} <kbd class="kbd kbd-xs">#</kbd>
        {{ t("announcements.tagHint") }}
        <kbd class="kbd kbd-xs">/</kbd>
        {{ t("common.search.yearHint") }}
      </p>
    </template>

    <template v-if="layeredFilterGroups.length" #filter>
      <CatalogLayeredFilter
        :groups="layeredFilterGroups"
        :active-group="activeDimension"
        :selected-children="activeDimensionSelection"
        :primary-label="t('announcements.filterDimensions.label')"
        :secondary-label="t('common.search.filterByTag')"
        :reset-label="t('common.search.resetFilter')"
        @update:active-group="activeDimension = $event"
        @update:selected-children="handleDimensionSelection"
      />
    </template>
  </CatalogSearchBar>

  <div class="border-b border-base-300">
    <div
      role="tablist"
      class="tabs tabs-border -mb-px flex-nowrap overflow-x-auto scrollbar-none [&::-webkit-scrollbar]:hidden"
    >
      <button
        v-for="(group, index) in filteredGroups"
        :id="group.key + '-tab'"
        :key="group.key"
        type="button"
        role="tab"
        class="tab shrink-0 whitespace-nowrap"
        :class="{ 'tab-active font-medium': tab === group.key }"
        :aria-selected="tab === group.key"
        :tabindex="tab === group.key ? 0 : -1"
        :disabled="editing"
        aria-controls="announcement-list"
        @click="tab = group.key"
        @keydown.left.prevent="selectTab(index - 1)"
        @keydown.right.prevent="selectTab(index + 1)"
      >
        {{ t("announcements." + group.label) }}
        <span v-if="!loading" class="ms-1.5 tabular-nums text-base-content/55">
          {{ group.items.length }}
        </span>
      </button>
    </div>
  </div>
  <section
    id="announcement-list"
    role="tabpanel"
    :aria-labelledby="tab + '-tab'"
    class="mt-4"
  >
    <ul
      v-if="loading"
      class="list rounded-box border border-base-300 bg-base-100"
      role="status"
      aria-busy="true"
    >
      <li class="sr-only">{{ t("announcements.loading") }}</li>
      <li v-for="index in 3" :key="index" class="list-row" aria-hidden="true">
        <div class="list-col-grow min-w-0 space-y-2">
          <div class="skeleton h-5 w-2/5"></div>
          <div class="skeleton h-4 w-4/5"></div>
          <div class="skeleton h-3.5 w-36"></div>
        </div>
      </li>
    </ul>
    <div
      v-else-if="!rows.length && !editing && hasFilter"
      class="my-4 rounded-box border border-dashed border-base-300 bg-base-100 px-6 py-16 text-center"
    >
      <i
        class="ri-search-eye-line mb-3 block text-4xl text-base-content/25"
        aria-hidden="true"
      ></i>
      <h2 class="text-base font-semibold">
        {{ t("announcements.noMatches") }}
      </h2>
      <p class="mt-1.5 text-sm text-base-content/50">
        {{ t("announcements.noMatchesHint") }}
      </p>
      <button
        type="button"
        class="btn btn-primary btn-soft btn-sm mt-5"
        @click="resetAll"
      >
        <i class="ri-refresh-line" aria-hidden="true"></i>
        {{ t("announcements.clearFilters") }}
      </button>
    </div>
    <div
      v-else-if="!rows.length && !editing"
      class="py-10 text-center text-sm text-base-content/60"
    >
      {{ t("announcements." + selected.empty) }}
    </div>
    <ul v-else class="list">
      <li v-if="editing && !editingId" class="list-row">
        <div class="list-col-grow min-w-0"><slot name="editor" /></div>
      </li>
      <li
        v-for="item in rows"
        :key="item.id"
        class="list-row items-center px-0"
        :class="editingId === item.id ? '' : 'group isolate transition-colors'"
      >
        <div v-if="editingId === item.id" class="list-col-grow min-w-0">
          <slot name="editor" />
        </div>
        <template v-else>
          <RouterLink
            :to="{
              name: 'announcement-detail',
              params: { announcementId: item.id },
            }"
            class="list-col-grow min-w-0 wrap-anywhere after:absolute after:inset-0"
            :inert="editing"
            @click="emit('navigate', item)"
          >
            <div class="flex flex-wrap items-center gap-2">
              <h2
                class="min-w-0 font-serif text-lg font-semibold transition-colors group-hover:text-primary"
              >
                <HighlightedText :text="item.title" :keyword="keyword" />
              </h2>
              <NoticeBadges
                :announcement="item"
                :read="isRead(item)"
                size="sm"
                hide-default-tone
              />
              <span v-if="!isRead(item)" class="sr-only">{{
                t("announcements.unread")
              }}</span>
            </div>
            <p class="mt-1 text-sm leading-relaxed text-base-content/70">
              <HighlightedText :text="item.summary" :keyword="keyword" />
            </p>
            <div
              class="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs tabular-nums text-base-content/55 sm:text-sm"
            >
              <span class="inline-flex items-center gap-1">
                <i
                  :class="
                    tab === 'scheduled' ? 'ri-time-line' : 'ri-calendar-line'
                  "
                  aria-hidden="true"
                ></i>
                <time :datetime="item.startsAt">
                  {{ formatAnnouncementDate(item.startsAt, true, locale) }}
                </time>
              </span>
              <span v-if="item.endsAt" class="inline-flex items-center gap-1">
                {{ t("common.modal.to") }}
                <time :datetime="item.endsAt">
                  {{ formatAnnouncementDate(item.endsAt, true, locale) }}
                </time>
              </span>
            </div>
          </RouterLink>
          <div v-if="admin" class="relative z-1 shrink-0">
            <Tooltip :text="t('auth.editAnnouncement')">
              <button
                type="button"
                class="btn btn-ghost btn-square btn-sm"
                :aria-label="t('auth.editAnnouncement') + ' · ' + item.title"
                :data-edit-announcement="item.id"
                :disabled="editing || busy"
                @click="emit('edit', item, $event)"
              >
                <i class="ri-edit-line" aria-hidden="true"></i>
              </button>
            </Tooltip>
          </div>
          <i
            v-else
            class="ri-arrow-right-s-line shrink-0 text-xl text-base-content/45 transition-transform group-hover:translate-x-0.5"
            aria-hidden="true"
          ></i>
        </template>
      </li>
    </ul>
  </section>
</template>

<script setup>
import { computed, nextTick, ref } from "vue";
import { useLocale } from "@/i18n";
import CatalogLayeredFilter from "@/ui/controls/CatalogLayeredFilter.vue";
import CatalogSearchBar from "@/ui/controls/CatalogSearchBar.vue";
import HighlightedText from "@/ui/display/HighlightedText.vue";
import Tooltip from "@/ui/display/Tooltip.vue";
import { useCatalogFilter } from "@/core/composables/useCatalogFilter";
import { useFilterTokenInput } from "@/core/composables/useFilterTokenInput";
import { normalizeArticleDate } from "@/core/utils/content-meta";
import { useAnnouncementStore } from "../store";
import { announcementToneKey, formatAnnouncementDate } from "../utils/format";
import NoticeBadges from "./NoticeBadges.vue";

const FILTER_TRIGGERS = { "#": "tag", "/": "year" };
const TONE_TAGS = ["tone:info", "tone:warning", "tone:error"];
const STATUS_TAGS = ["flag:unread", "flag:pinned", "flag:important"];
const CANONICAL_TAGS = [...TONE_TAGS, ...STATUS_TAGS];

const props = defineProps({
  groups: { type: Array, required: true },
  loading: Boolean,
  admin: Boolean,
  busy: Boolean,
  editing: Boolean,
  editingId: String,
});
const tab = defineModel({ type: String, required: true });
const emit = defineEmits(["edit", "navigate"]);
const { t, locale } = useLocale();
const store = useAnnouncementStore();

const allItems = computed(() =>
  props.groups.flatMap((group) =>
    group.items.map((item) => ({ ...item, __groupKey: group.key })),
  ),
);
const totalItemCount = computed(() => allItems.value.length);

const getTagLabel = (tag) => {
  if (tag === "flag:unread") return t("announcements.unread");
  if (tag === "flag:pinned") return t("common.badges.pinned");
  if (tag === "flag:important") return t("common.badges.important");
  if (tag.startsWith("tone:")) {
    const tone = tag.slice(5);
    return t(announcementToneKey[tone] || announcementToneKey.info);
  }
  return tag;
};

const getItemTags = (item) => {
  const tags = [];
  if (item.__groupKey === "active" && !store.isRead(item)) {
    tags.push("flag:unread");
  }
  if (item.pinned) tags.push("flag:pinned");
  if (item.priority === "important") tags.push("flag:important");
  if (item.tone) tags.push(`tone:${item.tone}`);
  return tags;
};

const {
  keyword,
  selectedTags,
  selectedYears,
  tagCounts,
  yearCounts,
  allYears,
  advancedFilterCount,
  hasFilter,
  filteredItems,
  removeTag,
  removeYear,
  clearKeyword,
  resetFilter,
} = useCatalogFilter(allItems, {
  syncUrl: true,
  routeActive: (route) => route.name === "announcements",
  getTags: getItemTags,
  getTagGroup: (tag) => tag.split(":")[0],
  extraValidTags: CANONICAL_TAGS,
  getYear: (item) => normalizeArticleDate(item.startsAt).slice(0, 4),
  sortTags: (a, b) => CANONICAL_TAGS.indexOf(a) - CANONICAL_TAGS.indexOf(b),
  getSearchFields: (item) => ({
    title: item.title,
    summary: item.summary,
    tags: getItemTags(item).map(getTagLabel),
    content: item.body || "",
  }),
});

const matchedIdSet = computed(
  () => new Set(filteredItems.value.map((item) => `${item.__groupKey}:${item.id}`)),
);

const filteredGroups = computed(() =>
  props.groups.map((group) => ({
    ...group,
    items: hasFilter.value
      ? group.items.filter((item) =>
          matchedIdSet.value.has(`${group.key}:${item.id}`),
        )
      : group.items,
  })),
);

const selected = computed(
  () =>
    filteredGroups.value.find((group) => group.key === tab.value) ??
    filteredGroups.value[0],
);
const rows = computed(() => selected.value?.items || []);
const isRead = (item) => tab.value !== "active" || store.isRead(item);

const activeDimension = ref("");

const layeredFilterGroups = computed(() => {
  const groups = [
    {
      value: "tone",
      label: t("announcements.filterDimensions.tone"),
      children: TONE_TAGS.map((tag) => ({
        value: tag,
        label: getTagLabel(tag),
      })),
    },
    {
      value: "status",
      label: t("announcements.filterDimensions.status"),
      children: STATUS_TAGS.map((tag) => ({
        value: tag,
        label: getTagLabel(tag),
      })),
    },
  ];

  if (allYears.value.length) {
    groups.push({
      value: "year",
      label: t("announcements.filterDimensions.year"),
      children: allYears.value.map((year) => ({ value: year, label: year })),
    });
  }

  return groups;
});

const activeDimensionSelection = computed(() => {
  if (activeDimension.value === "year") return selectedYears.value;
  if (activeDimension.value === "status") {
    return selectedTags.value.filter((tag) => STATUS_TAGS.includes(tag));
  }
  if (activeDimension.value === "tone") {
    return selectedTags.value.filter((tag) => TONE_TAGS.includes(tag));
  }
  return [];
});

const handleDimensionSelection = (values) => {
  if (activeDimension.value === "year") {
    selectedYears.value = values;
    return;
  }
  const pool = new Set(
    activeDimension.value === "status" ? STATUS_TAGS : TONE_TAGS,
  );
  selectedTags.value = [
    ...selectedTags.value.filter((tag) => !pool.has(tag)),
    ...values,
  ];
};

const filterChips = computed(() => [
  ...selectedTags.value.map((tag) => ({
    key: `tag-${tag}`,
    type: "tag",
    value: tag,
    label: getTagLabel(tag),
    removeLabel: t("common.search.removeFilter", { p0: getTagLabel(tag) }),
    badgeClass: "badge-primary badge-soft",
  })),
  ...selectedYears.value.map((year) => ({
    key: `year-${year}`,
    type: "year",
    value: year,
    label: year,
    removeLabel: t("common.search.removeYear", { p0: year }),
    badgeClass: "badge-secondary badge-soft",
  })),
]);

const handleRemoveChip = (chip) => {
  if (chip.type === "tag") removeTag(chip.value);
  else if (chip.type === "year") removeYear(chip.value);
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
  getOptions: (filterQuery, normalizedQuery) => {
    if (filterQuery.type === "tag") {
      const selectedSet = new Set(selectedTags.value);
      return CANONICAL_TAGS
        .filter((tag) => !selectedSet.has(tag))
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
            type: "tag",
            value: tag,
            label,
            ariaLabel: label,
            groupKey: "",
            groupLabel: "",
            prefix: "#",
            count,
            countText: t("common.counts.items", { count }, count),
          };
        });
    }

    const selectedSet = new Set(selectedYears.value);
    return allYears.value
      .filter((year) => !selectedSet.has(year))
      .filter((year) => !normalizedQuery || year.includes(normalizedQuery))
      .map((year) => {
        const count = yearCounts.value.get(year) || 0;
        return {
          type: "year",
          value: year,
          label: year,
          ariaLabel: t("common.search.year", { p0: year }),
          groupKey: "",
          groupLabel: "",
          prefix: "/",
          count,
          countText: t("common.counts.items", { count }, count),
        };
      });
  },
  onSelectOption: (option) => {
    if (option.type === "tag" && !selectedTags.value.includes(option.value)) {
      selectedTags.value = [...selectedTags.value, option.value];
    }
    if (option.type === "year" && !selectedYears.value.includes(option.value)) {
      selectedYears.value = [...selectedYears.value, option.value];
    }
  },
  onBackspaceEmpty: () => {
    const lastYear = selectedYears.value.at(-1);
    if (lastYear) {
      removeYear(lastYear);
      return true;
    }
    const lastTag = selectedTags.value.at(-1);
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

const suggestionPanel = computed(() => ({
  open: isFilterMenuOpen.value,
  idPrefix: "announcement-filter",
  header:
    activeFilterQuery.value?.type === "tag"
      ? {
          icon: "ri-price-tag-3-line",
          label: t("announcements.chooseTags"),
          ariaLabel: t("common.search.tagSuggestions"),
        }
      : {
          icon: "ri-calendar-line",
          label: t("common.search.chooseYear"),
          ariaLabel: t("common.search.yearSuggestions"),
        },
  groups: filterOptionGroups.value.map((group) => ({
    ...group,
    countText: t("common.counts.items", { count: group.count }, group.count),
  })),
  activeIndex: activeFilterIndex.value,
  emptyText: activeFilterQuery.value?.query
    ? t("common.search.noOptions", { p0: activeFilterQuery.value.query })
    : t("common.search.noFilters"),
  optionCount: filteredFilterOptions.value.length,
}));

const resetAll = () => {
  activeDimension.value = "";
  resetFilter();
  resetSearchText();
};

async function selectTab(index) {
  const groups = props.groups;
  tab.value = groups[(index + groups.length) % groups.length].key;
  await nextTick();
  document.getElementById(tab.value + "-tab")?.focus();
}
</script>
