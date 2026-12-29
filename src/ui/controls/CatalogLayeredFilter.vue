<template>
  <div v-if="groups.length" class="flex flex-wrap items-center gap-x-3 gap-y-2">
    <CatalogFilter
      :model-value="activeGroup"
      :options="primaryOptions"
      :label="primaryLabel"
      :reset-label="resetLabel"
      @update:model-value="emit('update:activeGroup', $event)"
    />
    <div
      v-if="activeChildren.length"
      class="flex flex-wrap items-center gap-x-2 gap-y-1.5"
    >
      <i
        class="ri-corner-down-right-line text-sm text-base-content/40"
        aria-hidden="true"
      ></i>
      <CatalogFilter
        :model-value="selectedChildren"
        :multiple="multipleChildren"
        :options="activeChildren"
        :label="secondaryLabel"
        :reset-label="resetLabel"
        @update:model-value="emit('update:selectedChildren', $event)"
      />
    </div>
  </div>
</template>

<script setup>
import { computed } from "vue";
import CatalogFilter from "@/ui/controls/CatalogFilter.vue";

const props = defineProps({
  groups: {
    type: Array,
    default: () => [],
  },
  activeGroup: {
    type: String,
    default: "",
  },
  selectedChildren: {
    type: [String, Array],
    default: () => [],
  },
  primaryLabel: {
    type: String,
    required: true,
  },
  secondaryLabel: {
    type: String,
    required: true,
  },
  resetLabel: {
    type: String,
    default: "×",
  },
  multipleChildren: {
    type: Boolean,
    default: true,
  },
});

const emit = defineEmits(["update:activeGroup", "update:selectedChildren"]);

const primaryOptions = computed(() =>
  props.groups.map((group) => ({
    value: group.value,
    label: group.label,
  })),
);

const activeChildren = computed(() => {
  if (!props.activeGroup) return [];
  const match = props.groups.find((group) => group.value === props.activeGroup);
  return Array.isArray(match?.children) ? match.children : [];
});
</script>
