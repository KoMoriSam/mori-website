<template>
  <LegalPage
    eyebrow="Open Source & Attributions"
    title-key="licenses.title"
    :related-links="relatedLinks"
  >
    <template #meta>
      <CatalogMeta icon="ri-scales-3-line">
        {{ translate("licenses.projectLicenseMeta") }}
      </CatalogMeta>
      <CatalogMeta icon="ri-puzzle-line">
        {{
          translate(
            "licenses.dependenciesCount",
            { count: licenseData.dependencyCount },
            licenseData.dependencyCount,
          )
        }}
      </CatalogMeta>
      <CatalogMeta icon="ri-certificate-line">
        {{
          translate(
            "licenses.additionalLicensesCount",
            { count: licenseData.supplementalLicenses.length },
            licenseData.supplementalLicenses.length,
          )
        }}
      </CatalogMeta>
      <CatalogMeta
        v-if="licenseData.missingLicenseFileCount"
        icon="ri-certificate-2-line"
      >
        {{
          translate(
            "licenses.missingLicensesCount",
            { count: licenseData.missingLicenseFileCount },
            licenseData.missingLicenseFileCount,
          )
        }}
      </CatalogMeta>
    </template>

    <div class="min-w-0 space-y-8 wrap-break-word">
      <section class="min-w-0">
        <div
          class="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5"
        >
          <h2
            id="project-license"
            class="scroll-mt-(--navbar-scroll-offset) font-serif text-2xl leading-snug font-bold text-balance"
          >
            {{ translate("licenses.projectLicense") }}
          </h2>
          <a
            class="link link-primary link-hover inline-flex items-center gap-0.5 text-sm"
            href="/legal/LICENSE"
            target="_blank"
            rel="noopener noreferrer"
          >
            {{ translate("licenses.downloadLicense") }}
            <i class="ri-arrow-right-up-line" aria-hidden="true"></i>
          </a>
        </div>

        <p class="mb-4 text-base leading-7 text-pretty text-base-content/80">
          {{ translate("licenses.scope") }}
        </p>

        <CodeBlock
          :code="licenseData.projectLicense"
          language="plaintext"
          title="Project License"
          lang="en"
          class="[--md-block-component-gap:0px]"
        />
      </section>

      <section class="min-w-0">
        <h2
          id="content-rights"
          class="mb-3 scroll-mt-(--navbar-scroll-offset) font-serif text-2xl leading-snug font-bold text-balance"
        >
          {{ translate("licenses.contentRights") }}
        </h2>
        <div class="space-y-3">
          <ContentRights kind="blog" />
          <ContentRights kind="novel" />
        </div>
      </section>

      <section class="min-w-0">
        <div
          class="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
        >
          <h2
            id="notices"
            class="scroll-mt-(--navbar-scroll-offset) font-serif text-2xl leading-snug font-bold text-balance"
          >
            {{ translate("licenses.thirdPartyNotices") }}
          </h2>
          <div class="flex flex-wrap items-center gap-3">
            <select
              v-model="noticeLanguage"
              class="select select-sm w-auto max-w-full"
              :aria-label="translate('licenses.noticeLanguage')"
            >
              <option
                v-for="language in noticeLanguages"
                :key="language.code"
                :value="language.code"
                :lang="language.code"
              >
                {{ language.name }}
              </option>
            </select>

            <a
              class="link link-primary link-hover inline-flex items-center gap-0.5 text-sm"
              :href="rawNoticeUrl"
              target="_blank"
              rel="noopener noreferrer"
            >
              {{ translate("licenses.viewSource") }}
              <i class="ri-arrow-right-up-line" aria-hidden="true"></i>
            </a>
          </div>
        </div>

        <Renderer
          :content="renderedNotices"
          :lang="noticeLanguage"
          content-id="third-party-notices"
          mode="standard"
          :manage-route-anchor="false"
          class="max-w-none min-w-0 wrap-break-word [&_h3]:scroll-mt-(--navbar-scroll-offset)"
        />
      </section>

      <section class="min-w-0" data-pagefind-ignore="all">
        <div
          class="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5"
        >
          <h2
            id="dependencies"
            class="scroll-mt-(--navbar-scroll-offset) font-serif text-2xl leading-snug font-bold text-balance"
          >
            {{ translate("licenses.dependencyLicenses") }}
          </h2>
          <a
            class="link link-primary link-hover inline-flex items-center gap-0.5 text-sm"
            href="/legal/THIRD_PARTY_LICENSES.txt"
            target="_blank"
            rel="noopener noreferrer"
          >
            {{ translate("licenses.downloadAllNotices") }}
            <i class="ri-arrow-right-up-line" aria-hidden="true"></i>
          </a>
        </div>

        <p class="mb-4 text-base leading-7 text-pretty text-base-content/80">
          {{ translate("licenses.noticesHint") }}
        </p>

        <CatalogSearchBar
          ref="searchBar"
          v-model="searchText"
          class="mb-4"
          input-id="dependency-search"
          :label="translate('licenses.searchLabel')"
          :placeholder="translate('licenses.searchPlaceholder')"
          :chips="filterChips"
          results-id="dependency-results"
          :suggestions="suggestionPanel"
          :clear-label="translate('common.search.clearFilters')"
          :show-clear="advancedFilterCount > 0"
          @remove-chip="handleRemoveChip"
          @clear="resetDependencyFilter"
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
              {{ translate("licenses.licenseHint") }}
            </p>
          </template>

          <template v-if="layeredLicenseGroups.length" #filter>
            <CatalogLayeredFilter
              :groups="layeredLicenseGroups"
              :active-group="activeCategory"
              :selected-children="selectedExactLicenses"
              :primary-label="translate('common.search.licenseTypes')"
              :secondary-label="translate('licenses.exactLicenseFilter')"
              :reset-label="translate('common.search.resetFilter')"
              @update:active-group="handleCategoryChange"
              @update:selected-children="handleExactLicenseChange"
            />
          </template>
        </CatalogSearchBar>

        <div
          v-if="hasFilter"
          class="mb-3 flex min-h-6 flex-wrap items-center gap-2 text-sm text-base-content/70"
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          <I18nT
            keypath="licenses.filteredSummary"
            :plural="filteredDependencies.length"
            tag="span"
            scope="global"
          >
            <template #count>
              <strong class="font-semibold text-base-content">{{
                formatNumber(filteredDependencies.length)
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
          v-if="filteredDependencies.length"
          id="dependency-results"
          class="grid gap-3"
        >
          <details
            v-for="dependency in filteredDependencies"
            :key="`${dependency.name}@${dependency.version}`"
            :id="dependencyAnchor(dependency)"
            class="collapse collapse-arrow scroll-mt-(--navbar-scroll-offset) border border-base-300 bg-base-100"
            @toggle="loadLicenseOnOpen($event, dependencyAnchor(dependency))"
          >
            <summary class="collapse-title">
              <span
                class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
              >
                <strong class="break-all font-mono text-sm">
                  <HighlightedText
                    :text="`${dependency.name}@${dependency.version}`"
                    :keyword="keyword"
                  />
                </strong>
                <span class="badge badge-sm badge-outline shrink-0">
                  <HighlightedText
                    :text="dependency.declaredLicense"
                    :keyword="keyword"
                  />
                </span>
              </span>
            </summary>

            <div
              v-if="loadedLicenses.has(dependencyAnchor(dependency))"
              class="collapse-content"
            >
              <p class="mb-4 text-sm text-base-content/70">
                {{ translate("licenses.upstream") }}
                <a
                  v-if="sourceUrl(dependency.source)"
                  class="link link-primary link-hover break-all"
                  :href="sourceUrl(dependency.source)"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {{ dependency.source }}
                </a>
                <span v-else class="break-all">{{ dependency.source }}</span>
              </p>

              <p
                v-if="!dependency.licenseFiles.length"
                class="rounded-box bg-base-200 p-4 text-sm text-base-content/70"
              >
                {{ translate("licenses.missingLicenseHint") }}
              </p>

              <div v-else class="grid gap-4">
                <section
                  v-for="license in dependency.licenseFiles"
                  :key="license.name"
                >
                  <h4 class="mb-2 font-mono text-sm font-semibold">
                    {{ license.name }}
                  </h4>
                  <ScrollableContainer>
                    <pre
                      class="overflow-x-auto whitespace-pre-wrap wrap-break-word rounded-box bg-base-200 p-5 text-xs leading-relaxed"
                    ><code>{{ license.text }}</code></pre>
                  </ScrollableContainer>
                </section>
              </div>
            </div>
          </details>
        </div>

        <div
          v-else
          id="dependency-results"
          class="rounded-box border border-dashed border-base-300 bg-base-100 px-6 py-16 text-center"
        >
          <i
            class="ri-search-eye-line mb-3 block text-4xl text-base-content/25"
            aria-hidden="true"
          ></i>
          <h3 class="text-base font-semibold">
            {{ translate("licenses.noMatches") }}
          </h3>
          <p class="mt-1.5 text-sm text-base-content/50">
            {{ translate("licenses.noMatchesHint") }}
          </p>
          <button
            type="button"
            class="btn btn-primary btn-soft btn-sm mt-5"
            @click="resetDependencyFilter"
          >
            <i class="ri-refresh-line" aria-hidden="true"></i>
            {{ translate("licenses.clearFilters") }}
          </button>
        </div>
      </section>

      <section class="min-w-0" data-pagefind-ignore="all">
        <h2
          id="supplemental"
          class="mb-3 scroll-mt-(--navbar-scroll-offset) font-serif text-2xl leading-snug font-bold text-balance"
        >
          {{ translate("licenses.files") }}
        </h2>

        <div class="grid gap-3">
          <details
            v-for="license in licenseData.supplementalLicenses"
            :key="license.name"
            :id="supplementalAnchor(license)"
            class="collapse collapse-arrow scroll-mt-(--navbar-scroll-offset) border border-base-300 bg-base-100"
            @toggle="loadLicenseOnOpen($event, supplementalAnchor(license))"
          >
            <summary class="collapse-title font-mono text-sm font-semibold">
              {{ license.name }}
            </summary>
            <div
              v-if="loadedLicenses.has(supplementalAnchor(license))"
              class="collapse-content"
            >
              <ScrollableContainer>
                <pre
                  class="overflow-x-auto whitespace-pre-wrap wrap-break-word rounded-box bg-base-200 p-5 text-xs leading-relaxed"
                ><code>{{ license.text }}</code></pre>
              </ScrollableContainer>
            </div>
          </details>
        </div>
      </section>
    </div>
  </LegalPage>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { Translation as I18nT } from "vue-i18n";
import { useRoute } from "vue-router";
import CatalogLayeredFilter from "@/ui/controls/CatalogLayeredFilter.vue";
import CatalogSearchBar from "@/ui/controls/CatalogSearchBar.vue";
import HighlightedText from "@/ui/display/HighlightedText.vue";
import CatalogMeta from "@/ui/navigation/CatalogMeta.vue";
import LegalPage from "@/features/legal/components/LegalPage.vue";
import ContentRights from "@/features/site/components/ContentRights.vue";
import CodeBlock from "@/features/markdown/components/CodeBlock.vue";
import Renderer from "@/features/markdown/components/Renderer.vue";
import ScrollableContainer from "@/ui/display/ScrollableContainer.vue";
import { useCatalogFilter } from "@/core/composables/useCatalogFilter";
import { useFilterTokenInput } from "@/core/composables/useFilterTokenInput";
import { createLicenseAnchor } from "@/features/site/utils/create-license-anchor";
import licenseData from "@/router/license-data";
import { LOCALES, useLocale } from "@/i18n";

const FILTER_TRIGGERS = { "#": "license" };
const CORE_CATEGORIES = [
  "category:permissive",
  "category:copyleft",
  "category:public-domain",
  "category:font-content",
];
const CATEGORY_ORDER = [...CORE_CATEGORIES, "category:other"];

const classifySingleLicenseToken = (token) => {
  const value = String(token || "").trim();
  if (!value) return "";
  if (/^(?:MIT-0|0BSD|CC0(?:-|$)|Unlicense|WTFPL|CC-PDDC)/i.test(value)) {
    return "category:public-domain";
  }
  if (
    /^(?:A?L?GPL(?:-|$)|MPL(?:-|$)|EPL(?:-|$)|EUPL(?:-|$)|CDDL(?:-|$)|CPL(?:-|$)|ODbL|OSL|SSPL)/i.test(
      value,
    )
  ) {
    return "category:copyleft";
  }
  if (/^(?:OFL(?:-|$)|UFL(?:-|$)|CC-BY|IPA)/i.test(value)) {
    return "category:font-content";
  }
  if (
    /^(?:MIT|ISC|Apache(?:-|$)|BSD(?:-|$)|BlueOak(?:-|$)|Python(?:-|$)|Zlib|BSL(?:-|$)|Artistic(?:-|$)|PostgreSQL|NCSA|JSON|MirOS|Unicode(?:-|$)|HPND|X11|MS-PL)/i.test(
      value,
    )
  ) {
    return "category:permissive";
  }
  return "category:other";
};

// 解析复合 SPDX 表达式（如 "(MPL-2.0 OR Apache-2.0)"），按法律性质归类到全部对应大类。
const classifyLicenseCategories = (declaredLicense) => {
  const raw = String(declaredLicense || "").trim();
  if (!raw) return ["category:other"];
  const tokens = raw
    .split(/\s+(?:OR|AND|WITH)\s+|[()]/i)
    .map((part) => part.trim())
    .filter(Boolean);
  const categories = [
    ...new Set(tokens.map(classifySingleLicenseToken).filter(Boolean)),
  ];
  return categories.length ? categories : ["category:other"];
};

const getLicenseTagLabel = (tag) => {
  if (tag === "category:permissive") return translate("licenses.families.permissive");
  if (tag === "category:copyleft") return translate("licenses.families.copyleft");
  if (tag === "category:public-domain") return translate("licenses.families.publicDomain");
  if (tag === "category:font-content") return translate("licenses.families.fontContent");
  if (tag === "category:other") return translate("licenses.families.other");
  if (tag === "file:missing") return translate("licenses.families.missing");
  return tag;
};

const { t: translate, locale, number: formatNumber } = useLocale();
const route = useRoute();

const relatedLinks = computed(() => [
  {
    to: "/privacy",
    label: translate("common.legal.privacy"),
    icon: "ri-shield-check-line",
  },
  {
    to: "/terms",
    label: translate("common.legal.terms"),
    icon: "ri-file-text-line",
  },
]);

const noticesByLanguage = {
  "zh-CN": licenseData.noticesMarkdownZh,
  en: licenseData.noticesMarkdownEn,
  si: licenseData.noticesMarkdownSi,
};
const noticeLanguages = LOCALES.filter(({ code }) =>
  Object.hasOwn(noticesByLanguage, code),
);
const resolveNoticeLanguage = (language) =>
  Object.hasOwn(noticesByLanguage, language) ? language : "en";
const noticeLanguage = ref(resolveNoticeLanguage(locale.value));
watch(locale, (language) => {
  noticeLanguage.value = resolveNoticeLanguage(language);
});
const currentNoticesMarkdown = computed(
  () => noticesByLanguage[noticeLanguage.value] || "",
);

const renderedNotices = computed(() =>
  currentNoticesMarkdown.value
    .replace(/^# [^\r\n]*(?:\r?\n|$)/, "")
    .replace(/^## /gm, "### ")
    .replaceAll("(./LICENSE)", "(/legal/LICENSE)")
    .replaceAll(
      "(./THIRD_PARTY_NOTICES.zh-CN.md)",
      "(/legal/THIRD_PARTY_NOTICES.zh-CN.txt)",
    )
    .replaceAll(
      "(./THIRD_PARTY_NOTICES.md)",
      "(/legal/THIRD_PARTY_NOTICES.txt)",
    )
    .replaceAll(
      "(./THIRD_PARTY_NOTICES.si.md)",
      "(/legal/THIRD_PARTY_NOTICES.si.txt)",
    )
    .replaceAll("(./licenses/", "(/legal/licenses/"),
);

const rawNoticeUrl = computed(
  () =>
    `/legal/THIRD_PARTY_NOTICES${noticeLanguage.value === "en" ? "" : `.${noticeLanguage.value}`}.txt`,
);

const dependencyAnchor = (dependency) =>
  createLicenseAnchor("dependency", dependency.name, dependency.version);

const supplementalAnchor = (license) =>
  createLicenseAnchor("supplemental", license.name);

const {
  keyword,
  selectedTags,
  tagCounts,
  allTags,
  advancedFilterCount,
  hasFilter,
  filteredItems: filteredDependencies,
  removeTag,
  clearKeyword,
  resetFilter,
} = useCatalogFilter(licenseData.dependencyNotices, {
  getTags: (dependency) => {
    const declared = dependency.declaredLicense || "not declared";
    const tags = [...classifyLicenseCategories(declared), declared];
    if (!dependency.licenseFiles.length) tags.push("file:missing");
    return tags;
  },
  getTagGroup: (tag) => (tag === "file:missing" ? "file" : "license"),
  extraValidTags: [...CORE_CATEGORIES, "file:missing"],
  getSearchFields: (dependency) => ({
    title: `${dependency.name}@${dependency.version}`,
    summary: dependency.source || "",
    tags: [dependency.declaredLicense || ""],
    content: dependency.name,
  }),
});

const exactLicenseTags = computed(() =>
  allTags.value.filter(
    (tag) => !tag.startsWith("category:") && tag !== "file:missing",
  ),
);

const activeCategory = ref("");

const layeredLicenseGroups = computed(() =>
  CATEGORY_ORDER.filter(
    (category) =>
      CORE_CATEGORIES.includes(category) ||
      (tagCounts.value.get(category) || 0) > 0,
  ).map((category) => {
    const children = exactLicenseTags.value.filter((license) =>
      classifyLicenseCategories(license).includes(category),
    );
    return {
      value: category,
      label: getLicenseTagLabel(category),
      children: children.map((license) => ({ value: license, label: license })),
    };
  }),
);

const selectedExactLicenses = computed(() =>
  selectedTags.value.filter(
    (tag) => !tag.startsWith("category:") && tag !== "file:missing",
  ),
);

const handleCategoryChange = (value) => {
  activeCategory.value = value;
  const fileTags = selectedTags.value.filter((tag) => tag === "file:missing");
  selectedTags.value = value ? [...fileTags, value] : fileTags;
};

const handleExactLicenseChange = (values) => {
  const fileTags = selectedTags.value.filter((tag) => tag === "file:missing");
  if (!values.length) {
    selectedTags.value = activeCategory.value
      ? [...fileTags, activeCategory.value]
      : fileTags;
    return;
  }
  selectedTags.value = [...fileTags, ...values];
};

const filterChips = computed(() =>
  selectedTags.value.map((license) => ({
    key: `license-${license}`,
    value: license,
    label: getLicenseTagLabel(license),
    removeLabel: translate("common.search.removeFilter", {
      p0: getLicenseTagLabel(license),
    }),
    badgeClass: "badge-primary badge-soft",
  })),
);

const handleRemoveChip = (chip) => {
  removeTag(chip.value);
  if (chip.value === activeCategory.value) activeCategory.value = "";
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
      ...exactLicenseTags.value,
      ...(licenseData.missingLicenseFileCount ? ["file:missing"] : []),
    ];
    return candidates
      .filter((license) => !selected.has(license))
      .filter((license) => {
        if (!normalizedQuery) return true;
        return getLicenseTagLabel(license)
          .normalize("NFKC")
          .toLocaleLowerCase()
          .includes(normalizedQuery);
      })
      .map((license) => {
        const label = getLicenseTagLabel(license);
        const count = tagCounts.value.get(license) || 0;
        return {
          type: "license",
          value: license,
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
      if (option.value === "file:missing") {
        selectedTags.value = [...selectedTags.value, option.value];
        return;
      }
      const categories = new Set(classifyLicenseCategories(option.value));
      selectedTags.value = [
        ...selectedTags.value.filter((tag) => !categories.has(tag)),
        option.value,
      ];
      if (!activeCategory.value) {
        activeCategory.value = [...categories][0] || "";
      }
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
  idPrefix: "dependency-filter",
  header: {
    icon: "ri-file-shield-2-line",
    label: translate("common.search.licenseTypes"),
    ariaLabel: translate("common.search.tagSuggestions"),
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

const resetDependencyFilter = () => {
  activeCategory.value = "";
  resetFilter();
  resetSearchText();
};

const loadedLicenses = ref(new Set());
const loadLicenseOnOpen = (event, anchor) => {
  if (event.target.open) loadedLicenses.value.add(anchor);
};

const revealHashLicense = async (hash) => {
  if (!hash || import.meta.env.SSR) return;
  let anchor = hash.slice(1);
  try {
    anchor = decodeURIComponent(anchor);
  } catch {
    /* Preserve malformed hashes. */
  }
  if (
    anchor.startsWith("dependency-") &&
    hasFilter.value &&
    !filteredDependencies.value.some((dep) => dependencyAnchor(dep) === anchor)
  ) {
    resetDependencyFilter();
  }
  loadedLicenses.value.add(anchor);
  await nextTick();
  const target = document.getElementById(anchor);
  if (target instanceof HTMLDetailsElement) target.open = true;
};

onMounted(() => revealHashLicense(route.hash));
watch(() => route.hash, revealHashLicense, { flush: "sync" });

const sourceUrl = (source) => {
  const value = String(source || "").trim();
  if (/^https?:\/\//i.test(value)) return value;
  if (/^[\w.-]+\/[\w.-]+$/.test(value)) return `https://github.com/${value}`;
  return "";
};
</script>
