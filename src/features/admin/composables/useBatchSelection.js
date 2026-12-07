import { computed, reactive, toValue, watch } from "vue";

export function useBatchSelection(itemsSource, { idKey = "id", isSelectable = () => true } = {}) {
  const selected = reactive(new Set());
  const selectableItems = computed(() => (toValue(itemsSource) || []).filter((item) => isSelectable(item)));
  const selectableIds = computed(() => selectableItems.value.map((item) => item[idKey]));

  watch(selectableIds, (ids) => {
    const allowed = new Set(ids);
    for (const id of [...selected]) {
      if (!allowed.has(id)) selected.delete(id);
    }
  });

  const selectedIds = computed(() => selectableIds.value.filter((id) => selected.has(id)));
  const selectedItems = computed(() => selectableItems.value.filter((item) => selected.has(item[idKey])));
  const count = computed(() => selectedIds.value.length);
  const allSelected = computed(() => selectableIds.value.length > 0 && count.value === selectableIds.value.length);
  const someSelected = computed(() => count.value > 0 && !allSelected.value);

  const isSelected = (id) => selected.has(id);
  function toggle(id, checked) {
    if (checked) selected.add(id);
    else selected.delete(id);
  }
  function toggleAll(checked) {
    for (const id of selectableIds.value) toggle(id, checked);
  }
  function clear() {
    selected.clear();
  }

  return {
    selected,
    selectedIds,
    selectedItems,
    count,
    allSelected,
    someSelected,
    isSelected,
    toggle,
    toggleAll,
    clear,
  };
}
