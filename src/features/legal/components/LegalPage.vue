<template>
  <ContentPage :eyebrow="eyebrow" :title="t(titleKey)">
    <template #meta>
      <slot name="meta">
        <span class="inline-flex items-center gap-1">
          <i class="ri-calendar-line" aria-hidden="true"></i>
          {{ t("legal.common.lastUpdated") }}
          <time :datetime="LEGAL_UPDATED_AT" class="tabular-nums">
            {{ formatLocalizedDate(`${LEGAL_UPDATED_AT}T00:00:00`) }}
          </time>
        </span>
      </slot>
    </template>

    <template v-if="$slots.actions" #actions>
      <slot name="actions" />
    </template>

    <ReadingLayout
      :toc="tocOptions"
      :aside="false"
      root-tag="div"
      :show-footer="false"
      :classes="layoutClasses"
    >
      <template v-if="relatedLinks.length" #toc-footer="{ close }">
        <div class="flex min-h-0 flex-col gap-1.5">
          <p class="shrink-0 px-2 text-xs font-semibold text-base-content/55">
            {{ t("legal.common.relatedPages") }}
          </p>
          <ul
            class="min-h-0 space-y-0.5 overflow-y-auto overscroll-contain scrollbar-none"
          >
            <li v-for="item in relatedLinks" :key="item.to">
              <RouterLink
                :to="item.to"
                class="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-base-content/80 transition-colors hover:bg-base-200 hover:text-base-content"
                @click="close()"
              >
                <i
                  v-if="item.icon"
                  :class="[item.icon, 'shrink-0 text-base text-base-content/55']"
                  aria-hidden="true"
                ></i>
                <span class="truncate">{{ item.label }}</span>
              </RouterLink>
            </li>
          </ul>
        </div>
      </template>

      <slot>
        <Renderer
          :content="content"
          :lang="locale"
          :content-id="contentId"
          mode="standard"
          class="max-w-none min-w-0 wrap-break-word"
        />
      </slot>
    </ReadingLayout>
  </ContentPage>
</template>

<script setup>
import ContentPage from "@/features/site/components/ContentPage.vue";
import ReadingLayout from "@/features/reader/components/ReadingLayout.vue";
import Renderer from "@/features/markdown/components/Renderer.vue";
import { LEGAL_UPDATED_AT } from "@/features/legal/utils/build-legal-markdown";
import { useLocale } from "@/i18n";

defineProps({
  eyebrow: { type: String, required: true },
  titleKey: { type: String, required: true },
  contentId: { type: String, default: "" },
  content: { type: String, default: "" },
  relatedLinks: { type: Array, default: () => [] },
});

const { t, locale, date: formatLocalizedDate } = useLocale();

const tocOptions = { selector: "h2, h3", minLevel: 2, maxLevel: 3 };
const layoutClasses = {
  page: "[--reader-page-gutter:1rem] sm:[--reader-page-gutter:1.5rem] md:[--reader-page-gutter:3rem] lg:[--reader-page-gutter:4rem] xl:[--reader-page-gutter:5rem]",
  container: "py-2",
};
</script>
