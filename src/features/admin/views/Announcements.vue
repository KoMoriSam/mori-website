<template>
  <section
    class="space-y-3.5 sm:space-y-5"
    aria-labelledby="admin-announcements-title"
  >
    <header
      class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:items-end sm:gap-4"
    >
      <div class="min-w-0">
        <p
          lang="en"
          class="mb-1.5 hidden text-xs font-semibold tracking-widest text-base-content/60 uppercase sm:block"
        >
          Site Updates
        </p>
        <h1
          id="admin-announcements-title"
          class="font-serif text-2xl font-bold tracking-tight sm:text-3xl"
        >
          {{ t("admin.sections.announcements") }}
        </h1>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="btn btn-outline hidden border-base-300 sm:inline-flex"
          :disabled="!result"
          @click="history = true"
        >
          <i class="ri-history-line text-base" aria-hidden="true"></i
          >{{ t("admin.history") }}
        </button>
        <button
          type="button"
          class="btn btn-outline hidden border-base-300 sm:inline-flex"
          :disabled="!result?.items.length || exporting"
          @click="exportItems(result.items, 'announcements.zip')"
        >
          <i class="ri-download-2-line text-base" aria-hidden="true"></i
          >{{ t("admin.exportAll") }}
        </button>
        <button
          type="button"
          class="btn btn-outline hidden border-base-300 sm:inline-flex"
          :disabled="busy"
          @click="load"
        >
          <i class="ri-refresh-line text-base" aria-hidden="true"></i
          >{{ t("admin.refresh") }}
        </button>
        <button
          type="button"
          class="btn btn-primary"
          :disabled="!result || busy"
          @click="openEditor(null)"
        >
          <i class="ri-add-line text-base" aria-hidden="true"></i
          >{{ t("admin.newAnnouncement") }}
        </button>
        <ActionMenu
          :label="t('admin.actions')"
          :groups="headerActionGroups"
          align="end"
          trigger-class="btn btn-outline btn-square border-base-300 sm:hidden"
          @select="chooseHeaderAction"
        >
          <template #trigger>
            <i class="ri-more-2-fill text-base" aria-hidden="true"></i>
          </template>
        </ActionMenu>
      </div>
    </header>
    <StateNotice :error="!editor ? error : ''" :loading="busy && !result" />
    <div v-if="result">
      <div
        class="flex flex-col gap-2 md:flex-row md:flex-nowrap md:items-end md:justify-between md:gap-x-4 md:border-b md:border-base-300"
      >
        <div class="min-w-0 flex-1 max-md:border-b max-md:border-base-300">
          <div
            class="-mb-px flex items-center overflow-x-auto scrollbar-none [&::-webkit-scrollbar]:hidden"
          >
            <div
              class="tabs tabs-border flex-nowrap"
              role="group"
              :aria-label="t('admin.status')"
            >
              <button
                v-for="(count, status) in filters"
                :key="status"
                type="button"
                class="tab shrink-0 whitespace-nowrap gap-1.5"
                :class="{ 'tab-active font-medium': filter === status }"
                :aria-pressed="filter === status"
                @click="filter = status"
              >
                {{
                  t(
                    status === "all"
                      ? "admin.all"
                      : "admin.announcementStatus." + status,
                  )
                }}
                <span class="text-xs opacity-65 tabular-nums">{{ count }}</span>
              </button>
            </div>
          </div>
        </div>
        <div
          class="flex w-full shrink-0 flex-wrap items-center justify-end gap-2 pb-1 md:w-auto md:pb-2"
        >
          <label class="input input-sm w-full md:w-56">
            <i
              class="ri-search-line text-sm text-base-content/60"
              aria-hidden="true"
            ></i>
            <input
              v-model.trim="query"
              type="search"
              :aria-label="t('admin.searchAnnouncements')"
              :placeholder="t('admin.searchAnnouncements')"
            />
          </label>
        </div>
      </div>
      <StateNotice :empty="!items.length" />
      <template v-if="items.length">
        <MobileTableBar
          :selection="selection"
          :sort="sort"
          :columns="sortColumns"
          :disabled="busy"
        />

        <ul class="divide-y divide-base-300/75 md:hidden">
          <li
            v-for="item in items"
            :key="item.id"
            class="cursor-pointer px-1 py-2.5 transition-colors hover:bg-base-200/45"
            @click="onRowClick(item, $event)"
          >
            <div class="flex items-start gap-2.5">
              <input
                type="checkbox"
                class="checkbox checkbox-xs mt-1 shrink-0"
                :checked="selection.isSelected(item.id)"
                :disabled="busy"
                :aria-label="t('admin.selectItem') + ' · ' + item.title"
                @change="selection.toggle(item.id, $event.target.checked)"
              />
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span
                    v-if="item.pinned"
                    class="badge badge-xs badge-soft badge-primary shrink-0"
                    >{{ t("common.badges.pinned") }}</span
                  >
                  <p
                    class="min-w-0 text-sm leading-snug font-semibold wrap-anywhere"
                  >
                    {{ item.title }}
                  </p>
                </div>
                <p
                  class="mt-0.5 line-clamp-2 wrap-anywhere text-xs text-base-content/65"
                >
                  {{ item.summary }}
                </p>
              </div>
              <div class="flex shrink-0 items-center gap-1">
                <span
                  class="badge badge-soft badge-xs shrink-0"
                  :class="statusStyle[item.status]"
                  >{{ t("admin.announcementStatus." + item.status) }}</span
                >
                <ActionMenu
                  :label="t('admin.actions') + ' · ' + item.title"
                  :disabled="busy"
                  :groups="actionGroups(item, true)"
                  align="end"
                  trigger-class="btn btn-ghost btn-square btn-sm"
                  @select="(action) => chooseAction(action, item)"
                >
                  <template #trigger>
                    <i class="ri-more-2-fill text-base" aria-hidden="true"></i>
                  </template>
                </ActionMenu>
              </div>
            </div>

            <div
              class="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 ps-6 text-xs"
            >
              <div class="flex flex-wrap items-center gap-1.5">
                <span
                  class="badge badge-xs badge-soft"
                  :class="toneStyles[item.tone]"
                  >{{ t(announcementToneKey[item.tone] || announcementToneKey.info) }}</span
                >
                <span
                  class="badge badge-xs"
                  :class="
                    item.priority === 'important'
                      ? 'badge-soft badge-warning'
                      : 'badge-ghost'
                  "
                >
                  {{ t("admin.priorities." + item.priority) }}
                </span>
                <span class="badge badge-xs badge-ghost font-mono"
                  >r{{ item.revision }}</span
                >
              </div>
              <div
                class="ms-auto flex flex-wrap items-center gap-1 text-base-content/60 tabular-nums"
              >
                <time :datetime="item.startsAt">{{
                  formatShortDate(item.startsAt)
                }}</time>
                <template v-if="item.endsAt">
                  <span aria-hidden="true">–</span>
                  <time :datetime="item.endsAt">{{
                    formatShortDate(item.endsAt)
                  }}</time>
                </template>
              </div>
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
                  column="tone"
                  :label="t('admin.fields.tone')"
                  class="w-px whitespace-nowrap"
                />
                <SortHeader
                  :sort="sort"
                  column="priority"
                  :label="t('admin.fields.priority')"
                  class="w-px whitespace-nowrap"
                />
                <SortHeader
                  :sort="sort"
                  column="title"
                  :label="t('admin.fields.title')"
                />
                <SortHeader
                  :sort="sort"
                  column="revision"
                  :label="t('admin.revision')"
                  class="w-px whitespace-nowrap"
                />
                <SortHeader
                  :sort="sort"
                  column="status"
                  :label="t('admin.status')"
                  class="w-px whitespace-nowrap"
                />
                <SortHeader
                  :sort="sort"
                  column="startsAt"
                  :label="t('admin.range')"
                  class="whitespace-nowrap"
                />
                <th class="w-px whitespace-nowrap text-end">
                  {{ t("admin.actions") }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="item in items"
                :key="item.id"
                class="hover:bg-base-200/45"
              >
                <td class="w-px">
                  <input
                    type="checkbox"
                    class="checkbox checkbox-xs"
                    :checked="selection.isSelected(item.id)"
                    :disabled="busy"
                    :aria-label="t('admin.selectItem') + ' · ' + item.title"
                    @change="selection.toggle(item.id, $event.target.checked)"
                  />
                </td>
                <td class="whitespace-nowrap">
                  <span
                    class="badge badge-sm badge-soft"
                    :class="toneStyles[item.tone]"
                    >{{ t(announcementToneKey[item.tone] || announcementToneKey.info) }}</span
                  >
                </td>
                <td class="whitespace-nowrap">
                  <span
                    class="badge badge-sm"
                    :class="
                      item.priority === 'important'
                        ? 'badge-soft badge-warning'
                        : 'badge-ghost'
                    "
                  >
                    {{ t("admin.priorities." + item.priority) }}
                  </span>
                </td>
                <th scope="row" class="min-w-0">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span
                      v-if="item.pinned"
                      class="badge badge-xs badge-soft badge-primary shrink-0"
                      >{{ t("common.badges.pinned") }}</span
                    >
                    <p class="min-w-0 wrap-anywhere font-semibold">
                      {{ item.title }}
                    </p>
                  </div>
                  <p
                    class="mt-1 line-clamp-2 wrap-anywhere text-xs font-normal text-base-content/65"
                  >
                    {{ item.summary }}
                  </p>
                </th>
                <td class="whitespace-nowrap">
                  <span class="badge badge-sm badge-ghost font-mono"
                    >r{{ item.revision }}</span
                  >
                </td>
                <td class="whitespace-nowrap">
                  <span
                    class="badge badge-soft badge-sm shrink-0"
                    :class="statusStyle[item.status]"
                    >{{ t("admin.announcementStatus." + item.status) }}</span
                  >
                </td>
                <td class="whitespace-nowrap text-xs text-base-content/70">
                  <time :datetime="item.startsAt">{{
                    formatDate(item.startsAt)
                  }}</time>
                  <time
                    v-if="item.endsAt"
                    :datetime="item.endsAt"
                    class="block"
                    >{{ formatDate(item.endsAt) }}</time
                  >
                </td>
                <td class="w-px whitespace-nowrap text-end">
                  <div class="flex justify-end gap-1">
                    <button
                      type="button"
                      class="btn btn-ghost btn-sm"
                      :disabled="busy"
                      @click="openEditor(item)"
                    >
                      <i class="ri-edit-line text-sm" aria-hidden="true"></i
                      >{{ t("admin.edit") }}
                    </button>
                    <ActionMenu
                      :label="t('admin.actions')"
                      :disabled="busy"
                      :groups="actionGroups(item)"
                      trigger-class="btn btn-ghost btn-square btn-sm"
                      @select="(action) => chooseAction(action, item)"
                    >
                      <template #trigger
                        ><i
                          class="ri-more-2-fill text-base"
                          aria-hidden="true"
                        ></i
                      ></template>
                    </ActionMenu>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
      <BatchBar
        :count="selection.count.value"
        :busy="busy || exporting"
        @clear="selection.clear()"
      >
        <button
          type="button"
          class="btn btn-outline btn-sm border-base-300"
          :disabled="busy"
          @click="runBatch('pin')"
        >
          <i class="ri-pushpin-line text-sm" aria-hidden="true"></i
          >{{ t("admin.pin") }}
        </button>
        <button
          type="button"
          class="btn btn-outline btn-sm border-base-300"
          :disabled="busy"
          @click="runBatch('unpin')"
        >
          <i class="ri-unpin-line text-sm" aria-hidden="true"></i
          >{{ t("admin.unpin") }}
        </button>
        <button
          v-if="hasActiveSelected"
          type="button"
          class="btn btn-outline btn-sm border-base-300"
          :disabled="busy"
          @click="confirmBatch('expire')"
        >
          <i class="ri-timer-line text-sm" aria-hidden="true"></i
          >{{ t("admin.expire") }}
        </button>
        <button
          type="button"
          class="btn btn-outline btn-sm border-base-300"
          :disabled="exporting"
          @click="
            exportItems(
              selection.selectedItems.value,
              'announcements-selected.zip',
            )
          "
        >
          <i class="ri-download-2-line text-sm" aria-hidden="true"></i
          >{{ t("admin.exportSelected") }}
        </button>
        <button
          type="button"
          class="btn btn-outline btn-sm border-base-300 text-error"
          :disabled="busy"
          @click="confirmBatch('delete')"
        >
          <i class="ri-delete-bin-line text-sm" aria-hidden="true"></i
          >{{ t("admin.delete") }}
        </button>
      </BatchBar>
    </div>
  </section>
  <AnnouncementDrawer
    :visible="editor"
    :item="editing"
    :busy="editorBusy"
    :error="editorError"
    :conflict="conflict"
    @close="closeEditor"
    @save="save"
    @reload="reloadEditor"
    @resolve-conflict="resolveEditorConflict"
  />
  <HistoryDrawer
    :visible="history"
    resource="announcements"
    @close="history = false"
    @restore="(id) => confirm('restore', { id })"
  />
  <Modal
    :visible="Boolean(pending)"
    :title="t('admin.' + (pending?.action ?? 'delete'))"
    :description="pendingDescription"
    button-mode="confirm"
    :button-text="t('admin.confirm')"
    :cancel-text="t('admin.cancel')"
    :on-submit="execute"
    @close="closePending"
  />
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useLocale } from "@/i18n";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { useAdminRequest } from "@/features/admin/composables/useAdminRequest";
import { useBatchSelection } from "@/features/admin/composables/useBatchSelection";
import { useTableSort } from "@/features/admin/composables/useTableSort";
import { useAnnouncementStore } from "@/features/announcements/store";
import { saveAnnouncementWithRetry } from "@/features/announcements/utils/save";
import Modal from "@/ui/overlay/Modal.vue";
import ActionMenu from "@/ui/display/ActionMenu.vue";
import { downloadBlob } from "@/core/utils/dom/download";
import { useToast } from "@/core/composables/useToast";
import BatchBar from "@/features/admin/components/BatchBar.vue";
import MobileTableBar from "@/features/admin/components/MobileTableBar.vue";
import SortHeader from "@/features/admin/components/SortHeader.vue";
import StateNotice from "@/features/admin/components/StateNotice.vue";
import {
  announcementToneKey,
  formatAnnouncementDate,
} from "@/features/announcements/utils/format";
import HistoryDrawer from "@/features/admin/components/HistoryDrawer.vue";
import AnnouncementDrawer from "@/features/admin/components/AnnouncementDrawer.vue";
import { formatAnnouncementMarkdown } from "../../../../shared/announcements.js";

const { t, locale } = useLocale();
const auth = useMoriAuth();
const toast = useToast({ soft: true });
const route = useRoute();
const router = useRouter();
const announcementStore = useAnnouncementStore();
const { busy, error, result, run } = useAdminRequest();
const filter = ref("all");
const editor = ref(false);
const editing = shallowRef(null);
const savingEditor = ref(false);
const conflict = shallowRef(null);
const editorError = ref("");
const pending = shallowRef(null);
const history = ref(false);
const exporting = ref(false);
const query = ref("");
let editorRequest = null;
const editorBusy = computed(() => busy.value || savingEditor.value);
const statusStyle = {
  active: "badge-success",
  scheduled: "badge-info",
  expired: "badge-ghost",
};
const toneStyles = {
  info: "badge-info",
  warning: "badge-warning",
  error: "badge-error",
};
const toneOrder = { info: 1, warning: 2, error: 3 };
const priorityOrder = { normal: 1, important: 2 };
const statusOrder = { expired: 1, scheduled: 2, active: 3 };
const sort = useTableSort({
  columns: {
    tone: {
      type: "number",
      get: (item) => toneOrder[item.tone] ?? 0,
      defaultDir: "desc",
    },
    priority: {
      type: "number",
      get: (item) => priorityOrder[item.priority] ?? 0,
      defaultDir: "desc",
    },
    title: { type: "string", get: (item) => item.title, defaultDir: "asc" },
    revision: {
      type: "number",
      get: (item) => item.revision ?? 0,
      defaultDir: "desc",
    },
    status: {
      type: "number",
      get: (item) => statusOrder[item.status] ?? 0,
      defaultDir: "desc",
    },
    startsAt: {
      type: "date",
      get: (item) => Date.parse(item.startsAt) || 0,
      defaultDir: "desc",
    },
  },
});
const filters = computed(() => ({
  all: result.value.items.length,
  ...result.value.counts,
}));
const items = computed(() => {
  const key = query.value.toLowerCase();
  const filtered = (result.value?.items || []).filter(
    (item) =>
      (filter.value === "all" || item.status === filter.value) &&
      [item.title, item.summary, item.id].some((entry) =>
        entry.toLowerCase().includes(key),
      ),
  );
  return sort.sortRows(
    filtered,
    (a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)),
  );
});
const selection = useBatchSelection(items);
const hasActiveSelected = computed(() =>
  selection.selectedItems.value.some((item) => item.status === "active"),
);
const pendingDescription = computed(() => {
  if (!pending.value) return "";
  if (pending.value.batchIds)
    return t("admin.confirmBatchCount", {
      count: pending.value.batchIds.length,
    });
  return pending.value.item?.title ?? t("admin.confirmRestore");
});

const sortColumns = computed(() => [
  { id: "startsAt", label: t("admin.range") },
  { id: "status", label: t("admin.status") },
  { id: "priority", label: t("admin.fields.priority") },
  { id: "tone", label: t("admin.fields.tone") },
  { id: "title", label: t("admin.fields.title") },
  { id: "revision", label: t("admin.revision") },
]);
const headerActionGroups = computed(() => [
  {
    items: [
      {
        id: "refresh",
        icon: "ri-refresh-line",
        label: t("admin.refresh"),
        disabled: busy.value,
      },
      {
        id: "history",
        icon: "ri-history-line",
        label: t("admin.history"),
        disabled: !result.value,
      },
      {
        id: "export-all",
        icon: "ri-download-2-line",
        label: t("admin.exportAll"),
        disabled: !result.value?.items.length || exporting.value,
      },
    ],
  },
]);
function chooseHeaderAction(action) {
  if (action === "refresh") void load();
  else if (action === "history") history.value = true;
  else if (action === "export-all")
    void exportItems(result.value.items, "announcements.zip");
}
function onRowClick(item, event) {
  if (busy.value || event.target.closest("a, button, input, label")) return;
  openEditor(item);
}
function actionGroups(item, includeEdit = false) {
  return [
    {
      items: [
        ...(includeEdit
          ? [{ id: "edit", icon: "ri-edit-line", label: t("admin.edit") }]
          : []),
        {
          id: "pin",
          icon: "ri-pushpin-line",
          label: t(item.pinned ? "admin.unpin" : "admin.pin"),
        },
        {
          id: "bump",
          icon: "ri-notification-line",
          label: t("admin.bump", { revision: item.revision }),
        },
        ...(item.status === "active"
          ? [{ id: "expire", icon: "ri-timer-line", label: t("admin.expire") }]
          : []),
        { id: "export", icon: "ri-download-2-line", label: t("admin.export") },
      ],
    },
    {
      items: [
        {
          id: "delete",
          icon: "ri-delete-bin-line",
          label: t("admin.delete"),
          destructive: true,
        },
      ],
    },
  ];
}
function chooseAction(action, item) {
  if (action === "edit") openEditor(item);
  else if (action === "pin") void update(item, { pinned: !item.pinned });
  else if (action === "bump") void update(item, {}, true);
  else if (action === "export") download(item);
  else confirm(action, item);
}
const formatDate = (date) =>
  formatAnnouncementDate(date, true, locale.value);
const formatShortDate = (date) =>
  formatAnnouncementDate(date, true, locale.value);
const resource = "announcements";
const itemPath = (id) => resource + "/" + encodeURIComponent(id);
const load = () => run(resource);
onMounted(() => void load());
onBeforeUnmount(() => editorRequest?.abort());
watch(
  () => [
    route.query.edit,
    route.query.expire,
    route.query.create,
    result.value,
  ],
  ([edit, expire, create, data], previous) => {
    if (
      !data ||
      (previous?.[3] &&
        edit === previous[0] &&
        expire === previous[1] &&
        create === previous[2])
    )
      return;
    if (create === "1") return openEditor(null);
    const item = data.items.find(({ id }) => id === (edit || expire));
    if (item && edit) openEditor(item);
    if (item && expire && item.status === "active") confirm("expire", item);
  },
);
function openEditor(item) {
  editing.value = item;
  error.value = "";
  editorError.value = "";
  conflict.value = null;
  editor.value = true;
}
function clearShortcut() {
  if (route.query.edit || route.query.expire || route.query.create)
    void router.replace({ name: "admin-announcements" });
}
function closeEditor() {
  editorRequest?.abort();
  editorRequest = null;
  savingEditor.value = false;
  conflict.value = null;
  editorError.value = "";
  editor.value = false;
  clearShortcut();
}
function reloadEditor() {
  closeEditor();
  void load();
}
function resolveEditorConflict({ action, latest }) {
  if (action === "discard") {
    closeEditor();
    return;
  }
  editing.value = action === "recreate" ? null : { ...latest };
  conflict.value = null;
  editorError.value = "";
}
async function mutate(path, method, data = {}) {
  const value = await run(path, {
    method,
    data: { ...data, expectedUpdatedAt: result.value.updatedAt },
  });
  if (value) void announcementStore.fetchAnnouncements({ force: true });
  return value;
}
function update(item, changes, bumpRevision = false) {
  return mutate(itemPath(item.id), "PUT", { item: changes, bumpRevision });
}
async function save(item, bumpRevision) {
  if (editorBusy.value || conflict.value || !result.value) return;
  const original = editing.value;
  if (original && !Object.keys(item).length && !bumpRevision) {
    closeEditor();
    return;
  }
  editorRequest?.abort();
  const controller = new AbortController();
  editorRequest = controller;
  savingEditor.value = true;
  editorError.value = "";
  try {
    const outcome = await saveAnnouncementWithRetry({
      original,
      item,
      bumpRevision,
      expectedUpdatedAt: result.value.updatedAt,
      signal: controller.signal,
    });
    if (controller.signal.aborted || outcome.status === "aborted") return;
    if (outcome.status === "conflict") {
      result.value = outcome.data;
      conflict.value = { latest: outcome.latest, data: outcome.data };
      editorError.value = t(
        outcome.latest
          ? "announcements.editor.conflict"
          : "announcements.editor.removed",
      );
      return;
    }
    result.value = outcome.data;
    closeEditor();
    toast.success(t("admin.saved"));
    void announcementStore.fetchAnnouncements({ force: true });
  } catch (failure) {
    if (controller.signal.aborted) return;
    const code = failure?.payload?.error;
    if (
      failure?.status === 401 ||
      code === "ADMIN_FORBIDDEN" ||
      code === "ACCOUNT_DISABLED"
    ) {
      void auth.retry();
    }
    const key =
      code === "INVALID_ANNOUNCEMENT"
        ? "invalidAnnouncement"
        : code === "DUPLICATE_ANNOUNCEMENT_ID"
          ? "duplicateAnnouncementId"
          : "failed";
    editorError.value = t("announcements.editor." + key);
    toast.error(editorError.value, { duration: 4000 });
  } finally {
    if (editorRequest === controller) {
      savingEditor.value = false;
      editorRequest = null;
    }
  }
}
async function runBatch(action, ids = selection.selectedIds.value) {
  if (!ids.length) return;
  const value = await mutate(resource + "/batch", "POST", { action, ids });
  if (value) selection.clear();
}
function confirm(action, item) {
  history.value = false;
  pending.value = { action, item };
}
function confirmBatch(action) {
  history.value = false;
  pending.value = { action, batchIds: [...selection.selectedIds.value] };
}
function closePending() {
  pending.value = null;
  clearShortcut();
}
function execute() {
  const { action, item, batchIds } = pending.value;
  if (batchIds) {
    void runBatch(action, batchIds);
    return;
  }
  const path =
    action === "restore"
      ? resource + "/backups/" + item.id + "/restore"
      : itemPath(item.id) + (action === "expire" ? "/expire" : "");
  void mutate(path, action === "delete" ? "DELETE" : "POST");
  clearShortcut();
}
const filename = (item) =>
  item.id.replace(/[^\p{Letter}\p{Number}._-]+/gu, "-").replace(/^\.+/, "") ||
  "announcement";
const download = (item) =>
  downloadBlob(
    new Blob([formatAnnouncementMarkdown(item)], { type: "text/markdown" }),
    filename(item) + ".md",
  );
async function exportItems(list, archiveName) {
  if (!list?.length) return;
  exporting.value = true;
  try {
    const { BlobWriter, TextReader, ZipWriter } =
      await import("@zip.js/zip.js");
    const writer = new ZipWriter(new BlobWriter("application/zip"));
    for (const [index, item] of list.entries()) {
      await writer.add(
        `${index + 1}-${filename(item)}.md`,
        new TextReader(formatAnnouncementMarkdown(item)),
      );
    }
    downloadBlob(await writer.close(), archiveName);
  } catch (failure) {
    console.error(failure);
    toast.error(t("admin.failed"));
  } finally {
    exporting.value = false;
  }
}
</script>
