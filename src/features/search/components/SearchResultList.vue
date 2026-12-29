<template>
  <ScrollableContainer class="min-h-0 flex-1">
    <div
      id="global-search-results"
      class="min-h-0 flex-1 overflow-y-auto overscroll-contain"
    >
      <div
        v-if="isLoading && !groups.length"
        class="space-y-3 p-4 sm:p-5"
        :aria-label="translate('common.search.searching')"
      >
        <div
          v-for="index in 4"
          :key="index"
          class="flex gap-3 rounded-box border border-base-300 p-4"
        >
          <div class="skeleton mt-1 size-8 shrink-0 rounded-full"></div>
          <div class="min-w-0 flex-1 space-y-2">
            <div class="skeleton h-5 w-2/5"></div>
            <div class="skeleton h-4 w-full"></div>
          </div>
        </div>
      </div>

      <div
        v-else-if="errorMessage"
        class="px-6 py-14 text-center"
        role="alert"
      >
        <i
          class="ri-error-warning-line mb-3 block text-4xl text-error/65"
          aria-hidden="true"
        ></i>
        <p class="font-medium">
          {{ translate("common.search.indexUnavailable") }}
        </p>
        <p class="mt-1 text-sm text-base-content/50">
          {{ localizeText(errorMessage) }}
        </p>
        <button
          type="button"
          class="btn btn-outline btn-sm mt-5"
          @click="emit('retry')"
        >
          {{ translate("announcements.retry") }}
        </button>
      </div>

      <div
        v-else-if="groups.length"
        class="p-2 sm:p-3"
        role="listbox"
        :aria-label="
          hasCriteria
            ? translate('common.search.resultsLabel')
            : translate('common.search.overviewLabel')
        "
      >
        <section
          v-for="group in groups"
          :key="group.key"
          class="mb-2 last:mb-0"
        >
          <div
            v-if="group.showHeader"
            class="flex items-center justify-between gap-2 px-3 pt-2 pb-1 text-xs font-medium text-base-content/45"
          >
            <span class="truncate">{{ group.label }}</span>
            <button
              v-if="group.hasMore"
              type="button"
              class="link link-hover shrink-0 text-xs text-primary"
              @click="emit('select-type', group.type)"
            >
              {{
                translate(
                  "common.search.viewAllGroup",
                  { count: group.totalCount },
                  group.totalCount,
                )
              }}
            </button>
          </div>

          <ul class="menu w-full gap-0.5 p-0">
            <li
              v-for="result in group.items"
              :key="`${group.key}-${result.url}`"
            >
              <button
                :id="`global-search-result-${result.flatIndex}`"
                type="button"
                role="option"
                :aria-selected="activeIndex === result.flatIndex"
                class="group block w-full rounded-box text-left"
                :class="[
                  isCompactRow(result)
                    ? 'px-3 py-2 sm:px-3.5'
                    : 'px-3 py-3 sm:px-4',
                  activeIndex === result.flatIndex ? 'bg-primary/10' : '',
                ]"
                @mouseenter="emit('update:activeIndex', result.flatIndex)"
                @focus="emit('update:activeIndex', result.flatIndex)"
                @click="emit('select', result)"
              >
                <span
                  class="flex min-w-0 gap-3"
                  :class="isCompactRow(result) ? 'items-center' : 'items-start'"
                >
                  <i
                    v-if="isCompactRow(result)"
                    :class="[
                      result.typeIcon,
                      result.paused
                        ? 'text-warning'
                        : activeIndex === result.flatIndex
                          ? 'text-primary'
                          : 'text-base-content/50',
                    ]"
                    class="shrink-0 text-base"
                    aria-hidden="true"
                  ></i>
                  <span
                    v-else
                    class="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full"
                    :class="
                      result.paused
                        ? 'bg-warning/15 text-warning'
                        : 'bg-primary/10 text-primary'
                    "
                  >
                    <i :class="result.typeIcon" aria-hidden="true"></i>
                  </span>

                  <span class="min-w-0 flex-1">
                    <span class="flex min-w-0 items-baseline gap-2">
                      <span
                        class="min-w-0 flex-1 leading-snug"
                        :class="
                          isCompactRow(result)
                            ? 'truncate text-sm font-medium'
                            : 'text-balance font-serif text-base font-bold sm:text-lg'
                        "
                      >
                        <HighlightedText
                          :text="displayTitle(result)"
                          :keyword="keyword"
                        />
                      </span>

                      <span
                        v-if="result.paused"
                        class="badge badge-warning badge-soft badge-xs shrink-0"
                      >
                        {{ translate("common.moduleMaintenance.badge") }}
                      </span>
                      <span
                        v-else-if="result.contextLabel"
                        class="max-w-32 shrink-0 truncate text-xs text-base-content/40"
                      >
                        {{ localizeText(result.contextLabel) }}
                      </span>
                    </span>

                    <span
                      v-if="shouldShowResultSummary(result)"
                      class="mt-1 line-clamp-2 text-pretty text-sm leading-relaxed text-base-content/60"
                    >
                      <HighlightedText
                        :text="getResultSummary(result)"
                        :keyword="keyword"
                      />
                    </span>

                    <span
                      v-if="shouldShowMetaRow(result)"
                      class="mt-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-base-content/45"
                    >
                      <time
                        v-if="
                          result.date &&
                          !result.metadata?.length &&
                          !shouldMoveChangelogDateToSummary(result)
                        "
                      >
                        {{ formatLocalizedDate(result.date) }}
                      </time>
                      <span
                        v-for="tag in result.tags"
                        :key="`${result.url}-${tag}`"
                        class="badge badge-ghost badge-xs truncate"
                      >
                        #<HighlightedText
                          :text="formatArticleTag(tag)"
                          :keyword="keyword"
                        />
                      </span>
                      <Tooltip
                        v-for="meta in result.metadata"
                        :key="`${result.url}-${meta.key}`"
                        as="span"
                        trigger-class=""
                        overflow-only
                        placement="top"
                        align="end"
                        content-class="max-w-56 sm:max-w-80"
                        class="inline-flex min-w-0 max-w-full items-center gap-1"
                        :text="`${localizeText(meta.label)}: ${metadataValue(meta)}`"
                        :aria-label="`${localizeText(meta.label)}: ${metadataValue(meta)}`"
                      >
                        <i
                          class="shrink-0"
                          :class="meta.icon"
                          aria-hidden="true"
                        ></i>
                        <span class="shrink-0">{{
                          localizeText(meta.label)
                        }}</span>
                        <span class="max-w-48 truncate">
                          {{ metadataValue(meta) }}
                        </span>
                      </Tooltip>
                    </span>
                  </span>

                  <i
                    v-if="!isCompactRow(result)"
                    :class="
                      result.external
                        ? 'ri-external-link-line'
                        : 'ri-arrow-right-line'
                    "
                    class="mt-2 shrink-0 text-base-content/25 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-primary motion-reduce:transition-none"
                    aria-hidden="true"
                  ></i>
                </span>
              </button>
            </li>
          </ul>
        </section>
      </div>

      <div
        v-else-if="hasCriteria"
        class="px-6 py-16 text-center"
        role="status"
      >
        <i
          class="ri-search-eye-line mb-3 block text-4xl text-base-content/20"
          aria-hidden="true"
        ></i>
        <p class="font-medium">{{ translate("common.search.noMatches") }}</p>
        <p class="mt-1 text-sm text-base-content/45">
          {{ translate("common.search.noMatchesHint") }}
        </p>
      </div>
    </div>
  </ScrollableContainer>
</template>

<script setup>
import HighlightedText from "@/ui/display/HighlightedText.vue";
import Tooltip from "@/ui/display/Tooltip.vue";
import ScrollableContainer from "@/ui/display/ScrollableContainer.vue";
import { useLocale } from "@/i18n";
import { FULL_DATE_OPTIONS } from "@/i18n/format-date.js";
import { formatArticleTag } from "@/features/blog/utils/article-fields";

const props = defineProps({
  hasCriteria: {
    type: Boolean,
    default: false,
  },
  isLoading: {
    type: Boolean,
    default: false,
  },
  errorMessage: {
    type: [String, Object],
    default: "",
  },
  groups: {
    type: Array,
    default: () => [],
  },
  activeIndex: {
    type: Number,
    default: -1,
  },
  keyword: {
    type: String,
    default: "",
  },
  tagOnlySearch: {
    type: Boolean,
    default: false,
  },
});

const emit = defineEmits([
  "retry",
  "select",
  "select-type",
  "update:activeIndex",
]);

const {
  t: translate,
  text: localizeText,
  date: formatLocalizedDate,
  number: formatNumber,
} = useLocale();

const isCompactRow = () => !props.hasCriteria;

const displayTitle = (result) =>
  result.isLicenseEntry ? localizeText(result.title) : result.title;

const metadataValue = (meta) => {
  if (
    meta.rawValue != null &&
    /^(date|created|updated|modified|modifiedDate|uploadDate)$/.test(meta.key)
  ) {
    const options = { ...FULL_DATE_OPTIONS };
    if (/[T\s]\d{1,2}:\d{2}/.test(String(meta.rawValue))) {
      Object.assign(options, { hour: "2-digit", minute: "2-digit" });
    }
    return formatLocalizedDate(meta.rawValue, options);
  }
  if (meta.key === "length" && Number.isFinite(Number(meta.rawValue))) {
    return translate(
      "common.counts.characters",
      { count: formatNumber(Number(meta.rawValue)) },
      Number(meta.rawValue),
    );
  }
  return localizeText(meta.value);
};

const shouldMoveChangelogDateToSummary = (result) =>
  result?.type === "changelog" && Boolean(result.date) && props.tagOnlySearch;

const getResultSummary = (result) => {
  if (shouldMoveChangelogDateToSummary(result)) {
    return formatLocalizedDate(result.date);
  }
  if (result.isLicenseEntry) {
    return localizeText(result.summary || "");
  }
  return result?.summary || "";
};

const shouldShowResultSummary = (result) => {
  if (!props.hasCriteria) return false;
  if (shouldMoveChangelogDateToSummary(result)) return true;
  if (!result?.summary) return false;
  if (props.keyword.trim()) return true;
  return !["novel", "changelog"].includes(result.type);
};

const shouldShowMetaRow = (result) => {
  if (!props.hasCriteria) return false;
  return Boolean(
    (result.date &&
      !result.metadata?.length &&
      !shouldMoveChangelogDateToSummary(result)) ||
      result.tags?.length ||
      result.metadata?.length,
  );
};
</script>
