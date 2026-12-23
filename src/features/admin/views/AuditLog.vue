<template>
  <section class="space-y-3.5 sm:space-y-5" aria-labelledby="admin-audit-title">
    <header
      class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:items-end sm:gap-4"
    >
      <div class="min-w-0">
        <p
          lang="en"
          class="mb-1.5 hidden text-xs font-semibold tracking-widest text-base-content/60 uppercase sm:block"
        >
          Security &amp; Traceability
        </p>
        <h1
          id="admin-audit-title"
          class="font-serif text-2xl font-bold tracking-tight sm:text-3xl"
        >
          {{ t("admin.sections.audit") }}
        </h1>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="btn btn-outline border-base-300"
          :disabled="busy"
          @click="load(result?.page)"
        >
          <i class="ri-refresh-line text-base" aria-hidden="true"></i
          >{{ t("admin.refresh") }}
        </button>
      </div>
    </header>
    <StateNotice :error="error" :loading="busy && !result" />
    <div v-if="result">
      <div class="border-b border-base-300">
        <div
          class="-mb-px flex max-w-full min-w-0 items-center overflow-x-auto scrollbar-none [&::-webkit-scrollbar]:hidden"
        >
          <div
            class="tabs tabs-border flex-nowrap"
            role="group"
            :aria-label="t('admin.auditResource')"
          >
            <button
              v-for="option in adminAuditResources"
              :key="option"
              type="button"
              class="tab shrink-0 whitespace-nowrap"
              :class="{ 'tab-active font-medium': resource === option }"
              :aria-pressed="resource === option"
              @click="
                resource = option;
                load(1);
              "
            >
              {{ t("admin.auditResources." + option) }}
            </button>
          </div>
        </div>
      </div>
      <StateNotice :empty="!logs.length" />
      <template v-if="logs.length">
        <MobileTableBar
          :selection="selection"
          :sort="sort"
          :columns="sortColumns"
          :disabled="busy"
        />

        <ul class="divide-y divide-base-300/75 md:hidden">
          <li
            v-for="entry in logs"
            :key="entry.id"
            class="px-1 py-2.5 transition-colors hover:bg-base-200/45"
          >
            <div class="flex items-start gap-2.5">
              <input
                type="checkbox"
                class="checkbox checkbox-xs mt-0.5 shrink-0"
                :checked="selection.isSelected(entry.id)"
                :disabled="busy"
                :aria-label="t('admin.selectItem') + ' · ' + entry.action"
                @change="selection.toggle(entry.id, $event.target.checked)"
              />
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-1.5">
                  <RouterLink
                    class="badge badge-soft badge-primary badge-xs shrink-0 hover:underline"
                    :to="entry.resource"
                  >
                    {{ t("admin.auditResources." + entry.resource) }}
                  </RouterLink>
                  <span class="font-mono text-xs font-semibold wrap-anywhere">{{
                    entry.action
                  }}</span>
                </div>
                <div
                  v-if="entry.targetId || entry.summary"
                  class="mt-1 space-y-0.5 text-xs"
                >
                  <p
                    v-if="entry.targetId"
                    class="font-mono text-base-content/80 wrap-anywhere"
                  >
                    {{ entry.targetId }}
                  </p>
                  <p
                    v-if="entry.summary"
                    class="text-base-content/65 wrap-anywhere"
                  >
                    {{ entry.summary }}
                  </p>
                </div>
              </div>
            </div>

            <div
              class="mt-1.5 flex items-center justify-between gap-2 ps-6 text-xs text-base-content/60 tabular-nums"
            >
              <span class="truncate">@{{ entry.actorLogin }}</span>
              <span class="shrink-0">{{
                formatShortDate(entry.createdAt)
              }}</span>
            </div>
          </li>
        </ul>

        <div class="hidden overflow-x-auto md:block">
          <table class="table table-sm">
            <thead>
              <tr>
                <th class="w-px">
                  <input
                    type="checkbox"
                    class="checkbox checkbox-xs"
                    :aria-label="t('admin.selectAll')"
                    :checked="selection.allSelected.value"
                    :indeterminate="selection.someSelected.value"
                    @change="selection.toggleAll($event.target.checked)"
                  />
                </th>
                <SortHeader
                  :sort="sort"
                  column="createdAt"
                  :label="t('admin.auditTime')"
                  class="whitespace-nowrap"
                />
                <SortHeader
                  :sort="sort"
                  column="resource"
                  :label="t('admin.auditResource')"
                  class="whitespace-nowrap"
                />
                <SortHeader
                  :sort="sort"
                  column="action"
                  :label="t('admin.actions')"
                  class="whitespace-nowrap"
                />
                <SortHeader
                  :sort="sort"
                  column="target"
                  :label="t('admin.auditTarget')"
                />
                <SortHeader
                  :sort="sort"
                  column="actor"
                  :label="t('admin.auditActor')"
                  class="whitespace-nowrap"
                />
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="entry in logs"
                :key="entry.id"
                class="hover:bg-base-200/45"
              >
                <td class="w-px">
                  <input
                    type="checkbox"
                    class="checkbox checkbox-xs"
                    :checked="selection.isSelected(entry.id)"
                    :disabled="busy"
                    :aria-label="t('admin.selectItem') + ' · ' + entry.action"
                    @change="selection.toggle(entry.id, $event.target.checked)"
                  />
                </td>
                <td class="whitespace-nowrap text-xs text-base-content/70">
                  {{ formatDate(entry.createdAt) }}
                </td>
                <td class="whitespace-nowrap">
                  <RouterLink
                    class="link link-hover link-primary"
                    :to="entry.resource"
                  >
                    {{ t("admin.auditResources." + entry.resource) }}
                  </RouterLink>
                </td>
                <td class="whitespace-nowrap">
                  <span class="font-mono">{{ entry.action }}</span>
                </td>
                <td class="min-w-0">
                  <span
                    v-if="entry.targetId"
                    class="wrap-anywhere font-mono text-xs"
                    >{{ entry.targetId }}</span
                  >
                  <span
                    v-if="entry.summary"
                    class="block wrap-anywhere text-xs text-base-content/65"
                    >{{ entry.summary }}</span
                  >
                  <span
                    v-else-if="!entry.targetId"
                    class="text-xs text-base-content/50"
                    >—</span
                  >
                </td>
                <td class="whitespace-nowrap text-xs text-base-content/75">
                  @{{ entry.actorLogin }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
      <div
        v-if="pages > 1"
        class="flex justify-end border-t border-base-300/70 px-0 py-3 md:px-4"
      >
        <div class="join">
          <button
            class="btn btn-square btn-sm join-item"
            :aria-label="t('admin.previous')"
            :disabled="busy || result.page <= 1"
            @click="load(result.page - 1)"
          >
            <i class="ri-arrow-left-s-line" aria-hidden="true"></i>
          </button>
          <span
            class="join-item flex items-center border-y border-base-300 px-3 text-sm tabular-nums"
            >{{ result.page }} / {{ pages }}</span
          >
          <button
            class="btn btn-square btn-sm join-item"
            :aria-label="t('admin.next')"
            :disabled="busy || result.page >= pages"
            @click="load(result.page + 1)"
          >
            <i class="ri-arrow-right-s-line" aria-hidden="true"></i>
          </button>
        </div>
      </div>
      <BatchBar
        :count="selection.count.value"
        :busy="busy"
        @clear="selection.clear()"
      >
        <button
          type="button"
          class="btn btn-outline btn-sm border-base-300"
          @click="exportSelected"
        >
          <i class="ri-download-2-line text-sm" aria-hidden="true"></i
          >{{ t("admin.exportSelectedCsv") }}
        </button>
      </BatchBar>
    </div>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import { useLocale } from "@/i18n";
import { useAdminRequest } from "@/features/admin/composables/useAdminRequest";
import { useBatchSelection } from "@/features/admin/composables/useBatchSelection";
import { useTableSort } from "@/features/admin/composables/useTableSort";
import { downloadBlob } from "@/core/utils/dom/download";
import { adminAuditResources } from "../../../../shared/admin.js";
import BatchBar from "@/features/admin/components/BatchBar.vue";
import MobileTableBar from "@/features/admin/components/MobileTableBar.vue";
import SortHeader from "@/features/admin/components/SortHeader.vue";
import StateNotice from "@/features/admin/components/StateNotice.vue";

const { t, locale } = useLocale();
const { busy, error, result, run } = useAdminRequest();
const resource = ref("all");
const logs = computed(() => result.value?.logs ?? []);
const selection = useBatchSelection(logs);
const pages = computed(() =>
  Math.ceil((result.value?.total ?? 0) / (result.value?.pageSize || 25)),
);
const sortColumns = computed(() => [
  { id: "createdAt", label: t("admin.auditTime") },
  { id: "resource", label: t("admin.auditResource") },
  { id: "action", label: t("admin.actions") },
  { id: "target", label: t("admin.auditTarget") },
  { id: "actor", label: t("admin.auditActor") },
]);
const formatDate = (value) =>
  new Intl.DateTimeFormat(locale.value, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
const formatShortDate = (value) =>
  new Intl.DateTimeFormat(locale.value, {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
const sort = useTableSort({
  defaultKey: "createdAt",
  defaultDir: "desc",
  columns: {
    createdAt: { defaultDir: "desc" },
    resource: { defaultDir: "asc" },
    action: { defaultDir: "asc" },
    target: { defaultDir: "asc" },
    actor: { defaultDir: "asc" },
  },
  onChange: () => void load(1),
});
function load(page = 1) {
  selection.clear();
  return run(
    "audit?" +
      new URLSearchParams({
        resource: resource.value,
        sort: sort.key.value,
        dir: sort.dir.value,
        page,
      }),
  );
}
onMounted(() => void load());

const csvCell = (value) => {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
};
function exportSelected() {
  const list = selection.selectedItems.value;
  if (!list.length) return;
  const rows = list.map((entry) =>
    [
      new Date(entry.createdAt).toISOString(),
      entry.resource,
      entry.action,
      entry.targetId ?? "",
      entry.summary ?? "",
      entry.actorLogin,
    ]
      .map(csvCell)
      .join(","),
  );
  const blob = new Blob(
    [
      ["time,resource,action,target,summary,actor", ...rows].join("\r\n") +
        "\r\n",
    ],
    { type: "text/csv;charset=utf-8" },
  );
  downloadBlob(blob, `audit-logs-${new Date().toISOString().slice(0, 10)}.csv`);
}
</script>
