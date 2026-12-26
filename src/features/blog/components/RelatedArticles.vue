<template>
  <section
    v-if="related.length && variant === 'sidebar'"
    class="flex min-h-0 flex-col gap-1.5"
    data-pagefind-ignore
    :aria-labelledby="headingId"
  >
    <div class="flex shrink-0 items-center justify-between gap-2 px-2">
      <h3
        :id="headingId"
        class="min-w-0 truncate text-xs font-semibold text-base-content/55"
      >
        {{ translate("blog.article.related") }}
      </h3>
      <span
        class="shrink-0 text-xs font-medium whitespace-nowrap tabular-nums text-base-content/45"
      >
        {{ relatedCountLabel }}
      </span>
    </div>
    <ScrollableContainer class="min-h-0">
      <ol
        :id="listId"
        class="m-0 min-h-0 list-none space-y-0.5 overflow-y-auto overscroll-contain p-0 pr-1 scrollbar-none"
      >
        <li v-for="(item, index) in related" :key="item.id">
          <RouterLink
            :to="item.routePath"
            :lang="item.lang"
            class="flex items-start gap-2 rounded-lg px-2 py-1.5 text-sm text-base-content/80 transition-colors hover:bg-base-200 hover:text-base-content focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none"
            @click="navigate(item, $event)"
          >
            <i
              :class="[
                reasonIcon(item.relatedReason),
                'mt-0.5 shrink-0 text-base leading-none text-base-content/55',
              ]"
              aria-hidden="true"
            ></i>
            <span class="min-w-0 flex-1">
              <Tooltip
                overflow-only
                placement="bottom"
                align="start"
                as="span"
                trigger-class=""
                :text="item.title"
                class="block min-w-0"
              >
                <span class="block truncate leading-snug font-medium">
                  <span
                    class="mr-1 font-normal tabular-nums text-base-content/45"
                    >{{ index + 1 }}.</span
                  >{{ item.title }}
                </span>
              </Tooltip>
              <span
                class="mt-0.5 block truncate text-xs leading-snug text-base-content/50"
              >
                {{
                  translate(`blog.article.relatedReasons.${item.relatedReason}`)
                }}
              </span>
            </span>
          </RouterLink>
        </li>
      </ol>
    </ScrollableContainer>
  </section>

  <section
    v-else-if="related.length"
    class="not-prose mt-8 font-sans"
    data-pagefind-ignore
    data-toc-ignore
    :aria-labelledby="headingId"
  >
    <div class="mb-3 flex items-baseline justify-between gap-2">
      <h2 :id="headingId" class="min-w-0 text-base font-bold">
        {{ translate("blog.article.related") }}
      </h2>
      <span
        class="shrink-0 text-xs font-medium whitespace-nowrap tabular-nums text-base-content/50"
      >
        {{ relatedCountLabel }}
      </span>
    </div>
    <ol
      :id="listId"
      class="m-0 list-none divide-y divide-base-300/60 p-0 text-sm leading-relaxed"
    >
      <li v-for="(item, index) in visibleArticles" :key="item.id">
        <RouterLink
          :to="item.routePath"
          :lang="item.lang"
          class="group -mx-3 block px-3 py-4 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none"
          @click="navigate(item, $event)"
        >
          <span class="flex items-start justify-between gap-3">
            <span
              class="min-w-0 font-semibold text-base-content wrap-break-word decoration-primary/50 underline-offset-4 group-hover:text-primary group-focus-visible:text-primary"
            >
              <span class="mr-1.5 font-normal tabular-nums text-base-content/45"
                >{{ index + 1 }}.</span
              >{{ item.title }}
            </span>
            <i
              class="ri-arrow-right-line mt-0.5 shrink-0 text-base-content/35 transition-colors group-hover:text-primary"
              aria-hidden="true"
            ></i>
          </span>
          <span
            class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-base-content/50"
          >
            <CatalogMeta :icon="reasonIcon(item.relatedReason)">
              {{
                translate(`blog.article.relatedReasons.${item.relatedReason}`)
              }}
            </CatalogMeta>
            <CatalogMeta
              v-if="item.publishedDate"
              tag="time"
              :datetime="item.publishedDate"
              icon="ri-calendar-line"
            >
              {{ date(item.publishedDate) }}
            </CatalogMeta>
            <CatalogMeta v-if="item.readingTime" icon="ri-time-line">
              {{
                translate(
                  "common.counts.minutes",
                  { count: item.readingTime },
                  item.readingTime,
                )
              }}
            </CatalogMeta>
            <CatalogMeta
              v-if="item.displayTags.length"
              icon="ri-price-tag-3-line"
            >
              {{ item.displayTags.join(" · ") }}
            </CatalogMeta>
          </span>
        </RouterLink>
      </li>
    </ol>
    <button
      v-if="related.length > INITIAL_VISIBLE_COUNT"
      type="button"
      class="btn btn-ghost btn-sm mt-2"
      :aria-expanded="expanded"
      :aria-controls="listId"
      @click="expanded = !expanded"
    >
      {{
        translate(
          expanded
            ? "blog.article.relatedCollapse"
            : "blog.article.relatedExpand",
        )
      }}
      <i
        :class="expanded ? 'ri-arrow-up-s-line' : 'ri-arrow-down-s-line'"
        aria-hidden="true"
      ></i>
    </button>
  </section>
</template>

<script setup>
import { computed, ref, useId, watch } from "vue";
import { RouterLink } from "vue-router";
import { useLocale } from "@/i18n";
import ScrollableContainer from "@/ui/display/ScrollableContainer.vue";
import Tooltip from "@/ui/display/Tooltip.vue";
import CatalogMeta from "@/ui/navigation/CatalogMeta.vue";
import {
  formatArticleTag,
  normalizeArticleDate,
} from "@/features/blog/utils/article-fields";
import { estimateReadingTime } from "@/features/blog/utils/reading-time";

const props = defineProps({
  articles: { type: Array, default: () => [] },
  variant: {
    type: String,
    default: "section",
    validator: (value) => ["section", "sidebar"].includes(value),
  },
  resetKey: { type: String, default: "" },
});
const emit = defineEmits(["navigate"]);
const { t: translate, date, number: formatNumber } = useLocale();
const headingId = `related-articles-${useId()}`;
const listId = `${headingId}-list`;
const INITIAL_VISIBLE_COUNT = 5;
const expanded = ref(false);

const reasonIcon = (reason) =>
  ["mutual", "mentioned", "backlink"].includes(reason)
    ? "ri-links-line"
    : "ri-node-tree";

const related = computed(() =>
  props.variant === "sidebar"
    ? props.articles
    : props.articles.map((article) => ({
        ...article,
        publishedDate: normalizeArticleDate(article.date),
        readingTime:
          Number(article.length) > 0
            ? estimateReadingTime(article.length)
            : null,
        displayTags: (article.tags || []).slice(0, 2).map(formatArticleTag),
      })),
);
const relatedCountLabel = computed(() =>
  translate(
    "common.counts.articles",
    { count: formatNumber(related.value.length) },
    related.value.length,
  ),
);
const visibleArticles = computed(() =>
  expanded.value
    ? related.value
    : related.value.slice(0, INITIAL_VISIBLE_COUNT),
);

watch(
  () => props.resetKey,
  () => {
    expanded.value = false;
  },
);

function navigate(article, event) {
  if (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  ) {
    emit("navigate", article, event);
  }
}
</script>
