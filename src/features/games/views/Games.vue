<template>
  <ContentPage
    eyebrow="Board Games"
    :title="t('games.title')"
    :description="t('games.description')"
    :metas-label="t('games.info')"
  >
    <template #meta>
      <CatalogMeta icon="ri-gamepad-line">
        {{ t("games.count", { count: formatNumber(GAMES.length) }, GAMES.length) }}
      </CatalogMeta>
      <CatalogMeta icon="ri-group-line">
        {{
          t("games.playerRange", {
            min: formatNumber(playerRange.min),
            max: formatNumber(playerRange.max),
          })
        }}
      </CatalogMeta>
      <CatalogMeta icon="ri-wifi-line">
        {{ t("games.realtimeOnline") }}
      </CatalogMeta>
      <CatalogMeta
        v-if="pausedCount"
        icon="ri-error-warning-line"
        class="text-warning"
      >
        {{
          t(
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
      input-id="game-search"
      :label="t('games.searchLabel')"
      :placeholder="t('games.searchPlaceholder')"
      :chips="filterChips"
      results-id="game-results"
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
          {{ t("common.search.tagOnlyHint") }}
        </p>
      </template>

      <template v-if="layeredFilterGroups.length" #filter>
        <CatalogLayeredFilter
          :groups="layeredFilterGroups"
          :active-group="activeDimension"
          :selected-children="activeDimensionSelection"
          :primary-label="t('games.filterDimensions.label')"
          :secondary-label="t('common.search.filterByCategory')"
          :reset-label="t('common.search.resetFilter')"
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
          :keypath="hasFilter ? 'games.filteredSummary' : 'games.summary'"
          :plural="filteredGames.length"
          tag="span"
          scope="global"
        >
          <template #count>
            <strong class="font-semibold text-base-content">{{
              formatNumber(filteredGames.length)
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
      v-if="filteredGames.length"
      id="game-results"
      class="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3 xl:gap-6"
      :aria-label="t('games.available')"
    >
      <CatalogCard
        v-for="game in filteredGames"
        :key="game.id"
        :to="canEnter(game.id) ? { name: game.name } : null"
        :role="canEnter(game.id) ? undefined : 'button'"
        :tabindex="canEnter(game.id) ? undefined : 0"
        :class="
          isPaused(game.id)
            ? 'cursor-pointer border-warning/40 hover:border-warning/65 [&_[data-card-motion=actions]_.text-primary]:text-warning [&_[data-card-motion=cover]_img]:opacity-65 [&_[data-card-motion=cover]_img]:grayscale'
            : ''
        "
        :title="t(game.titleKey)"
        :cover="{
          src: game.cover,
          icon: game.icon,
          class: 'min-h-44 flex-1 sm:min-h-56',
        }"
        layout="responsive"
        :action="actionLabel(game.id)"
        @click="onCardClick(game)"
        @keydown.enter="onCardKeydown($event, game)"
        @keydown.space="onCardKeydown($event, game)"
      >
        <template #title>
          <HighlightedText :text="t(game.titleKey)" :keyword="keyword" />
        </template>
        <template #tags>
          <span
            v-if="isPaused(game.id)"
            class="badge badge-warning badge-sm gap-1 font-medium"
          >
            <i class="ri-tools-line text-xs" aria-hidden="true"></i>
            {{ t("common.moduleMaintenance.badge") }}
          </span>
          <CatalogBadge
            v-for="info in game.metadata"
            :key="info.labelKey"
            :icon="info.icon"
          >
            <HighlightedText :text="t(info.labelKey)" :keyword="keyword" />
          </CatalogBadge>
        </template>
        <template #description>
          <template
            v-if="isPaused(game.id) && siteConfig.moduleNotice(game.id)"
          >
            <span class="font-medium text-warning">{{
              siteConfig.moduleNotice(game.id)
            }}</span>
            <span> · </span>
          </template>
          <HighlightedText
            :text="t(game.descriptionKey)"
            :keyword="keyword"
          />
        </template>
        <template #meta>
          <span class="flex min-w-0 max-w-full items-center gap-1.5">
            <i class="ri-group-line shrink-0" aria-hidden="true"></i>
            <span class="min-w-0 wrap-break-word">{{
              t("games.playerRange", {
                min: game.minPlayers,
                max: game.maxPlayers,
              })
            }}</span>
          </span>
        </template>
      </CatalogCard>
    </section>

    <div
      v-else
      id="game-results"
      class="rounded-box border border-dashed border-base-300 bg-base-100 px-6 py-20 text-center"
    >
      <i
        class="ri-search-eye-line mb-4 block text-5xl text-base-content/25"
        aria-hidden="true"
      ></i>
      <h2 class="text-lg font-semibold">{{ t("games.noMatches") }}</h2>
      <p class="mt-2 text-sm text-base-content/50">
        {{ t("games.noMatchesHint") }}
      </p>
      <button
        type="button"
        class="btn btn-primary btn-soft mt-6"
        @click="resetAll"
      >
        <i class="ri-refresh-line" aria-hidden="true"></i>
        {{ t("games.clearFilters") }}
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
import {
  GAME_GENRE_LABEL_KEYS,
  GAME_PLAYER_TIERS,
  GAMES,
  getGamePlayerTiers,
} from "@/features/games/catalog";
import { useCatalogFilter } from "@/core/composables/useCatalogFilter";
import { useFilterTokenInput } from "@/core/composables/useFilterTokenInput";
import { useLocale } from "@/i18n";
import { useSiteConfigStore } from "@/core/stores/site-config";

const FILTER_TRIGGERS = { "#": "genre" };
const PLAYER_TIER_MAP = new Map(
  GAME_PLAYER_TIERS.map((tier) => [tier.id, tier]),
);
const PLAYER_TAGS = GAME_PLAYER_TIERS.map((tier) => tier.id);
const GENRE_TAGS = [
  ...new Set(
    GAMES.flatMap((game) => (game.genres || []).map((genre) => `genre:${genre}`)),
  ),
];
const CANONICAL_TAGS = [...PLAYER_TAGS, ...GENRE_TAGS];

const { t, number: formatNumber } = useLocale();
const siteConfig = useSiteConfigStore();

const isPaused = (id) => !siteConfig.isModuleEnabled(id);
const canEnter = (id) => siteConfig.isModuleEnabled(id) || moriSession.isAdmin;
const actionLabel = (id) =>
  t(canEnter(id) ? "games.play" : "common.moduleMaintenance.viewDetails");

const playerRange = computed(() => ({
  min: Math.min(...GAMES.map((game) => game.minPlayers)),
  max: Math.max(...GAMES.map((game) => game.maxPlayers)),
}));
const pausedCount = computed(
  () => GAMES.filter((game) => isPaused(game.id)).length,
);

const getTagLabel = (tag) => {
  const tier = PLAYER_TIER_MAP.get(tag);
  if (tier) return t(tier.labelKey);
  if (tag.startsWith("genre:")) {
    const genre = tag.slice(6);
    const key = GAME_GENRE_LABEL_KEYS[genre];
    return key ? t(key) : genre;
  }
  return tag;
};

const {
  keyword,
  selectedTags,
  tagCounts,
  advancedFilterCount,
  hasFilter,
  filteredItems: filteredGames,
  removeTag,
  clearKeyword,
  resetFilter,
} = useCatalogFilter(GAMES, {
  syncUrl: true,
  routeActive: (route) => route.name === "games",
  getTags: (game) => [
    ...getGamePlayerTiers(game),
    ...(game.genres || []).map((genre) => `genre:${genre}`),
  ],
  getTagGroup: (tag) => tag.split(":")[0],
  extraValidTags: CANONICAL_TAGS,
  sortTags: (a, b) => CANONICAL_TAGS.indexOf(a) - CANONICAL_TAGS.indexOf(b),
  getSearchFields: (game) => ({
    title: t(game.titleKey),
    summary: t(game.descriptionKey),
    tags: [
      ...(game.metadata || []).map((info) => t(info.labelKey)),
      ...getGamePlayerTiers(game).map(getTagLabel),
      ...(game.genres || []).map((genre) => getTagLabel(`genre:${genre}`)),
    ],
    content: [
      game.id,
      t("games.playerRange", { min: game.minPlayers, max: game.maxPlayers }),
      ...(game.searchKeywords || []),
    ].join(" "),
  }),
});

const activeDimension = ref("");

const layeredFilterGroups = computed(() => {
  const groups = [
    {
      value: "players",
      label: t("games.filterDimensions.players"),
      children: PLAYER_TAGS.map((tag) => ({
        value: tag,
        label: getTagLabel(tag),
      })),
    },
  ];
  if (GENRE_TAGS.length) {
    groups.push({
      value: "genre",
      label: t("games.filterDimensions.genre"),
      children: GENRE_TAGS.map((tag) => ({
        value: tag,
        label: getTagLabel(tag),
      })),
    });
  }
  return groups;
});

const activeDimensionTagPool = computed(() =>
  activeDimension.value === "players"
    ? PLAYER_TAGS
    : activeDimension.value === "genre"
      ? GENRE_TAGS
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
    key: `genre-${tag}`,
    value: tag,
    label: getTagLabel(tag),
    removeLabel: t("games.removeGenre", { p0: getTagLabel(tag) }),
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
          type: "genre",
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
  idPrefix: "game-filter",
  header: {
    icon: "ri-price-tag-3-line",
    label: t("games.chooseGenre"),
    ariaLabel: t("games.genreSuggestions"),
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

function onCardClick(game) {
  if (!canEnter(game.id))
    siteConfig.notifyModuleMaintenance(game.id, `/games/${game.id}`);
}

function onCardKeydown(event, game) {
  if (canEnter(game.id)) return;
  event.preventDefault();
  siteConfig.notifyModuleMaintenance(game.id, `/games/${game.id}`);
}
</script>
