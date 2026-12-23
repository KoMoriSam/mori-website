<template>
  <Drawer
    :visible="visible"
    :title="t('admin.history')"
    panel-class="max-w-2xl"
    :scroll-key="resource"
    @close="emit('close')"
  >
    <StateNotice :error="error" :loading="busy && !result" :empty="Boolean(result && !result.backups.length)" />
    <template v-if="result?.backups.length">
      <ul class="list">
        <li
          v-for="backup in result.backups"
          :key="backup.id"
          class="list-row items-center px-0 max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:justify-between"
        >
          <div class="list-col-grow min-w-44 flex-1">
            <p class="font-serif font-semibold">
              <span class="sm:hidden">{{ formatShortDate(backup.updatedAt) }}</span>
              <span class="hidden sm:inline">{{ formatDate(backup.updatedAt) }}</span>
            </p>
            <p class="mt-0.5 text-xs text-base-content/70 sm:text-sm">
              <span class="badge badge-soft badge-sm" :class="operationStyle[backup.operation]">{{ t("admin.operations." + backup.operation) }}</span>
              <span v-if="backup.itemId"> · {{ backup.itemId }}</span>
              · {{ backup.count }} → {{ backup.nextCount }}
            </p>
          </div>
          <div class="flex shrink-0 gap-1.5 max-sm:ms-auto">
            <button type="button" class="btn btn-ghost btn-sm" @click="preview(backup.id)">
              <i class="ri-eye-line text-sm" aria-hidden="true"></i>{{ t("admin.preview") }}
            </button>
            <button type="button" class="btn btn-outline btn-sm border-base-300" @click="emit('restore', backup.id)">
              <i class="ri-arrow-go-back-line text-sm" aria-hidden="true"></i>{{ t("admin.restore") }}
            </button>
          </div>
          <pre v-if="selected?.id === backup.id" class="list-col-wrap mt-2 max-h-128 w-full overflow-auto wrap-anywhere whitespace-pre-wrap rounded-box bg-base-200/75 p-3 font-mono text-xs">{{ selected.content }}</pre>
        </li>
      </ul>
    </template>
  </Drawer>
</template>

<script setup>
import { shallowRef, watch } from "vue";
import { useAdminRequest } from "@/features/admin/composables/useAdminRequest";
import { useLocale } from "@/i18n";
import Drawer from "./Drawer.vue";
import StateNotice from "./StateNotice.vue";

const props = defineProps({ visible: Boolean, resource: { type: String, required: true } });
const emit = defineEmits(["close", "restore"]);
const { t, locale } = useLocale();
const { busy, error, result, run } = useAdminRequest();
const selected = shallowRef(null);
const operationStyle = { create: "badge-success", update: "badge-info", delete: "badge-error", expire: "badge-warning", restore: "badge-secondary" };
const formatDate = (date) => new Intl.DateTimeFormat(locale.value, { dateStyle: "medium", timeStyle: "short" }).format(new Date(date));
const formatShortDate = (date) => new Intl.DateTimeFormat(locale.value, { dateStyle: "short", timeStyle: "short" }).format(new Date(date));

watch(() => props.visible, (visible) => {
  if (!visible) return;
  selected.value = null;
  void run(props.resource + "/backups");
});
async function preview(id) {
  if (selected.value?.id === id) {
    selected.value = null;
    return;
  }
  const value = await run(props.resource + "/backups/" + id, { replace: false });
  if (value) selected.value = { id, content: JSON.stringify(value.items ?? value.overrides, null, 2) };
}
</script>
