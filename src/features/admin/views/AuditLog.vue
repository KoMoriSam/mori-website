<template>
  <section class="space-y-5" aria-labelledby="admin-audit-title">
    <header class="flex flex-wrap items-end justify-between gap-4">
      <div class="min-w-0">
        <p lang="en" class="mb-1.5 text-xs font-semibold tracking-widest text-base-content/60 uppercase">Security &amp; Traceability</p>
        <h1 id="admin-audit-title" class="font-serif text-2xl font-bold tracking-tight sm:text-3xl">{{ t("admin.sections.audit") }}</h1>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" class="btn btn-outline border-base-300" :disabled="busy" @click="load(result?.page)">
          <i class="ri-refresh-line text-base" aria-hidden="true"></i>{{ t("admin.refresh") }}
        </button>
      </div>
    </header>
    <StateNotice :error="error" :loading="busy && !result" />
    <div v-if="result">
      <div class="border-b border-base-300">
        <div class="-mb-px flex max-w-full min-w-0 items-center overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div class="tabs tabs-border flex-nowrap" role="group" :aria-label="t('admin.auditResource')">
            <button v-for="option in adminAuditResources" :key="option" type="button" class="tab shrink-0 whitespace-nowrap"
              :class="{ 'tab-active': resource === option }" :aria-pressed="resource === option" @click="resource = option; load(1)">
              {{ t("admin.auditResources." + option) }}
            </button>
          </div>
        </div>
      </div>
      <StateNotice :empty="!logs.length" />
      <table v-if="logs.length" class="table table-sm max-md:block">
        <thead class="max-md:hidden">
          <tr>
            <th class="w-px">
              <input type="checkbox" class="checkbox checkbox-xs" :aria-label="t('admin.selectAll')"
                :checked="selection.allSelected.value" :indeterminate="selection.someSelected.value"
                @change="selection.toggleAll($event.target.checked)" />
            </th>
            <SortHeader :sort="sort" column="createdAt" :label="t('admin.auditTime')" class="whitespace-nowrap" />
            <SortHeader :sort="sort" column="resource" :label="t('admin.auditResource')" class="whitespace-nowrap" />
            <SortHeader :sort="sort" column="action" :label="t('admin.actions')" class="whitespace-nowrap" />
            <SortHeader :sort="sort" column="target" :label="t('admin.auditTarget')" />
            <SortHeader :sort="sort" column="actor" :label="t('admin.auditActor')" class="whitespace-nowrap" />
          </tr>
        </thead>
        <tbody class="max-md:block max-md:divide-y max-md:divide-base-300/70">
          <tr v-for="entry in logs" :key="entry.id" class="hover:bg-base-200/45 max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-3 max-md:gap-y-1 max-md:py-3">
            <td class="md:w-px max-md:hidden">
              <input type="checkbox" class="checkbox checkbox-xs" :checked="selection.isSelected(entry.id)" :disabled="busy"
                :aria-label="t('admin.selectItem') + ' · ' + entry.action" @change="selection.toggle(entry.id, $event.target.checked)" />
            </td>
            <td class="whitespace-nowrap text-xs text-base-content/70 max-md:flex max-md:items-center max-md:gap-2 max-md:p-0">
              <input type="checkbox" class="checkbox checkbox-xs shrink-0 md:hidden" :checked="selection.isSelected(entry.id)" :disabled="busy"
                :aria-label="t('admin.selectItem') + ' · ' + entry.action" @change="selection.toggle(entry.id, $event.target.checked)" />
              {{ formatDate(entry.createdAt) }}
            </td>
            <td class="max-md:p-0"><span class="badge badge-soft badge-sm">{{ t("admin.auditResources." + entry.resource) }}</span></td>
            <td class="max-md:p-0"><span class="badge badge-ghost badge-sm font-mono">{{ entry.action }}</span></td>
            <td class="min-w-0 max-md:w-full max-md:p-0">
              <span v-if="entry.targetId" class="wrap-anywhere font-mono text-xs">{{ entry.targetId }}</span>
              <span v-if="entry.summary" class="block wrap-anywhere text-xs text-base-content/65">{{ entry.summary }}</span>
              <span v-else-if="!entry.targetId" class="text-xs text-base-content/50">—</span>
            </td>
            <td class="text-xs text-base-content/75 max-md:ms-auto max-md:p-0">@{{ entry.actorLogin }}</td>
          </tr>
        </tbody>
      </table>
      <div v-if="pages > 1" class="flex justify-end border-t border-base-300/70 px-4 py-3">
        <div class="join">
          <button class="btn btn-square btn-sm join-item" :aria-label="t('admin.previous')" :disabled="busy || result.page <= 1" @click="load(result.page - 1)"><i class="ri-arrow-left-s-line" aria-hidden="true"></i></button>
          <span class="join-item flex items-center border-y border-base-300 px-3 text-sm tabular-nums">{{ result.page }} / {{ pages }}</span>
          <button class="btn btn-square btn-sm join-item" :aria-label="t('admin.next')" :disabled="busy || result.page >= pages" @click="load(result.page + 1)"><i class="ri-arrow-right-s-line" aria-hidden="true"></i></button>
        </div>
      </div>
      <BatchBar :count="selection.count.value" :busy="busy" @clear="selection.clear()">
        <button type="button" class="btn btn-outline btn-sm border-base-300" @click="exportSelected">
          <i class="ri-download-2-line text-sm" aria-hidden="true"></i>{{ t("admin.exportSelectedCsv") }}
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
import SortHeader from "@/features/admin/components/SortHeader.vue";
import StateNotice from "@/features/admin/components/StateNotice.vue";

const { t, locale } = useLocale();
const { busy, error, result, run } = useAdminRequest();
const resource = ref("all");
const logs = computed(() => result.value?.logs ?? []);
const selection = useBatchSelection(logs);
const pages = computed(() => Math.ceil((result.value?.total ?? 0) / (result.value?.pageSize || 25)));
const formatDate = (value) => new Intl.DateTimeFormat(locale.value, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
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
  return run("audit?" + new URLSearchParams({
    resource: resource.value,
    sort: sort.key.value,
    dir: sort.dir.value,
    page,
  }));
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
    [new Date(entry.createdAt).toISOString(), entry.resource, entry.action, entry.targetId ?? "", entry.summary ?? "", entry.actorLogin].map(csvCell).join(","),
  );
  const blob = new Blob([["time,resource,action,target,summary,actor", ...rows].join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" });
  downloadBlob(blob, `audit-logs-${new Date().toISOString().slice(0, 10)}.csv`);
}
</script>
