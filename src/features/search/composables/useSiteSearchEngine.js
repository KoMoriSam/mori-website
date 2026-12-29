import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { useLocale } from "@/i18n";
import { useSiteConfigStore } from "@/core/stores/site-config";
import { useAnnouncementStore } from "@/features/announcements/store";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { formatArticleTag } from "@/features/blog/utils/article-fields";
import {
  CONTENT_TYPES,
  fetchGlobalSearchIndex,
  fetchNovelSearchCatalog,
  fetchSearchAnnouncements,
} from "@/features/search/content";
import { buildDynamicSiteEntries } from "@/features/search/utils/site-catalog";
import {
  searchPagefindBundle,
  segmentPagefindQuery,
} from "@/core/api/pagefind";
import { loadNovelPagefind } from "@/features/novel/release";
import {
  buildOverviewGroups,
  buildSearchFacets,
  buildSearchResultGroups,
  filterLocalSearchEntries,
  normalizeContentType,
  normalizePagefindExcerpt,
  parsePagefindMetadata,
  sameList,
  sortSiteSearchResults,
} from "@/features/search/utils/site-search";

const SEARCH_LOCALE_GROUPS = [
  "tools",
  "games",
  "legal",
  "licenses",
  "kaiming",
  "announcements",
  "changelog",
];

export function useSiteSearchEngine({
  isOpen,
  keyword,
  selectedTypes,
  selectedTags,
  selectedYears,
  hasSearchCriteria,
}) {
  const {
    t: translate,
    text: localizeText,
    message: localeMessage,
    locale: uiLocale,
    ensureGroups,
  } = useLocale();
  const auth = useMoriAuth();
  const siteConfig = useSiteConfigStore();
  const announcementStore = useAnnouncementStore();
  const router = useRouter();

  const isLoading = ref(false);
  const isInitializing = ref(false);
  const errorMessage = ref("");
  const availableTypes = ref(
    CONTENT_TYPES.map((type) => ({ ...type, count: 0 })),
  );
  const availableTags = ref([]);
  const availableYears = ref([]);
  const availableTagGroupCounts = ref(new Map());
  const results = ref([]);
  const overviewGroups = ref([]);
  const overviewFlatItems = ref([]);
  const typeResultCounts = ref(new Map());
  const activeIndex = ref(-1);

  let searchEntries = [];
  let pagefindEngine = null;
  let novelPagefindEngine = null;
  let initializationId = 0;
  let engineType = "";
  let searchTimer;
  let searchRequestId = 0;

  const getTypeLabel = (type) => {
    const normalized = normalizeContentType(type) || type;
    const def = CONTENT_TYPES.find((option) => option.value === normalized);
    return def ? translate(def.labelKey) : String(type || "");
  };

  const getAvailableTag = (value) =>
    availableTags.value.find((tag) => tag.value === value);

  const serializeSelectedTags = () => [
    ...new Set(
      selectedTags.value
        .map((value) => {
          const tag = getAvailableTag(value);
          return tag?.rawValue || String(value).replace(/^[^:]+:/, "");
        })
        .filter(Boolean),
    ),
  ];

  const getSelectedTagLabel = (value) => {
    const tag = getAvailableTag(value);
    if (!tag) return formatArticleTag(String(value).replace(/^[^:]+:/, ""));

    const shouldShowType =
      selectedTypes.value.length !== 1 ||
      selectedTypes.value[0] !== tag.contentType;

    return shouldShowType
      ? `${getTypeLabel(tag.contentType)} · ${tag.label}`
      : tag.label;
  };

  const reconcileSelectedTags = () => {
    if (!availableTags.value.length || !selectedTags.value.length) return;

    const validTags = new Set(availableTags.value.map((tag) => tag.value));
    const selectedTypeSet = new Set(selectedTypes.value);
    const nextTags = selectedTags.value
      .flatMap((value) => {
        if (validTags.has(value)) return [value];

        const raw = value.replace(/^licenses:/, "legal:");
        if (validTags.has(raw)) return [raw];

        const candidates = availableTags.value.filter(
          (tag) =>
            tag.rawValue === value &&
            (selectedTypeSet.size === 0 || selectedTypeSet.has(tag.contentType)),
        );

        if (candidates.length === 1) return [candidates[0].value];
        if (selectedTypeSet.size > 0) {
          return candidates.map((candidate) => candidate.value);
        }
        return [];
      })
      .filter(Boolean);
    const uniqueTags = [...new Set(nextTags)];

    if (!sameList(selectedTags.value, uniqueTags)) {
      selectedTags.value = uniqueTags;
    }
  };

  const loadPagefindEngine = async () => {
    if (import.meta.env.SSR) return null;

    const baseUrl = String(import.meta.env.BASE_URL || "/").replace(/\/?$/, "/");
    const module = await import(
      /* @vite-ignore */ `${baseUrl}pagefind/pagefind.js?isolation=2`
    );

    const engine = module.createInstance({
      basePath: `${baseUrl}pagefind/`,
      excerptLength: 42,
      language: uiLocale.value === "zh-CN" ? "zh" : uiLocale.value,
    });
    try {
      await engine.init();
      return engine;
    } catch (error) {
      await engine.destroy();
      throw error;
    }
  };

  const mapPagefindResult = async (result) => {
    const data = await result.data();
    const meta = data?.meta || {};
    const rawType = String(meta.type || data?.filters?.type?.[0] || "blog");
    const type = normalizeContentType(rawType) || "blog";
    const typeDefinition =
      CONTENT_TYPES.find((definition) => definition.value === type) ||
      CONTENT_TYPES[0];
    const catalogOrder = Number(meta.catalogOrder);
    const tags = parsePagefindMetadata(meta.tags);
    const date = String(meta.date || "");

    const excerpt = normalizePagefindExcerpt(data?.plain_excerpt);
    const summary = /[\p{Script=Han}]/u.test(keyword.value)
      ? String(meta.summary || excerpt)
      : excerpt || String(meta.summary || "");

    return {
      url: String(data?.url || result.url || "/"),
      title: String(meta.title || translate("common.search.untitled")),
      summary,
      content: excerpt,
      tags,
      filterTags: [],
      metadata: parsePagefindMetadata(meta.metadata),
      metadataText: "",
      date,
      year: String(meta.year || ""),
      catalogOrder: Number.isFinite(catalogOrder) ? catalogOrder : 0,
      type,
      typeLabel: getTypeLabel(type),
      typeIcon: String(meta.typeIcon || typeDefinition.icon),
      contextLabel: String(
        meta.contextLabel ||
          (tags[0] ? formatArticleTag(tags[0]) : date) ||
          getTypeLabel(type),
      ),
      isLicenseEntry: type === "licenses",
      pagefindScore: Number.isFinite(result.score) ? result.score : 0,
    };
  };

  const searchIndex = (overrideTypes = selectedTypes.value) =>
    filterLocalSearchEntries(searchEntries, {
      selectedTypes: overrideTypes,
      selectedTags: selectedTags.value,
      selectedYears: selectedYears.value,
      keyword: keyword.value,
      canReadNovel: auth.state.canReadNovel,
    });

  const deduplicateResults = (items, canReadNovel) => {
    const seenReaderPages = new Set();
    const seenUrls = new Set();

    return items.filter((result) => {
      if (result.type === "novel" && !canReadNovel()) return false;
      if (["blog", "novel"].includes(result.type)) {
        const resolved = router.resolve(result.url || "/");
        const readerKey =
          result.type === "blog"
            ? `blog:${resolved.path.split("/")[2]}`
            : `${result.type}:${resolved.path}`;
        if (seenReaderPages.has(readerKey)) return false;

        seenReaderPages.add(readerKey);
        return true;
      }

      // 隐私政策与用户条款单次搜索只保留相关性最高的一条章节，避免刷屏。
      const basePath = String(result.url || "").split("#")[0];
      if (result.type === "pages" && (basePath === "/privacy" || basePath === "/terms")) {
        if (seenReaderPages.has(`pages:${basePath}`)) return false;
        seenReaderPages.add(`pages:${basePath}`);
        return true;
      }

      if (seenUrls.has(result.url)) return false;
      seenUrls.add(result.url);
      return true;
    });
  };

  const searchPagefindIndex = async (overrideTypes = selectedTypes.value) => {
    const query = keyword.value.trim();

    if (!query) return searchIndex(overrideTypes);

    const filters = {};
    if (overrideTypes.length) filters.type = [...overrideTypes];
    if (selectedTags.value.length) filters.tag = [...selectedTags.value];
    if (selectedYears.value.length) filters.year = [...selectedYears.value];

    const segmentedQuery = segmentPagefindQuery(query);
    const revision = auth.state.revision;
    const canReadNovel = () =>
      auth.state.canReadNovel && auth.state.revision === revision;
    const selected = overrideTypes;
    const searchPublic =
      !selected.length || selected.some((type) => type !== "novel");
    const searchNovel =
      canReadNovel() && (!selected.length || selected.includes("novel"));

    const responses = await Promise.all([
      searchPublic && pagefindEngine
        ? searchPagefindBundle(pagefindEngine, segmentedQuery, filters)
        : [],
      searchNovel && novelPagefindEngine
        ? searchPagefindBundle(
            novelPagefindEngine,
            segmentedQuery,
            filters,
            canReadNovel,
          )
        : [],
    ]);
    const mappedResults = await Promise.all(
      responses.flat().map(mapPagefindResult),
    );

    const local = searchIndex(overrideTypes).filter((entry) => {
      if (entry.type === "pages") return true;
      if (entry.type === "novel") return searchNovel && !novelPagefindEngine;
      if (!pagefindEngine) return true;
      if (
        uiLocale.value !== "zh-CN" &&
        (entry.type !== "blog" || entry.lang !== uiLocale.value)
      ) {
        return true;
      }
      return false;
    });

    return deduplicateResults([...local, ...mappedResults], canReadNovel);
  };

  const rebuildOverview = () => {
    const overview = buildOverviewGroups(searchEntries, {
      translate,
    });
    overviewGroups.value = overview.groups;
    overviewFlatItems.value = overview.flatItems;
  };

  const loadSearchEngine = async () => {
    const id = ++initializationId;
    const revision = auth.state.revision;
    const includeNovel = auth.state.canReadNovel;

    await ensureGroups(SEARCH_LOCALE_GROUPS);
    if (id !== initializationId) return false;

    const [
      entriesResult,
      pagefindResult,
      novelEntriesResult,
      novelPagefindResult,
      announcementsResult,
    ] = await Promise.allSettled([
      fetchGlobalSearchIndex(uiLocale.value),
      loadPagefindEngine(),
      includeNovel ? fetchNovelSearchCatalog() : [],
      includeNovel ? loadNovelPagefind() : null,
      fetchSearchAnnouncements(announcementStore.items),
    ]);

    const novelEntries =
      novelEntriesResult.status === "fulfilled" ? novelEntriesResult.value : [];
    const announcements =
      announcementsResult.status === "fulfilled"
        ? announcementsResult.value
        : [];

    if (
      id !== initializationId ||
      revision !== auth.state.revision ||
      includeNovel !== auth.state.canReadNovel
    ) {
      if (pagefindResult.status === "fulfilled") {
        void pagefindResult.value?.destroy();
      }
      return false;
    }

    const dynamicEntries = buildDynamicSiteEntries({
      t: translate,
      localizeText,
      locale: uiLocale.value,
      projects: siteConfig.projects,
      isModuleEnabled: siteConfig.isModuleEnabled,
      isAuthenticated: auth.state.authenticated,
      isAdmin: auth.state.isAdmin,
      announcements,
    });

    const staticEntries =
      entriesResult.status === "fulfilled" ? entriesResult.value : [];

    searchEntries = [...dynamicEntries, ...staticEntries, ...novelEntries];
    void pagefindEngine?.destroy();
    pagefindEngine =
      pagefindResult.status === "fulfilled" ? pagefindResult.value : null;

    novelPagefindEngine =
      novelPagefindResult.status === "fulfilled"
        ? novelPagefindResult.value
        : null;

    if (!searchEntries.length && !pagefindEngine && !novelPagefindEngine) {
      throw (
        entriesResult.reason ||
        pagefindResult.reason ||
        new Error(translate("common.search.noIndex"))
      );
    }

    const facets = buildSearchFacets(searchEntries);
    availableTypes.value = facets.availableTypes;
    availableTags.value = facets.availableTags;
    availableYears.value = facets.availableYears;
    availableTagGroupCounts.value = facets.availableTagGroupCounts;
    rebuildOverview();
    reconcileSelectedTags();
    engineType = pagefindEngine || novelPagefindEngine ? "pagefind" : "local";
    return true;
  };

  const resultGroupState = computed(() =>
    buildSearchResultGroups(results.value, {
      selectedTypes: selectedTypes.value,
      keyword: keyword.value,
      getTypeLabel,
    }),
  );

  const displayGroups = computed(() =>
    hasSearchCriteria.value
      ? resultGroupState.value.groups
      : overviewGroups.value,
  );

  const visibleFlatResults = computed(() =>
    hasSearchCriteria.value
      ? resultGroupState.value.flatItems
      : overviewFlatItems.value,
  );

  async function runSearch() {
    if (!isOpen.value || !engineType) return;

    const requestId = ++searchRequestId;

    if (!hasSearchCriteria.value) {
      isLoading.value = false;
      errorMessage.value = "";
      results.value = [];
      typeResultCounts.value = new Map();
      activeIndex.value = overviewFlatItems.value.length ? 0 : -1;
      return;
    }

    isLoading.value = true;
    errorMessage.value = "";

    try {
      const hasTypeFilter = selectedTypes.value.length > 0;
      const allTypeMatches =
        engineType === "pagefind"
          ? await searchPagefindIndex([])
          : searchIndex([]);

      if (requestId !== searchRequestId) return;

      const counts = new Map();
      for (const item of allTypeMatches) {
        counts.set(item.type, (counts.get(item.type) || 0) + 1);
      }
      typeResultCounts.value = counts;

      const selectedTypeSet = new Set(selectedTypes.value);
      const scopedMatches = hasTypeFilter
        ? allTypeMatches.filter((item) => selectedTypeSet.has(item.type))
        : allTypeMatches;

      results.value = sortSiteSearchResults(scopedMatches, {
        keyword: keyword.value,
        selectedTypes: selectedTypes.value,
      });
      activeIndex.value = visibleFlatResults.value.length ? 0 : -1;
    } catch (error) {
      if (requestId !== searchRequestId) return;

      console.error("全局搜索失败:", error);
      errorMessage.value = localeMessage("common.search.loadFailed");
      results.value = [];
      typeResultCounts.value = new Map();
      activeIndex.value = -1;
    } finally {
      if (requestId === searchRequestId) isLoading.value = false;
    }
  }

  const initializeSearch = async (force = false) => {
    if (engineType && !force) return;

    errorMessage.value = "";
    engineType = "";
    isInitializing.value = true;

    try {
      if ((await loadSearchEngine()) === false) return;
    } catch (error) {
      console.error("初始化全局搜索失败:", error);
      errorMessage.value = localeMessage("common.search.retryHint");
      return;
    } finally {
      isInitializing.value = false;
    }

    await runSearch();
  };

  const scheduleSearch = () => {
    if (!isOpen.value || !engineType) return;

    clearTimeout(searchTimer);

    if (!hasSearchCriteria.value) {
      void runSearch();
      return;
    }

    searchTimer = setTimeout(runSearch, 140);
  };

  const moveActiveResult = (direction) => {
    const count = visibleFlatResults.value.length;
    if (!count) return;

    activeIndex.value = (activeIndex.value + direction + count) % count;
  };

  watch(
    () => [auth.state.authenticated, auth.state.isAdmin, auth.state.revision],
    () => {
      initializationId++;
      searchRequestId++;
      clearTimeout(searchTimer);
      novelPagefindEngine = null;
      searchEntries = searchEntries.filter((entry) => entry.type !== "novel");
      results.value = results.value.filter((entry) => entry.type !== "novel");
      selectedTags.value = selectedTags.value.filter(
        (tag) => !tag.startsWith("novel:"),
      );
      selectedYears.value = [];
      availableTypes.value = CONTENT_TYPES.map((type) => ({
        ...type,
        count: 0,
      }));
      availableTags.value = [];
      availableYears.value = [];
      availableTagGroupCounts.value = new Map();
      overviewGroups.value = [];
      overviewFlatItems.value = [];
      typeResultCounts.value = new Map();
      activeIndex.value = -1;
      isLoading.value = false;
      engineType = "";
      if (isOpen.value) void initializeSearch(true);
    },
    { flush: "sync" },
  );

  watch(uiLocale, () => {
    engineType = "";
    initializationId++;
    searchRequestId++;
    results.value = [];
    overviewGroups.value = [];
    overviewFlatItems.value = [];
    if (isOpen.value) void initializeSearch(true);
  });

  onBeforeUnmount(() => {
    initializationId++;
    searchRequestId++;
    void pagefindEngine?.destroy();
    clearTimeout(searchTimer);
  });

  return {
    isLoading,
    isInitializing,
    errorMessage,
    results,
    displayGroups,
    visibleFlatResults,
    typeResultCounts,
    activeIndex,
    availableTypes,
    availableTags,
    availableYears,
    availableTagGroupCounts,
    getTypeLabel,
    getAvailableTag,
    serializeSelectedTags,
    getSelectedTagLabel,
    reconcileSelectedTags,
    initializeSearch,
    scheduleSearch,
    moveActiveResult,
  };
}
