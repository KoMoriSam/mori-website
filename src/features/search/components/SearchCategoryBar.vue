<template>
  <footer
    class="flex gap-2 border-t border-base-300 bg-base-200/45 items-center justify-between p-2"
  >
    <div
      role="tablist"
      :aria-label="translate('common.search.categoryBarLabel')"
      class="tabs tabs-box tabs-xs"
    >
      <button
        type="button"
        role="tab"
        class="tab shrink-0 whitespace-nowrap"
        :class="{ 'tab-active font-medium': selectedTypes.length === 0 }"
        :aria-selected="selectedTypes.length === 0"
        @click="emit('select', '')"
      >
        {{ translate("common.search.allTypes") }}
      </button>

      <button
        v-for="tab in visibleTabs"
        :key="tab.value"
        type="button"
        role="tab"
        class="tab shrink-0 whitespace-nowrap"
        :class="{
          'tab-active font-medium': isTypeActive(tab.value),
          'opacity-45':
            hasCriteria && tab.matchCount === 0 && !isTypeActive(tab.value),
        }"
        :aria-selected="isTypeActive(tab.value)"
        @click="emit('select', tab.value)"
      >
        {{ tab.label }}
      </button>
    </div>

    <div class="flex shrink-0 items-center gap-3 text-xs text-base-content/45">
      <span v-if="hasCriteria" class="tabular-nums">
        {{
          translate(
            "common.counts.results",
            { count: resultCount },
            resultCount,
          )
        }}
      </span>
      <span class="flex items-center gap-2">
        <span>
          <kbd class="kbd kbd-xs">↑</kbd><kbd class="kbd kbd-xs">↓</kbd>
          {{ translate("common.search.select") }}
        </span>
        <span>
          <kbd class="kbd kbd-xs">Enter</kbd>
          {{ translate("common.search.open") }}
        </span>
      </span>
    </div>
  </footer>
</template>

<script setup>
import { computed } from "vue";
import { useLocale } from "@/i18n";

const props = defineProps({
  types: {
    type: Array,
    default: () => [],
  },
  selectedTypes: {
    type: Array,
    default: () => [],
  },
  typeCounts: {
    type: Object,
    default: () => new Map(),
  },
  hasCriteria: {
    type: Boolean,
    default: false,
  },
  resultCount: {
    type: Number,
    default: 0,
  },
});

const emit = defineEmits(["select"]);
const { t: translate } = useLocale();

const isTypeActive = (value) =>
  props.selectedTypes.length === 1 && props.selectedTypes[0] === value;

const visibleTabs = computed(() =>
  props.types
    .filter((type) => type.count > 0)
    .map((type) => ({
      value: type.value,
      label: translate(type.labelKey),
      matchCount: props.typeCounts.get(type.value) || 0,
    })),
);
</script>
