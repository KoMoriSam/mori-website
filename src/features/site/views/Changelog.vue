<template>
  <ContentPage eyebrow="Release Notes & Maintenance" :title="translate('changelog.title')">
    <template #meta>
      <template v-if="totalVersions">
        <CatalogMeta icon="ri-git-commit-line">
          {{ translate("changelog.current") }} {{ latestVersion }}
        </CatalogMeta>
        <CatalogMeta icon="ri-git-branch-line">
          {{
            translate(
              "changelog.releasesCount",
              { count: formatNumber(totalVersions) },
              totalVersions,
            )
          }}
        </CatalogMeta>
        <CatalogMeta icon="ri-list-check-2">
          {{
            translate(
              "changelog.changesCount",
              { count: formatNumber(totalChanges) },
              totalChanges,
            )
          }}
        </CatalogMeta>
        <CatalogMeta
          v-if="latestReleaseDate"
          icon="ri-calendar-line"
          tag="time"
          :datetime="latestReleaseDate"
        >
          {{
            translate("changelog.lastUpdated", {
              date: formatDate(latestReleaseDate),
            })
          }}
        </CatalogMeta>
      </template>
      <template v-else-if="loading">
        <span
          class="skeleton h-4 w-24 motion-reduce:animate-none"
          aria-hidden="true"
        ></span>
        <span
          class="skeleton h-4 w-20 motion-reduce:animate-none"
          aria-hidden="true"
        ></span>
        <span
          class="skeleton h-4 w-28 motion-reduce:animate-none"
          aria-hidden="true"
        ></span>
      </template>
    </template>

    <section
      v-if="error && !totalVersions"
      class="alert alert-error alert-soft my-8 sm:alert-horizontal"
      role="alert"
    >
      <i class="ri-error-warning-line text-xl" aria-hidden="true"></i>
      <div class="min-w-0 flex-1">
        <h2 class="font-semibold">{{ translate("changelog.loadFailed") }}</h2>
        <p class="text-sm opacity-80">{{ errorMessage }}</p>
      </div>
      <button type="button" class="btn btn-sm" @click="refreshChangelog">
        <i class="ri-refresh-line" aria-hidden="true"></i>
        {{ translate("announcements.reload") }}
      </button>
    </section>

    <section
      v-else-if="!loading && !totalVersions"
      class="my-8 rounded-box border border-base-300 bg-base-200/40 px-6 py-16 text-center"
    >
      <i
        class="ri-file-history-line text-3xl text-base-content/40"
        aria-hidden="true"
      ></i>
      <h2 class="mt-3 font-serif text-xl font-semibold">
        {{ translate("changelog.empty") }}
      </h2>
      <p class="mt-1 text-sm text-base-content/60">
        {{ translate("changelog.emptyHint") }}
      </p>
    </section>

    <template v-else>
      <CatalogSearchBar
        ref="searchBar"
        v-model="searchText"
        class="my-3.5 sm:my-6"
        input-id="changelog-search"
        :label="translate('changelog.searchLabel')"
        :placeholder="translate('changelog.searchPlaceholder')"
        :chips="filterChips"
        results-id="changelog-results"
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
            {{ translate("changelog.typeHint") }}
            <kbd class="kbd kbd-xs">/</kbd>
            {{ translate("common.search.yearHint") }}
          </p>
        </template>

        <template v-if="layeredFilterGroups.length" #filter>
          <CatalogLayeredFilter
            :groups="layeredFilterGroups"
            :active-group="activeDimension"
            :selected-children="activeDimensionSelection"
            :primary-label="translate('changelog.filterDimensions.label')"
            :secondary-label="translate('common.search.changeTypes')"
            :reset-label="translate('common.search.resetFilter')"
            @update:active-group="activeDimension = $event"
            @update:selected-children="handleDimensionSelection"
          />
        </template>
      </CatalogSearchBar>

      <div
        v-if="!loading && hasFilter"
        class="mb-4 flex min-h-7 flex-wrap items-center justify-between gap-2 text-sm text-base-content/70"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <p class="flex flex-wrap items-center gap-x-1 gap-y-0">
          <I18nT
            keypath="changelog.filteredSummary"
            :plural="filteredReleases.length"
            tag="span"
            scope="global"
          >
            <template #count>
              <strong class="font-semibold text-base-content">{{
                formatNumber(filteredReleases.length)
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

      <div
        v-if="loading && !totalVersions"
        id="changelog-results"
        class="space-y-8 py-4"
        role="status"
        aria-busy="true"
      >
        <span class="sr-only">{{
          translate("common.navigationStatus.loading")
        }}</span>
        <div
          class="grid grid-cols-[1.5rem_minmax(0,1fr)] items-center gap-3 md:grid-cols-[10rem_2rem_minmax(0,1fr)] md:gap-4"
          aria-hidden="true"
        >
          <div class="hidden md:block"></div>
          <div class="skeleton size-8 rounded-full motion-reduce:animate-none"></div>
          <div class="skeleton h-9 w-32 motion-reduce:animate-none"></div>
        </div>
        <div
          v-for="index in 2"
          :key="index"
          class="grid grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-3 md:grid-cols-[10rem_2rem_minmax(0,1fr)] md:gap-4"
          aria-hidden="true"
        >
          <div class="hidden space-y-2 pt-4 md:block">
            <div class="skeleton ms-auto h-7 w-20 motion-reduce:animate-none"></div>
            <div class="skeleton ms-auto h-4 w-28 motion-reduce:animate-none"></div>
          </div>
          <div class="skeleton mt-5 size-8 rounded-full motion-reduce:animate-none"></div>
          <div class="card card-border bg-base-100">
            <div class="card-body gap-4 p-5 sm:p-7">
              <div class="skeleton h-5 w-4/5 motion-reduce:animate-none"></div>
              <div class="skeleton h-4 w-full motion-reduce:animate-none"></div>
              <div class="skeleton h-4 w-2/3 motion-reduce:animate-none"></div>
              <div class="skeleton h-20 w-full motion-reduce:animate-none"></div>
            </div>
          </div>
        </div>
      </div>

      <div
        v-else-if="!groupedLogs.length"
        id="changelog-results"
        class="my-6 rounded-box border border-dashed border-base-300 bg-base-100 px-6 py-20 text-center"
      >
        <i
          class="ri-search-eye-line mb-4 block text-5xl text-base-content/25"
          aria-hidden="true"
        ></i>
        <h2 class="text-lg font-semibold">
          {{ translate("changelog.noMatches") }}
        </h2>
        <p class="mt-2 text-sm text-base-content/50">
          {{ translate("changelog.noMatchesHint") }}
        </p>
        <button
          type="button"
          class="btn btn-primary btn-soft mt-6"
          @click="resetAll"
        >
          <i class="ri-refresh-line" aria-hidden="true"></i>
          {{ translate("changelog.clearFilters") }}
        </button>
      </div>

      <div
        v-else
        id="changelog-results"
        class="min-w-0 space-y-6 py-2 sm:space-y-10 sm:py-4"
      >
        <details
          v-for="group in groupedLogs"
          :id="`year-${group.year}`"
          :key="group.year"
          class="collapse group scroll-mt-24 overflow-visible bg-transparent"
          :open="hasFilter || isYearOpen(group.year)"
          @toggle="setYearOpen(group.year, $event.target.open)"
        >
          <summary
            class="collapse-title min-h-0 list-none p-0 [&::-webkit-details-marker]:hidden"
            :aria-controls="`year-releases-${group.year}`"
          >
            <span
              class="grid grid-cols-[1.5rem_minmax(0,1fr)] items-center gap-3 md:grid-cols-[10rem_2rem_minmax(0,1fr)] md:gap-4"
            >
              <span class="hidden text-right md:block">
                <span class="text-xs text-base-content/45">
                  {{
                    translate(
                      "changelog.versionsCount",
                      { count: group.releases.length },
                      group.releases.length,
                    )
                  }}
                </span>
              </span>
              <span
                class="flex size-6 items-center justify-center rounded-full border border-base-300 bg-base-200 md:size-8"
                aria-hidden="true"
              >
                <i class="ri-history-line text-sm text-base-content/55"></i>
              </span>
              <span class="flex min-w-0 items-center gap-4">
                <span class="font-serif text-3xl font-semibold">
                  {{ group.year }}
                </span>
                <span class="text-sm text-base-content/45 md:hidden">
                  {{
                    translate(
                      "changelog.versionsCount",
                      { count: group.releases.length },
                      group.releases.length,
                    )
                  }}
                </span>
                <span class="h-px flex-1 bg-base-300"></span>
                <i
                  class="ri-arrow-down-s-line text-xl text-base-content/50 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
                  aria-hidden="true"
                ></i>
              </span>
            </span>
          </summary>

          <div
            :id="`year-releases-${group.year}`"
            class="collapse-content px-0! pb-0! pt-8!"
          >
            <ol
              class="relative grid gap-6 before:absolute before:inset-y-0 before:left-3 before:w-px before:bg-base-300 md:before:left-48"
            >
              <li
                v-for="release in group.releases"
                :id="`version-${release.version}`"
                :key="release.version"
                class="relative grid scroll-mt-24 grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-3 md:grid-cols-[10rem_2rem_minmax(0,1fr)] md:gap-4"
              >
                <header class="hidden pt-5 text-right md:block">
                  <div class="flex items-center justify-end gap-2">
                    <span
                      v-if="release.version === latestVersion"
                      class="badge badge-primary badge-sm"
                    >
                      {{ translate("changelog.latest") }}
                    </span>
                    <h3 class="font-serif text-2xl font-bold">
                      <HighlightedText
                        :text="release.version"
                        :keyword="keyword"
                      />
                    </h3>
                  </div>
                  <time
                    :datetime="release.date"
                    class="mt-1 block text-sm text-base-content/55"
                  >
                    {{ formatDate(release.date) }}
                  </time>
                  <p class="mt-1 text-xs text-base-content/40">
                    {{
                      translate(
                        "changelog.changesCount",
                        { count: release.changeCount },
                        release.changeCount,
                      )
                    }}
                  </p>
                </header>

                <div
                  class="relative z-1 mt-5 flex size-6 items-center justify-center rounded-full border border-base-300 bg-base-100 md:size-8"
                  :class="{
                    'border-primary bg-primary text-primary-content':
                      release.version === latestVersion,
                  }"
                  aria-hidden="true"
                >
                  <i
                    :class="
                      release.version === latestVersion
                        ? 'ri-sparkling-2-fill'
                        : 'ri-checkbox-blank-circle-fill text-[0.4rem] text-base-content/35'
                    "
                  ></i>
                </div>

                <article
                  class="card card-border min-w-0 bg-base-100 transition-[border-color,transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:border-base-content/25 hover:shadow-sm motion-reduce:transform-none motion-reduce:transition-none"
                  :class="{
                    'border-primary/40 bg-primary/5':
                      release.version === latestVersion,
                  }"
                >
                  <div class="card-body gap-0 p-5 sm:p-7">
                    <header
                      class="flex flex-wrap items-start justify-between gap-3 border-b border-base-300 pb-4 md:hidden"
                    >
                      <div class="flex flex-wrap items-center gap-2">
                        <h3 class="font-serif text-2xl font-bold">
                          <HighlightedText
                            :text="release.version"
                            :keyword="keyword"
                          />
                        </h3>
                        <span
                          v-if="release.version === latestVersion"
                          class="badge badge-primary badge-sm"
                        >
                          {{ translate("changelog.latest") }}
                        </span>
                      </div>
                      <div class="text-right text-xs text-base-content/50">
                        <time :datetime="release.date" class="block">
                          {{ formatDate(release.date) }}
                        </time>
                        <span>{{
                          translate(
                            "changelog.changesCount",
                            { count: release.changeCount },
                            release.changeCount,
                          )
                        }}</span>
                      </div>
                    </header>

                    <p
                      class="pt-4 pb-4 text-sm leading-relaxed text-base-content/65 sm:text-base md:pt-0"
                    >
                      <span lang="zh-CN">
                        <HighlightedText
                          :text="release.summary"
                          :keyword="keyword"
                        />
                      </span>
                    </p>

                    <Renderer
                      v-if="release.intro"
                      lang="zh-CN"
                      mode="standard"
                      prose-size="sm"
                      :content="release.intro"
                      :content-id="`changelog-${release.version}-intro`"
                      :manage-route-anchor="false"
                      class="mb-4 max-w-none"
                    />

                    <div
                      class="divide-y divide-base-300 border-t border-base-300"
                    >
                      <section
                        v-for="changeGroup in release.groups"
                        :key="changeGroup.type"
                        class="grid gap-3 py-5 last:pb-0 md:grid-cols-[3rem_minmax(0,1fr)] md:gap-5"
                      >
                        <span
                          class="badge badge-sm font-semibold md:my-2"
                          :class="[
                            { 'badge-soft': release.version !== latestVersion },
                            typeBadgeClass(changeGroup.type),
                          ]"
                        >
                          {{ localizeText(typeText(changeGroup.type)) }}
                        </span>
                        <Renderer
                          lang="zh-CN"
                          mode="standard"
                          prose-size="sm"
                          :content="changeGroup.markdown"
                          :content-id="`changelog-${release.version}-${changeGroup.type}`"
                          :manage-route-anchor="false"
                          class="max-w-none min-w-0"
                        />
                      </section>
                    </div>

                    <div
                      v-if="release.note || release.warning"
                      class="alert alert-soft mt-6 items-start"
                      :class="release.warning ? 'alert-warning' : ''"
                      role="note"
                    >
                      <i
                        :class="
                          release.warning
                            ? 'ri-alert-line'
                            : 'ri-information-line'
                        "
                        aria-hidden="true"
                      ></i>
                      <div class="min-w-0 flex-1">
                        <p class="text-sm font-semibold">
                          {{
                            release.warning
                              ? translate("changelog.beforeUpgrading")
                              : translate("changelog.releaseNotes")
                          }}
                        </p>
                        <Renderer
                          lang="zh-CN"
                          mode="standard"
                          prose-size="sm"
                          :content="release.warning || release.note"
                          :content-id="`changelog-${release.version}-notice`"
                          :manage-route-anchor="false"
                          class="mt-1 max-w-none"
                        />
                      </div>
                    </div>
                  </div>
                </article>
              </li>
            </ol>
          </div>
        </details>
      </div>
    </template>
  </ContentPage>
</template>

<script setup>
import { useLocale } from "@/i18n";
const {
  t: translate,
  text: localizeText,
  date: formatLocalizedDate,
  number: formatNumber,
} = useLocale();

import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { Translation as I18nT } from "vue-i18n";
import { useRoute } from "vue-router";

import CatalogLayeredFilter from "@/ui/controls/CatalogLayeredFilter.vue";
import CatalogSearchBar from "@/ui/controls/CatalogSearchBar.vue";
import HighlightedText from "@/ui/display/HighlightedText.vue";
import CatalogMeta from "@/ui/navigation/CatalogMeta.vue";
import ContentPage from "@/features/site/components/ContentPage.vue";
import Renderer from "@/features/markdown/components/Renderer.vue";
import { useCatalogFilter } from "@/core/composables/useCatalogFilter";
import { useFilterTokenInput } from "@/core/composables/useFilterTokenInput";
import { useToast } from "@/core/composables/useToast";
import { useChangelogStore } from "@/features/site/changelog-store";
import { typeText } from "@/features/site/utils/type-changelog";
import { CHANGELOG_TYPE_ORDER } from "../../../../shared/changelog.js";

const FILTER_TRIGGERS = { "#": "type", "/": "year" };
const TYPE_TAGS = CHANGELOG_TYPE_ORDER.map((type) => `type:${type}`);
const NOTICE_TAGS = ["notice:warning", "notice:note"];
const CANONICAL_TAGS = [...TYPE_TAGS, ...NOTICE_TAGS];

const route = useRoute();
const store = useChangelogStore();
const toast = useToast({ soft: true });
const openYears = ref(new Set());
const latestOpenedYear = ref("");

if (!store.items.length && route.meta.pageData?.changelog) {
  store.hydrateChangelog(route.meta.pageData.changelog);
}

const releases = computed(() => store.items);
const loading = computed(() => store.loading);
const error = computed(() => store.error);
const latestVersion = computed(() => store.latestVersion);
const totalVersions = computed(() => store.totalVersions);
const latestReleaseDate = computed(() => releases.value[0]?.date || "");
const totalChanges = computed(() =>
  releases.value.reduce(
    (sum, release) =>
      sum + release.groups.reduce((acc, group) => acc + group.count, 0),
    0,
  ),
);
const errorMessage = computed(() =>
  localizeText(
    String(
      error.value?.message || error.value || translate("changelog.retryHint"),
    ),
  ),
);

const getReleaseTagLabel = (tag) => {
  if (tag === "notice:warning") return translate("changelog.upgradeNoticeTag");
  if (tag === "notice:note") return translate("changelog.releaseNotes");
  const type = tag.startsWith("type:") ? tag.slice(5) : tag;
  return localizeText(typeText(type));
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
  filteredItems: filteredReleases,
  removeTag,
  removeYear,
  clearKeyword,
  resetFilter,
} = useCatalogFilter(releases, {
  syncUrl: true,
  routeActive: (currentRoute) => currentRoute.name === "changelog",
  getTags: (release) => [
    ...release.groups.map((group) => `type:${group.type}`),
    ...(release.warning ? ["notice:warning"] : []),
    ...(release.note ? ["notice:note"] : []),
  ],
  getTagGroup: (tag) => tag.split(":")[0],
  extraValidTags: CANONICAL_TAGS,
  getYear: (release) =>
    /^\d{4}/.test(release.date) ? release.date.slice(0, 4) : "",
  sortTags: (a, b) => CANONICAL_TAGS.indexOf(a) - CANONICAL_TAGS.indexOf(b),
  getSearchFields: (release) => ({
    title: release.version,
    summary: release.summary,
    tags: release.groups.map((group) => localizeText(typeText(group.type))),
    content: [
      release.date,
      release.intro,
      ...release.groups.map((group) => group.markdown),
      release.note,
      release.warning,
    ]
      .filter(Boolean)
      .join(" "),
  }),
});

const activeDimension = ref("");

const layeredFilterGroups = computed(() => {
  const groups = [
    {
      value: "type",
      label: translate("common.search.changeTypes"),
      children: TYPE_TAGS.map((tag) => ({
        value: tag,
        label: getReleaseTagLabel(tag),
      })),
    },
  ];
  if (allYears.value.length) {
    groups.push({
      value: "year",
      label: translate("changelog.filterDimensions.year"),
      children: allYears.value.map((year) => ({
        value: year,
        label: year,
      })),
    });
  }
  groups.push({
    value: "notice",
    label: translate("changelog.filterDimensions.notice"),
    children: NOTICE_TAGS.map((tag) => ({
      value: tag,
      label: getReleaseTagLabel(tag),
    })),
  });
  return groups;
});

const activeDimensionSelection = computed(() => {
  if (activeDimension.value === "year") return selectedYears.value;
  if (activeDimension.value === "type") {
    return selectedTags.value.filter((tag) => TYPE_TAGS.includes(tag));
  }
  if (activeDimension.value === "notice") {
    return selectedTags.value.filter((tag) => NOTICE_TAGS.includes(tag));
  }
  return [];
});

const handleDimensionSelection = (values) => {
  if (activeDimension.value === "year") {
    selectedYears.value = values;
    return;
  }
  const pool = new Set(
    activeDimension.value === "notice" ? NOTICE_TAGS : TYPE_TAGS,
  );
  selectedTags.value = [
    ...selectedTags.value.filter((tag) => !pool.has(tag)),
    ...values,
  ];
};

const filterChips = computed(() => [
  ...selectedTags.value.map((type) => ({
    key: `type-${type}`,
    type: "tag",
    value: type,
    label: getReleaseTagLabel(type),
    removeLabel: translate("common.search.removeFilter", {
      p0: getReleaseTagLabel(type),
    }),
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
    if (filterQuery.type === "type") {
      const selected = new Set(selectedTags.value);
      return CANONICAL_TAGS
        .filter((type) => !selected.has(type))
        .filter((type) => {
          if (!normalizedQuery) return true;
          const label = getReleaseTagLabel(type);
          return `${label} ${type}`
            .normalize("NFKC")
            .toLocaleLowerCase()
            .includes(normalizedQuery);
        })
        .map((type) => {
          const label = getReleaseTagLabel(type);
          const count = tagCounts.value.get(type) || 0;
          return {
            type: "type",
            value: type,
            label,
            ariaLabel: label,
            groupKey: "",
            groupLabel: "",
            prefix: "#",
            count,
            countText: translate("changelog.versionsCount", { count }, count),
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
          ariaLabel: translate("common.search.year", { p0: year }),
          groupKey: "",
          groupLabel: "",
          prefix: "/",
          count,
          countText: translate("changelog.versionsCount", { count }, count),
        };
      });
  },
  onSelectOption: (option) => {
    if (option.type === "type" && !selectedTags.value.includes(option.value)) {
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
  idPrefix: "changelog-filter",
  header:
    activeFilterQuery.value?.type === "type"
      ? {
          icon: "ri-price-tag-3-line",
          label: translate("common.search.changeTypes"),
          ariaLabel: translate("common.search.tagSuggestions"),
        }
      : {
          icon: "ri-calendar-line",
          label: translate("common.search.chooseYear"),
          ariaLabel: translate("common.search.yearSuggestions"),
        },
  groups: filterOptionGroups.value.map((group) => ({
    ...group,
    countText: translate(
      "changelog.versionsCount",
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

const groupedLogs = computed(() => {
  const groups = new Map();
  filteredReleases.value.forEach((release) => {
    const year = /^\d{4}/.test(release.date)
      ? release.date.slice(0, 4)
      : translate("changelog.other");
    const changeCount = release.groups.reduce(
      (total, group) => total + group.count,
      0,
    );
    if (!groups.has(year)) groups.set(year, []);
    groups.get(year).push({ ...release, changeCount });
  });
  return Array.from(groups, ([year, yearReleases]) => ({
    year,
    releases: yearReleases,
  }));
});

const typeBadgeClasses = {
  feature: "badge-primary",
  fix: "badge-error",
  improve: "badge-secondary",
  performance: "badge-success",
  refactor: "badge-warning",
  chore: "badge-neutral",
  default: "badge-info",
};

const typeBadgeClass = (type) =>
  typeBadgeClasses[type] || typeBadgeClasses.default;

const formatDate = (date) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || "");
  if (!match) return date;
  return formatLocalizedDate(`${date}T00:00:00`);
};

const isYearOpen = (year) => openYears.value.has(year);

const setYearOpen = (year, open) => {
  const next = new Set(openYears.value);
  if (open) next.add(year);
  else next.delete(year);
  openYears.value = next;
};

const openHashTarget = async () => {
  if (typeof document === "undefined" || !route.hash.startsWith("#version-")) {
    return;
  }
  const id = decodeURIComponent(route.hash.slice(1));
  const version = id.replace(/^version-/, "");
  const release = releases.value.find((item) => item.version === version);
  if (!release) return;
  if (!filteredReleases.value.some((item) => item.version === version)) {
    resetAll();
  }
  setYearOpen(release.date.slice(0, 4), true);
  await nextTick();
  document.getElementById(id)?.scrollIntoView({ block: "start" });
};

const refreshChangelog = () => store.fetchChangelog({ force: true });

let fallbackToast = null;

function clearFallbackToast() {
  if (!fallbackToast) return;
  toast.remove(fallbackToast.id, fallbackToast.position);
  fallbackToast = null;
}

function syncFallbackToast() {
  if (!error.value || !totalVersions.value) {
    clearFallbackToast();
    return;
  }
  if (fallbackToast) return;
  fallbackToast = toast.warning(
    `${translate("changelog.remoteUnavailable")} ${translate("changelog.staticFallback")}`,
    {
      duration: 0,
      actions: [
        {
          label: translate("announcements.reload"),
          onClick: () => {
            clearFallbackToast();
            void refreshChangelog();
          },
        },
      ],
      onDismiss: () => {
        fallbackToast = null;
      },
    },
  );
}

watch(() => [Boolean(error.value), totalVersions.value], syncFallbackToast);

watch(
  () => groupedLogs.value[0]?.year || "",
  (year) => {
    if (!year || year === latestOpenedYear.value) return;
    latestOpenedYear.value = year;
    setYearOpen(year, true);
  },
  { immediate: true },
);

watch(() => [route.hash, releases.value], openHashTarget, { flush: "post" });

onMounted(async () => {
  syncFallbackToast();
  await store.fetchChangelog();
  await openHashTarget();
});
onBeforeUnmount(clearFallbackToast);
</script>
