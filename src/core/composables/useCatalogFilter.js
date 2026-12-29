import { computed, onBeforeUnmount, ref, toValue, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { normalizeArticleText } from "@/core/utils/content-meta";

const getQueryList = (value) => {
  const values = Array.isArray(value) ? value : value ? [value] : [];
  return [...new Set(values.map((item) => String(item).trim()).filter(Boolean))];
};

const getQueryText = (value) =>
  Array.isArray(value)
    ? String(value[0] || "").trim()
    : String(value || "").trim();

const sameList = (left, right) =>
  left.length === right.length &&
  left.every((item, index) => item === right[index]);

const scoreFields = (fields, keyword) => {
  const query = normalizeArticleText(keyword);
  const terms = query.split(" ").filter(Boolean);
  if (!terms.length) return 0;

  const title = normalizeArticleText(fields.title);
  const tags = (fields.tags || []).map(normalizeArticleText).filter(Boolean);
  const summary = normalizeArticleText(fields.summary);
  const content = normalizeArticleText(fields.content);
  const searchable = [title, ...tags, summary, content].join(" ");

  if (!terms.every((term) => searchable.includes(term))) {
    return Number.NEGATIVE_INFINITY;
  }

  let score = 0;
  if (title === query) score += 1200;
  else if (title.startsWith(query)) score += 500;
  else if (title.includes(query)) score += 300;

  for (const term of terms) {
    if (title.includes(term)) score += 160;
    for (const tag of tags) {
      if (tag === term) score += 70;
      else if (tag.includes(term)) score += 35;
    }
    if (summary.includes(term)) score += 12;
    if (content.includes(term)) score += 3;
  }

  return score;
};

export function useCatalogFilter(
  items,
  {
    getSearchFields,
    getTags = () => [],
    getYear = () => "",
    getTagGroup = null,
    extraValidTags = null,
    syncUrl = false,
    routeActive = null,
    sortTags = null,
  } = {},
) {
  const route = syncUrl ? useRoute() : null;
  const router = syncUrl ? useRouter() : null;

  const isRouteActive = () =>
    !syncUrl ? false : routeActive ? Boolean(routeActive(route)) : true;

  const keyword = ref(syncUrl && isRouteActive() ? getQueryText(route.query.q) : "");
  const selectedTags = ref(
    syncUrl && isRouteActive() ? getQueryList(route.query.tag) : [],
  );
  const selectedYears = ref(
    syncUrl && isRouteActive() ? getQueryList(route.query.year) : [],
  );

  let applyingRouteState = false;
  let urlSyncTimer;

  const indexedItems = computed(() => {
    const source = toValue(items);
    const list = Array.isArray(source) ? source : [];
    return list.map((item, index) => {
      const tags = [...new Set((getTags(item) || []).filter(Boolean))];
      const year = String(getYear(item) || "").trim();
      return { item, index, tags, year };
    });
  });

  const tagCounts = computed(() => {
    const counts = new Map();
    for (const entry of indexedItems.value) {
      for (const tag of entry.tags) {
        counts.set(tag, (counts.get(tag) || 0) + 1);
      }
    }
    return counts;
  });

  const allTags = computed(() => {
    const tags = [...tagCounts.value.keys()];
    if (sortTags) return tags.sort((a, b) => sortTags(a, b, tagCounts.value));
    return tags.sort(
      (a, b) =>
        (tagCounts.value.get(b) || 0) - (tagCounts.value.get(a) || 0) ||
        a.localeCompare(b, "zh-Hans-CN"),
    );
  });

  const validTagSet = computed(() => {
    const extra = toValue(extraValidTags);
    return new Set([
      ...allTags.value,
      ...(Array.isArray(extra) ? extra : []),
    ]);
  });

  const yearCounts = computed(() => {
    const counts = new Map();
    for (const entry of indexedItems.value) {
      if (entry.year) counts.set(entry.year, (counts.get(entry.year) || 0) + 1);
    }
    return counts;
  });

  const allYears = computed(() =>
    [...yearCounts.value.keys()].sort((a, b) => b.localeCompare(a)),
  );

  const advancedFilterCount = computed(
    () => selectedTags.value.length + selectedYears.value.length,
  );

  const hasFilter = computed(
    () =>
      normalizeArticleText(keyword.value) !== "" ||
      advancedFilterCount.value > 0,
  );

  const filteredItems = computed(() => {
    const selectedTagGroups = new Map();
    for (const tag of selectedTags.value) {
      const group = getTagGroup ? getTagGroup(tag) || "__default" : "__default";
      if (!selectedTagGroups.has(group)) selectedTagGroups.set(group, new Set());
      selectedTagGroups.get(group).add(tag);
    }
    const yearSet = new Set(selectedYears.value);
    const query = keyword.value;
    const hasQuery = normalizeArticleText(query) !== "";

    const matches = indexedItems.value
      .filter((entry) => {
        const matchesTags =
          selectedTagGroups.size === 0 ||
          [...selectedTagGroups.values()].every((groupSet) =>
            entry.tags.some((tag) => groupSet.has(tag)),
          );
        const matchesYear = yearSet.size === 0 || yearSet.has(entry.year);
        return matchesTags && matchesYear;
      })
      .map((entry) => ({
        ...entry,
        score: hasQuery ? scoreFields(getSearchFields(entry.item), query) : 0,
      }))
      .filter((entry) => entry.score !== Number.NEGATIVE_INFINITY);

    if (hasQuery) {
      matches.sort((a, b) => b.score - a.score || a.index - b.index);
    }

    return matches.map((entry) => entry.item);
  });

  const removeTag = (tag) => {
    selectedTags.value = selectedTags.value.filter((item) => item !== tag);
  };

  const removeYear = (year) => {
    selectedYears.value = selectedYears.value.filter((item) => item !== year);
  };

  const clearKeyword = () => {
    keyword.value = "";
  };

  const resetFilter = () => {
    keyword.value = "";
    selectedTags.value = [];
    selectedYears.value = [];
  };

  watch(validTagSet, (valid) => {
    if (!indexedItems.value.length || !selectedTags.value.length) return;
    const next = selectedTags.value.filter((tag) => valid.has(tag));
    if (!sameList(next, selectedTags.value)) selectedTags.value = next;
  });

  watch(allYears, (available) => {
    if (!indexedItems.value.length || !selectedYears.value.length) return;
    const valid = new Set(available);
    const next = selectedYears.value.filter((year) => valid.has(year));
    if (!sameList(next, selectedYears.value)) selectedYears.value = next;
  });

  if (syncUrl && route && router) {
    watch(
      () => [
        route.name,
        route.path,
        route.query.search,
        route.query.q,
        route.query.tag,
        route.query.year,
      ],
      () => {
        if (!isRouteActive() || route.query.search === "1") return;
        const nextKeyword = getQueryText(route.query.q);
        const routeTags = getQueryList(route.query.tag);
        const validTags = validTagSet.value;
        const nextTags = indexedItems.value.length
          ? routeTags.filter((tag) => validTags.has(tag))
          : routeTags;
        const routeYears = getQueryList(route.query.year);
        const validYears = new Set(allYears.value);
        const nextYears = indexedItems.value.length
          ? routeYears.filter((year) => validYears.has(year))
          : routeYears;

        applyingRouteState = true;
        if (keyword.value !== nextKeyword) keyword.value = nextKeyword;
        if (!sameList(selectedTags.value, nextTags)) selectedTags.value = nextTags;
        if (!sameList(selectedYears.value, nextYears)) {
          selectedYears.value = nextYears;
        }
        applyingRouteState = false;
      },
      { immediate: true },
    );

    watch(
      [keyword, selectedTags, selectedYears],
      () => {
        if (
          applyingRouteState ||
          !isRouteActive() ||
          import.meta.env.SSR
        ) {
          return;
        }
        window.clearTimeout(urlSyncTimer);
        urlSyncTimer = window.setTimeout(() => {
          if (route.query.search === "1" || !isRouteActive()) return;
          const query = {};
          for (const [key, value] of Object.entries(route.query)) {
            if (["q", "tag", "year"].includes(key)) continue;
            query[key] = value;
          }
          if (selectedTags.value.length) query.tag = [...selectedTags.value];
          if (selectedYears.value.length) query.year = [...selectedYears.value];
          if (keyword.value.trim()) query.q = keyword.value.trim();

          const targetFullPath = router.resolve({
            path: route.path,
            query,
            hash: route.hash,
          }).fullPath;
          if (targetFullPath !== route.fullPath) {
            void router.replace({ path: route.path, query, hash: route.hash });
          }
        }, 120);
      },
      { deep: true, flush: "sync" },
    );

    onBeforeUnmount(() => {
      window.clearTimeout(urlSyncTimer);
    });
  }

  return {
    keyword,
    selectedTags,
    selectedYears,
    tagCounts,
    allTags,
    yearCounts,
    allYears,
    advancedFilterCount,
    hasFilter,
    filteredItems,
    removeTag,
    removeYear,
    clearKeyword,
    resetFilter,
  };
}
