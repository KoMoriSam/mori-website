import { computed, ref } from "vue";
import { useLocale } from "@/i18n";

export function useTableSort({
  defaultKey = "",
  defaultDir = "desc",
  allowClear = !defaultKey,
  columns = {},
  onChange,
} = {}) {
  const { locale } = useLocale();
  const key = ref(defaultKey);
  const dir = ref(defaultDir);

  const collator = computed(
    () => new Intl.Collator(locale.value, { numeric: true, sensitivity: "base" }),
  );

  function defaultDirFor(column) {
    return columns[column]?.defaultDir ?? "asc";
  }

  function toggle(column) {
    const initialDir = defaultDirFor(column);
    if (key.value !== column) {
      key.value = column;
      dir.value = initialDir;
    } else if (dir.value === initialDir) {
      dir.value = initialDir === "asc" ? "desc" : "asc";
    } else if (allowClear) {
      key.value = defaultKey;
      dir.value = defaultDir;
    } else {
      dir.value = initialDir;
    }
    onChange?.({ key: key.value, dir: dir.value });
  }

  function ariaSort(column) {
    if (key.value !== column) return "none";
    return dir.value === "asc" ? "ascending" : "descending";
  }

  function compareValues(a, b, type) {
    if (a == null && b == null) return 0;
    if (a == null) return -1;
    if (b == null) return 1;
    if (type === "number" || type === "date") return Number(a) - Number(b);
    return collator.value.compare(String(a), String(b));
  }

  function sortRows(rows, fallbackCompare) {
    if (!rows?.length) return [];
    const indexed = rows.map((row, index) => ({ row, index }));
    if (!key.value) {
      if (!fallbackCompare) return rows;
      return indexed
        .sort((a, b) => fallbackCompare(a.row, b.row) || a.index - b.index)
        .map(({ row }) => row);
    }
    const spec = columns[key.value];
    if (!spec) return rows;
    const factor = dir.value === "asc" ? 1 : -1;
    return indexed
      .sort((a, b) => {
        const delta = spec.compare
          ? spec.compare(a.row, b.row, collator.value)
          : compareValues(spec.get(a.row), spec.get(b.row), spec.type ?? "string");
        return delta ? delta * factor : a.index - b.index;
      })
      .map(({ row }) => row);
  }

  return { key, dir, toggle, ariaSort, sortRows };
}
