<template>
  <template v-if="rows.length">
    <div
      v-if="sortable"
      class="flex items-center gap-2.5 border-b border-base-300/70 pb-2 text-xs text-base-content/70 sm:gap-4"
    >
      <span class="w-7 shrink-0 text-center font-semibold">#</span>
      <button
        type="button"
        class="group/sort inline-flex min-w-0 flex-1 cursor-pointer items-center gap-1 font-semibold transition-colors hover:text-base-content"
        :class="sort.key.value === 'label' ? 'text-base-content' : ''"
        @click="sort.toggle('label')"
      >
        <span>{{ t("admin.fields.title") }}</span>
        <i
          :class="sortIcon('label')"
          class="text-sm leading-none"
          aria-hidden="true"
        ></i>
      </button>
      <div class="flex shrink-0 items-center gap-3">
        <button
          v-if="hasComments"
          type="button"
          class="group/sort inline-flex cursor-pointer items-center gap-1 font-semibold transition-colors hover:text-base-content"
          :class="sort.key.value === 'comments' ? 'text-base-content' : ''"
          @click="sort.toggle('comments')"
        >
          <i
            :class="sortIcon('comments')"
            class="text-sm leading-none"
            aria-hidden="true"
          ></i>
          <span>{{ t("admin.commentsCount") }}</span>
        </button>
        <button
          type="button"
          class="group/sort inline-flex cursor-pointer items-center gap-1 font-semibold transition-colors hover:text-base-content"
          :class="sort.key.value === 'reads' ? 'text-base-content' : ''"
          @click="sort.toggle('reads')"
        >
          <i
            :class="sortIcon('reads')"
            class="text-sm leading-none"
            aria-hidden="true"
          ></i>
          <span>{{ t("admin.reads") }}</span>
        </button>
      </div>
    </div>
    <ol class="list">
      <li
        v-for="(row, index) in displayRows"
        :key="row.kind + ':' + row.id"
        class="list-row items-center px-0"
      >
        <span
          class="badge badge-sm w-7 tabular-nums whitespace-nowrap"
          :class="
            (row.rank ?? index + 1) <= 3
              ? (row.rank ?? index + 1) <= 2
                ? (row.rank ?? index + 1) <= 1
                  ? 'badge-primary'
                  : 'badge-soft badge-primary'
                : 'badge-soft badge-secondary'
              : 'badge-ghost'
          "
          >{{ row.rank ?? index + 1 }}</span
        >
        <div class="list-col-grow min-w-0">
          <div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <RouterLink
              v-if="row.to"
              :to="row.to"
              class="link link-hover block wrap-anywhere text-sm font-medium"
              >{{ row.label }}</RouterLink
            >
            <span v-else class="block wrap-anywhere text-sm">{{
              row.label
            }}</span>
            <span
              v-if="row.chapterCount != null"
              class="text-xs text-base-content/55 tabular-nums"
              >{{ t("admin.chapterCount", { count: row.chapterCount }) }}</span
            >
          </div>
          <progress
            class="progress progress-primary mt-1.5 block h-1 w-full max-w-65"
            :value="row.reads"
            :max="peak"
            :aria-label="row.label + ' · ' + t('admin.reads')"
          ></progress>
        </div>
        <div class="flex shrink-0 items-center gap-3 text-end tabular-nums">
          <span
            v-if="row.comments != null"
            class="inline-flex items-center gap-1 text-xs text-base-content/60"
            :title="t('admin.commentsCount')"
            :aria-label="t('admin.commentsCount') + ': ' + row.comments"
          >
            <i class="ri-chat-3-line text-sm" aria-hidden="true"></i
            >{{ number(row.comments) }}
          </span>
          <span class="min-w-8 text-sm font-semibold">{{
            number(row.reads)
          }}</span>
        </div>
      </li>
    </ol>
  </template>
  <p v-else class="py-8 text-center text-sm text-base-content/65">
    {{ t("admin.empty") }}
  </p>
</template>

<script setup>
import { computed } from "vue";
import { useLocale } from "@/i18n";
import { useTableSort } from "@/features/admin/composables/useTableSort";

const props = defineProps({
  rows: { type: Array, required: true },
  maximum: Number,
  sortable: Boolean,
});
const { t, number } = useLocale();
const sort = useTableSort({
  defaultKey: "reads",
  defaultDir: "desc",
  columns: {
    label: { type: "string", get: (row) => row.label, defaultDir: "asc" },
    comments: {
      type: "number",
      get: (row) => row.comments ?? -1,
      defaultDir: "desc",
    },
    reads: { type: "number", get: (row) => row.reads ?? 0, defaultDir: "desc" },
  },
});
const hasComments = computed(() =>
  props.rows.some((row) => row.comments != null),
);
const displayRows = computed(() =>
  props.sortable ? sort.sortRows(props.rows) : props.rows,
);
const sortIcon = (column) => {
  const state = sort.ariaSort(column);
  if (state === "ascending") return "ri-arrow-up-s-line text-primary";
  if (state === "descending") return "ri-arrow-down-s-line text-primary";
  return "ri-expand-up-down-line opacity-35 group-hover/sort:opacity-80";
};
const peak = computed(() =>
  Math.max(
    1,
    props.maximum ?? Math.max(...props.rows.map(({ reads }) => reads)),
  ),
);
</script>
