<template>
  <div
    class="flex items-center justify-between gap-2 border-b border-base-300/75 px-1 py-1.5 text-xs text-base-content/70 md:hidden"
  >
    <label
      class="inline-flex min-h-8 cursor-pointer items-center gap-2 select-none"
      :class="{ 'cursor-not-allowed opacity-50': selectDisabled }"
    >
      <input
        type="checkbox"
        class="checkbox checkbox-xs"
        :aria-label="t('admin.selectAll')"
        :checked="selection.allSelected.value"
        :indeterminate="selection.someSelected.value"
        :disabled="selectDisabled"
        @change="selection.toggleAll($event.target.checked)"
      />
      <span class="font-medium tabular-nums">{{ selectionLabel }}</span>
    </label>

    <ActionMenu
      v-if="columns.length"
      :label="t('admin.sort')"
      :disabled="disabled"
      :groups="sortGroups"
      align="end"
      trigger-class="btn btn-ghost btn-xs max-w-44 font-normal text-base-content/75"
      @select="sort.toggle"
    >
      <template #trigger>
        <i :class="triggerIcon" class="text-sm shrink-0" aria-hidden="true"></i>
        <span class="truncate">{{ activeLabel }}</span>
      </template>
    </ActionMenu>
  </div>
</template>

<script setup>
import { computed } from "vue";
import { useLocale } from "@/i18n";
import ActionMenu from "@/ui/display/ActionMenu.vue";

const props = defineProps({
  selection: { type: Object, required: true },
  sort: { type: Object, required: true },
  columns: { type: Array, required: true },
  disabled: Boolean,
  selectDisabled: Boolean,
});

const { t } = useLocale();

const selectionLabel = computed(() =>
  props.selection.count.value
    ? t("admin.selectedCount", { count: props.selection.count.value })
    : t("admin.all"),
);

const activeColumn = computed(() =>
  props.columns.find((column) => column.id === props.sort.key.value) ?? null,
);

const activeLabel = computed(() => activeColumn.value?.label || t("admin.sort"));

const triggerIcon = computed(() => {
  if (!activeColumn.value) return "ri-arrow-up-down-line opacity-65";
  return props.sort.dir.value === "asc"
    ? "ri-sort-asc text-primary"
    : "ri-sort-desc text-primary";
});

const sortGroups = computed(() => [
  {
    items: props.columns.map((column) => {
      const state = props.sort.ariaSort(column.id);
      return {
        id: column.id,
        label: column.label,
        active: state !== "none",
        trailingIcon:
          state === "ascending"
            ? "ri-arrow-up-s-line text-primary"
            : state === "descending"
              ? "ri-arrow-down-s-line text-primary"
              : "",
      };
    }),
  },
]);
</script>
