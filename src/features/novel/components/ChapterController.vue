<template>
  <nav
    v-if="sidebarItems.length && variant === 'sidebar'"
    class="space-y-0.5"
    data-pagefind-ignore
    :aria-label="translate('reader.navigation.label')"
  >
    <button
      v-for="item in sidebarItems"
      :key="item.key"
      type="button"
      class="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-base-content/80 transition-colors hover:bg-base-200 hover:text-base-content focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none"
      :class="item.key === 'next' ? 'flex-row-reverse text-right' : 'text-left'"
      :disabled="isLoadingContent || isDisabled"
      :aria-label="`${item.label}: ${item.title}`"
      @click="item.onClick"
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
          :text="item.title"
          class="block min-w-0"
        >
          <span class="block truncate leading-snug font-medium">
            {{ item.title }}
          </span>
        </Tooltip>
      </span>
    </button>
  </nav>

  <nav
    v-else-if="previousChapter || nextChapter"
    class="mt-12 flex border-t border-base-300 pt-6 justify-between font-sans"
    data-pagefind-ignore
    :aria-label="translate('reader.navigation.label')"
  >
    <button
      v-if="previousChapter"
      type="button"
      class="btn btn-sm md:btn-md gap-2 lg:gap-3"
      :disabled="isLoadingContent || isDisabled"
      @click="onHandlePrev"
    >
      <i class="ri-arrow-left-s-line"></i>
      <div class="flex flex-col items-start gap-0.5 leading-[1.1]">
        <span
          class="text-base-content/50 hidden text-[0.5625rem] font-semibold tracking-wide md:block"
        >
          {{ translate("reader.navigation.previous") }}
        </span>
        <span>{{ previousChapter.title }}</span>
      </div>
    </button>

    <button
      v-if="nextChapter"
      type="button"
      class="btn btn-neutral btn-sm md:btn-md ml-auto gap-2 lg:gap-3"
      :disabled="isLoadingContent || isDisabled"
      @click="onHandleNext"
    >
      <div class="flex flex-col items-end gap-0.5 text-right leading-[1.1]">
        <span
          class="text-neutral-content/50 hidden text-[0.5625rem] font-semibold tracking-wide md:block"
        >
          {{ translate("reader.navigation.next") }}
        </span>
        <span>{{ nextChapter.title }}</span>
      </div>
      <i class="ri-arrow-right-s-line"></i>
    </button>
  </nav>
</template>

<script setup>
import { computed } from "vue";
import { storeToRefs } from "pinia";

import Tooltip from "@/ui/display/Tooltip.vue";
import { useChapters } from "@/features/novel/composables/useChapters";
import { useClickLimit } from "@/core/composables/useClickLimit";
import { useNovelStore } from "@/features/novel/store";
import { useLocale } from "@/i18n";

defineProps({
  variant: {
    type: String,
    default: "section",
    validator: (value) => ["section", "sidebar"].includes(value),
  },
});

const { t: translate } = useLocale();
const novelStore = useNovelStore();
const { currentChapterIndex, flatChapters, isLoadingContent } =
  storeToRefs(novelStore);

const { hasPrevious, hasNext, handlePrev, handleNext } = useChapters();
const { isDisabled, handleClick } = useClickLimit();

const previousChapter = computed(() =>
  hasPrevious.value ? flatChapters.value[currentChapterIndex.value - 1] : null,
);
const nextChapter = computed(() =>
  currentChapterIndex.value >= 0 && hasNext.value
    ? flatChapters.value[currentChapterIndex.value + 1]
    : null,
);

const onHandlePrev = () => handleClick(handlePrev);
const onHandleNext = () => handleClick(handleNext);

const sidebarItems = computed(() =>
  [
    previousChapter.value && {
      key: "previous",
      icon: "ri-arrow-left-line",
      label: translate("reader.navigation.previous"),
      title: previousChapter.value.title,
      onClick: onHandlePrev,
    },
    nextChapter.value && {
      key: "next",
      icon: "ri-arrow-right-line",
      label: translate("reader.navigation.next"),
      title: nextChapter.value.title,
      onClick: onHandleNext,
    },
  ].filter(Boolean),
);
</script>
