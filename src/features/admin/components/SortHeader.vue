<template>
  <th scope="col" :aria-sort="state">
    <button
      type="button"
      class="group/sort inline-flex cursor-pointer items-center gap-1 font-semibold transition-colors hover:text-base-content focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      :class="[
        align === 'end' ? 'ms-auto flex-row-reverse' : '',
        active ? 'text-base-content' : 'text-base-content/70',
      ]"
      @click="sort.toggle(column)"
    >
      <span><slot>{{ label }}</slot></span>
      <i
        :class="iconClass"
        class="text-sm leading-none transition-opacity"
        aria-hidden="true"
      ></i>
    </button>
  </th>
</template>

<script setup>
import { computed } from "vue";

const props = defineProps({
  sort: { type: Object, required: true },
  column: { type: String, required: true },
  label: { type: String, default: "" },
  align: { type: String, default: "start" },
});

const state = computed(() => props.sort.ariaSort(props.column));
const active = computed(() => state.value !== "none");
const iconClass = computed(() => {
  if (state.value === "ascending") return "ri-arrow-up-s-line text-primary";
  if (state.value === "descending") return "ri-arrow-down-s-line text-primary";
  return "ri-expand-up-down-line opacity-35 group-hover/sort:opacity-80";
});
</script>
