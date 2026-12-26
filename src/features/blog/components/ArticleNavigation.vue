<template>
  <nav
    v-if="sidebarItems.length && variant === 'sidebar'"
    class="space-y-0.5"
    data-pagefind-ignore
    :aria-label="translate('blog.article.navigation')"
  >
    <RouterLink
      v-for="item in sidebarItems"
      :key="item.key"
      :to="getArticleRoute(item.article)"
      :lang="item.article.lang"
      class="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-base-content/80 transition-colors hover:bg-base-200 hover:text-base-content focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none"
      :class="item.key === 'next' ? 'flex-row-reverse text-right' : 'text-left'"
      :aria-label="item.ariaLabel"
      @click="navigate(item.article, $event)"
    >
      <i
        :class="[
          item.icon,
          'shrink-0 text-base leading-none text-base-content/55',
        ]"
        aria-hidden="true"
      ></i>
      <span class="min-w-0 flex-1">
        <span class="block text-xs leading-snug text-base-content/50">
          {{ item.label }}
        </span>
        <Tooltip
          overflow-only
          placement="bottom"
          :align="item.key === 'next' ? 'end' : 'start'"
          as="span"
          trigger-class=""
          :text="item.article.title"
          class="block min-w-0"
        >
          <span class="block truncate leading-snug font-medium">
            {{ item.article.title }}
          </span>
        </Tooltip>
      </span>
    </RouterLink>
  </nav>

  <nav
    v-else-if="previousArticle || nextArticle"
    class="not-prose font-sans flex min-w-0 flex-col items-start gap-2 md:flex-row md:items-stretch md:justify-between"
    data-pagefind-ignore
    :aria-label="translate('blog.article.navigation')"
  >
    <RouterLink
      v-if="previousArticle"
      :to="getArticleRoute(previousArticle)"
      :lang="previousArticle.lang"
      class="btn btn-sm h-fit min-w-0 max-w-full justify-start gap-2 py-1 md:btn-md md:max-w-[calc(50%-0.25rem)] lg:gap-3"
      :aria-label="
        translate('blog.article.previousTitle', {
          p0: previousArticle.title,
        })
      "
      @click="navigate(previousArticle, $event)"
    >
      <i class="ri-arrow-left-s-line shrink-0 text-lg md:text-xl"></i>

      <div
        class="flex min-w-0 flex-1 flex-col items-start gap-0.5 leading-[1.1]"
      >
        <span
          class="text-base-content/50 hidden text-[0.5625rem] font-semibold tracking-wide md:block"
        >
          {{ translate("blog.article.previous") }}
        </span>

        <span class="max-w-full truncate text-left">
          {{ previousArticle.title }}
        </span>

        <time
          v-if="getArticleDate(previousArticle)"
          :datetime="getArticleDate(previousArticle)"
          class="text-base-content/50 text-[0.5625rem] font-semibold tracking-wide"
        >
          {{ translate("blog.article.published") }}
          {{ formatLocalizedDate(getArticleDate(previousArticle)) }}
        </time>
      </div>
    </RouterLink>

    <RouterLink
      v-if="nextArticle"
      :to="getArticleRoute(nextArticle)"
      :lang="nextArticle.lang"
      class="btn btn-neutral btn-sm h-fit min-w-0 max-w-full self-end justify-end gap-2 py-1 md:btn-md md:ml-auto md:max-w-[calc(50%-0.25rem)] md:self-auto lg:gap-3"
      :aria-label="
        translate('blog.article.nextTitle', {
          p0: nextArticle.title,
        })
      "
      @click="navigate(nextArticle, $event)"
    >
      <div class="flex min-w-0 flex-1 flex-col items-end gap-0.5 leading-[1.1]">
        <span
          class="text-neutral-content/50 hidden text-[0.5625rem] font-semibold tracking-wide md:block"
        >
          {{ translate("blog.article.next") }}
        </span>

        <span class="max-w-full truncate text-right">
          {{ nextArticle.title }}
        </span>

        <time
          v-if="getArticleDate(nextArticle)"
          :datetime="getArticleDate(nextArticle)"
          class="text-neutral-content/50 text-[0.5625rem] font-semibold tracking-wide"
        >
          {{ translate("blog.article.published") }}
          {{ formatLocalizedDate(getArticleDate(nextArticle)) }}
        </time>
      </div>

      <i class="ri-arrow-right-s-line shrink-0 text-lg md:text-xl"></i>
    </RouterLink>
  </nav>
</template>

<script setup>
import { computed } from "vue";
import { RouterLink } from "vue-router";
import Tooltip from "@/ui/display/Tooltip.vue";
import { useLocale } from "@/i18n";
import { normalizeArticleDate } from "@/features/blog/utils/article-fields";
import {
  getArticlePath,
  getSourceLocale,
} from "@/features/blog/utils/article-versions";

const props = defineProps({
  previousArticle: { type: Object, default: null },
  nextArticle: { type: Object, default: null },
  variant: {
    type: String,
    default: "section",
    validator: (value) => ["section", "sidebar"].includes(value),
  },
});

const emit = defineEmits(["navigate"]);
const { t: translate, date: formatLocalizedDate } = useLocale();

const sidebarItems = computed(() =>
  [
    props.previousArticle && {
      key: "previous",
      article: props.previousArticle,
      icon: "ri-arrow-left-line",
      label: translate("blog.article.previous"),
      ariaLabel: translate("blog.article.previousTitle", {
        p0: props.previousArticle.title,
      }),
    },
    props.nextArticle && {
      key: "next",
      article: props.nextArticle,
      icon: "ri-arrow-right-line",
      label: translate("blog.article.next"),
      ariaLabel: translate("blog.article.nextTitle", {
        p0: props.nextArticle.title,
      }),
    },
  ].filter(Boolean),
);

const getArticleDate = (article) => normalizeArticleDate(article?.date);

const getArticleRoute = (article) =>
  article.routePath ||
  getArticlePath(article, article.lang || getSourceLocale(article));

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
