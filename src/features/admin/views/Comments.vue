<template>
  <section class="space-y-5" aria-labelledby="admin-comments-title">
    <header class="flex flex-wrap items-end justify-between gap-4">
      <div class="min-w-0">
        <p lang="en" class="mb-1.5 text-xs font-semibold tracking-widest text-base-content/60 uppercase">Community Moderation</p>
        <h1 id="admin-comments-title" class="font-serif text-2xl font-bold tracking-tight sm:text-3xl">{{ t("admin.sections.comments") }}</h1>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" class="btn btn-outline border-base-300" :disabled="busy" @click="load">
          <i class="ri-refresh-line text-base" aria-hidden="true"></i>{{ t("admin.refresh") }}
        </button>
      </div>
    </header>
    <StateNotice :error="error" :loading="busy && !result" />
    <div v-if="result">
      <div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-base-300">
        <div class="-mb-px flex max-w-full min-w-0 items-center overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div class="tabs tabs-border flex-nowrap" role="group" :aria-label="t('admin.status')">
            <button v-for="option in adminCommentScopes" :key="option" type="button" class="tab shrink-0 whitespace-nowrap gap-1.5"
              :class="{ 'tab-active': scope === option }" :aria-pressed="scope === option" @click="scope = option; load()">
              {{ t("admin.commentScopes." + option) }}
              <span class="tabular-nums text-base-content/65">{{ result.counts[option] }}</span>
            </button>
          </div>
        </div>
        <div class="flex w-full flex-wrap items-center justify-end gap-2 pb-2 sm:w-auto">
          <form class="flex w-full items-center gap-2 sm:w-auto" @submit.prevent="load">
            <label class="input input-sm min-w-0 flex-1 sm:w-56">
              <i class="ri-search-line text-sm text-base-content/60" aria-hidden="true"></i>
              <input v-model.trim="query" type="search" :placeholder="t('admin.searchComments')" :aria-label="t('admin.searchComments')" @search="load" />
            </label>
            <button type="submit" class="btn btn-outline btn-sm border-base-300">{{ t("admin.search") }}</button>
          </form>
        </div>
      </div>
      <StateNotice :empty="!discussions.length" />
      <table v-if="discussions.length" class="table table-sm max-md:block">
        <thead class="max-md:hidden">
          <tr>
            <th class="w-px">
              <input type="checkbox" class="checkbox checkbox-xs" :aria-label="t('admin.selectAll')"
                :checked="selection.allSelected.value" :indeterminate="selection.someSelected.value"
                @change="selection.toggleAll($event.target.checked)" />
            </th>
            <SortHeader :sort="sort" column="title" :label="t('admin.discussion')" />
            <SortHeader :sort="sort" column="locked" :label="t('admin.status')" class="whitespace-nowrap" />
            <SortHeader :sort="sort" column="commentCount" :label="t('admin.commentsCount')" class="whitespace-nowrap" />
            <SortHeader :sort="sort" column="updatedAt" :label="t('admin.lastActive')" class="whitespace-nowrap" />
            <th class="w-px whitespace-nowrap text-end">{{ t("admin.actions") }}</th>
          </tr>
        </thead>
        <tbody class="max-md:block max-md:divide-y max-md:divide-base-300/70">
          <tr
            v-for="item in discussions"
            :key="item.id"
            class="cursor-pointer transition-colors max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-3 max-md:gap-y-1.5 max-md:py-3"
            :class="drawerOpen && selectedId === item.id ? 'bg-primary/6' : 'hover:bg-base-200/45'"
            @click="onRowClick(item, $event)"
          >
            <td class="md:w-px max-md:hidden">
              <input type="checkbox" class="checkbox checkbox-xs" :checked="selection.isSelected(item.id)" :disabled="busy"
                :aria-label="t('admin.selectItem') + ' · ' + item.title" @change="selection.toggle(item.id, $event.target.checked)" />
            </td>
            <th scope="row" class="min-w-0 max-md:w-full max-md:p-0">
              <div class="flex items-start gap-2">
                <input type="checkbox" class="checkbox checkbox-xs mt-1 shrink-0 md:hidden" :checked="selection.isSelected(item.id)" :disabled="busy"
                  :aria-label="t('admin.selectItem') + ' · ' + item.title" @change="selection.toggle(item.id, $event.target.checked)" />
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="wrap-anywhere font-semibold">{{ item.title }}</span>
                    <span class="badge badge-soft badge-xs">{{ t("admin.discussionTypes." + item.scope) }}</span>
                  </div>
                  <a v-if="item.url" :href="item.url" target="_blank" rel="noopener noreferrer"
                    class="link link-hover mt-0.5 inline-flex items-center gap-1 text-xs font-normal text-base-content/60">
                    {{ t("admin.openDiscussion") }}<i class="ri-external-link-line" aria-hidden="true"></i>
                  </a>
                </div>
              </div>
            </th>
            <td class="whitespace-nowrap max-md:p-0">
              <span class="badge badge-soft badge-sm" :class="item.locked ? 'badge-warning' : 'badge-success'">
                <i v-if="item.locked" class="ri-lock-line" aria-hidden="true"></i>
                {{ t(item.locked ? "admin.locked" : "admin.discussionOpen") }}
              </span>
            </td>
            <td class="whitespace-nowrap tabular-nums max-md:p-0 max-md:text-xs max-md:text-base-content/70">
              <button
                type="button"
                class="link link-hover inline-flex items-center gap-1"
                :class="drawerOpen && selectedId === item.id ? 'font-semibold text-primary' : ''"
                @click="openDiscussion(item.id)"
              >
                <i class="ri-chat-3-line" aria-hidden="true"></i>
                {{ t("admin.commentCount", { count: item.commentCount }) }}
              </button>
            </td>
            <td class="whitespace-nowrap text-xs text-base-content/70 max-md:p-0">{{ formatDate(item.updatedAt) }}</td>
            <td class="whitespace-nowrap text-end md:w-px max-md:ms-auto max-md:p-0">
              <div class="inline-flex justify-end gap-1">
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  :aria-expanded="drawerOpen && selectedId === item.id"
                  @click="openDiscussion(item.id)"
                >
                  <i class="ri-chat-3-line text-sm" aria-hidden="true"></i>{{ t("admin.latestComments") }}
                </button>
                <button type="button" class="btn btn-outline btn-sm border-base-300" :disabled="busy"
                  @click="openModeration(item, item.locked ? 'unlock' : 'lock')">
                  <i :class="item.locked ? 'ri-lock-unlock-line' : 'ri-lock-line'" class="text-sm" aria-hidden="true"></i>{{ t(item.locked ? "comments.moderation.unlock" : "comments.moderation.lock") }}
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
      <BatchBar :count="selection.count.value" :busy="busy" @clear="selection.clear()">
        <button type="button" class="btn btn-outline btn-sm border-base-300" :disabled="busy" @click="openBatchModeration('lock')">
          <i class="ri-lock-line text-sm" aria-hidden="true"></i>{{ t("comments.moderation.lock") }}
        </button>
        <button type="button" class="btn btn-outline btn-sm border-base-300" :disabled="busy" @click="openBatchModeration('unlock')">
          <i class="ri-lock-unlock-line text-sm" aria-hidden="true"></i>{{ t("comments.moderation.unlock") }}
        </button>
      </BatchBar>
    </div>
  </section>
  <CommentDrawer
    :visible="drawerOpen && Boolean(selectedDiscussion)"
    :discussion="selectedDiscussion"
    :busy="busy"
    :has-prev="selectedIndex > 0"
    :has-next="selectedIndex >= 0 && selectedIndex < discussions.length - 1"
    @close="drawerOpen = false"
    @step="stepDiscussion"
    @moderate="openModeration"
  />
  <ModerationModal v-if="moderation" :action="moderation.action" @confirm="submitModeration" @close="moderation = null" />
</template>

<script setup>
import { computed, onMounted, ref, shallowRef, watch } from "vue";
import { useLocale } from "@/i18n";
import { useAdminRequest } from "@/features/admin/composables/useAdminRequest";
import { useBatchSelection } from "@/features/admin/composables/useBatchSelection";
import { useTableSort } from "@/features/admin/composables/useTableSort";
import ModerationModal from "@/features/comments/components/ModerationModal.vue";
import { adminCommentScopes } from "../../../../shared/admin.js";
import BatchBar from "@/features/admin/components/BatchBar.vue";
import SortHeader from "@/features/admin/components/SortHeader.vue";
import StateNotice from "@/features/admin/components/StateNotice.vue";
import CommentDrawer from "@/features/admin/components/CommentDrawer.vue";

const { t, locale } = useLocale();
const { busy, error, result, run } = useAdminRequest();
const scope = ref("all");
const query = ref("");
const selectedId = ref(null);
const drawerOpen = ref(false);
const moderation = shallowRef(null);

const sort = useTableSort({
  defaultKey: "updatedAt",
  defaultDir: "desc",
  columns: {
    title: { type: "string", get: (item) => item.title, defaultDir: "asc" },
    locked: { type: "number", get: (item) => (item.locked ? 2 : 1), defaultDir: "desc" },
    commentCount: { type: "number", get: (item) => item.commentCount ?? 0, defaultDir: "desc" },
    updatedAt: { type: "date", get: (item) => Date.parse(item.updatedAt) || 0, defaultDir: "desc" },
  },
});

const discussions = computed(() => sort.sortRows(result.value?.discussions ?? []));
const selection = useBatchSelection(discussions);
const selectedIndex = computed(() =>
  selectedId.value ? discussions.value.findIndex((item) => item.id === selectedId.value) : -1,
);
const selectedDiscussion = computed(() =>
  selectedIndex.value >= 0 ? discussions.value[selectedIndex.value] : null,
);

watch(discussions, (list) => {
  if (selectedId.value && !list.some((item) => item.id === selectedId.value)) {
    drawerOpen.value = false;
    selectedId.value = null;
  }
});

const formatDate = (value) => new Intl.DateTimeFormat(locale.value, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
function openDiscussion(id) {
  selectedId.value = id;
  drawerOpen.value = true;
}
function onRowClick(item, event) {
  if (event.target.closest("a, button, input, label")) return;
  openDiscussion(item.id);
}
function stepDiscussion(delta) {
  const target = discussions.value[selectedIndex.value + delta];
  if (target) selectedId.value = target.id;
}
function load() {
  selection.clear();
  return run("comments?" + new URLSearchParams({ scope: scope.value, q: query.value }));
}
onMounted(() => void load());

function openModeration(item, action, commentId) {
  moderation.value = { mode: "single", repo: item.repo, discussionId: item.id, commentId, action };
}
function openBatchModeration(action) {
  moderation.value = {
    mode: "batch",
    action,
    items: selection.selectedItems.value.map((item) => ({ repo: item.repo, discussionId: item.id })),
  };
}
async function submitModeration(reason) {
  const current = moderation.value;
  if (!current) return;
  const ok = current.mode === "batch"
    ? await run("comments/batch", { method: "POST", data: { action: current.action, reason, items: current.items }, replace: false })
    : await run("comments/moderate", { method: "POST", data: { repo: current.repo, discussionId: current.discussionId, commentId: current.commentId, action: current.action, reason }, replace: false });
  if (ok) await load();
}
</script>
