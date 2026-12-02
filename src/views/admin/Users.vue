<template>
  <section aria-labelledby="admin-users-title" class="space-y-5">
    <header class="flex flex-wrap items-end justify-between gap-4">
      <div class="min-w-0">
        <p
          lang="en"
          class="mb-1.5 text-xs font-semibold tracking-widest text-base-content/60 uppercase"
        >
          Accounts &amp; Access
        </p>
        <h1
          id="admin-users-title"
          class="font-serif text-2xl font-bold tracking-tight sm:text-3xl"
        >
          {{ t("admin.sections.users") }}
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

    <div v-if="result" class="space-y-3">
      <div
        class="stats stats-vertical w-full border border-base-300 bg-base-100 sm:stats-horizontal"
      >
        <div v-for="[key, label, icon] in metrics" :key="key" class="stat">
          <div class="stat-figure text-base-content/50">
            <i :class="icon" class="text-xl" aria-hidden="true"></i>
          </div>
          <div class="stat-title">{{ t(label) }}</div>
          <div class="stat-value tabular-nums">
            {{ number(result.stats[key]) }}
          </div>
        </div>
      </div>

      <div
        v-if="result.policy?.canEditPolicy"
        class="flex flex-wrap items-center justify-between gap-2 text-xs text-base-content/75"
      >
        <span>{{ t("admin.defaultUserRole") }}</span>
        <div
          class="tabs tabs-box tabs-sm"
          role="radiogroup"
          :aria-label="t('admin.defaultUserRole')"
        >
          <button
            v-for="role in DEFAULT_USER_ROLES"
            :key="role"
            type="button"
            role="radio"
            :aria-checked="result.policy.defaultRole === role"
            class="tab"
            :class="{
              'tab-active font-medium': result.policy.defaultRole === role,
              'tab-disabled': busy,
            }"
            :disabled="busy"
            @click="setPolicy(role)"
          >
            {{ t("auth.roles." + role) }}
          </button>
        </div>
      </div>
    </div>

    <StateNotice :error="error" :loading="busy && !result" />

    <div v-if="result">
      <div
        class="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-base-300"
      >
        <div
          class="-mb-px flex max-w-full min-w-0 items-center overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <div
            class="tabs tabs-border flex-nowrap"
            role="group"
            :aria-label="t('admin.role')"
          >
            <button
              v-for="option in adminUserFilters"
              :key="option"
              type="button"
              class="tab shrink-0 whitespace-nowrap"
              :class="{ 'tab-active': filter === option }"
              :aria-pressed="filter === option"
              @click="
                filter = option;
                search();
              "
            >
              {{ t("admin.userFilters." + option) }}
            </button>
          </div>
        </div>
        <div
          class="flex w-full flex-wrap items-center justify-end gap-2 pb-2 sm:w-auto"
        >
          <form
            class="flex w-full items-center gap-2 sm:w-auto"
            @submit.prevent="search"
          >
            <label class="input input-sm min-w-0 flex-1 sm:w-56">
              <i
                class="ri-search-line text-sm text-base-content/60"
                aria-hidden="true"
              ></i>
              <input
                v-model.trim="query"
                type="search"
                :placeholder="t('admin.searchUsers')"
                :aria-label="t('admin.searchUsers')"
                @search="search"
              />
            </label>
            <button
              type="submit"
              class="btn btn-outline btn-sm border-base-300"
            >
              {{ t("admin.search") }}
            </button>
          </form>
        </div>
      </div>

      <StateNotice :empty="!users.length" />

      <table v-if="users.length" class="table table-sm max-md:block">
        <thead class="max-md:hidden">
          <tr>
            <th class="w-px">
              <input
                type="checkbox"
                class="checkbox checkbox-xs"
                :aria-label="t('admin.selectAll')"
                :checked="selection.allSelected.value"
                :indeterminate="selection.someSelected.value"
                :disabled="!hasSelectable"
                @change="selection.toggleAll($event.target.checked)"
              />
            </th>
            <SortHeader
              :sort="sort"
              column="uid"
              :label="t('admin.uid')"
              class="w-px whitespace-nowrap"
            />
            <SortHeader
              :sort="sort"
              column="account"
              :label="t('admin.account')"
            />
            <SortHeader
              :sort="sort"
              column="createdAt"
              :label="t('admin.registered')"
              class="whitespace-nowrap"
            />
            <SortHeader
              :sort="sort"
              column="sessions"
              :label="t('admin.sessions')"
              class="whitespace-nowrap"
            />
            <SortHeader
              :sort="sort"
              column="role"
              :label="t('admin.role')"
              class="whitespace-nowrap"
            />
            <SortHeader
              :sort="sort"
              column="status"
              :label="t('admin.status')"
              class="whitespace-nowrap"
            />
            <th class="w-px whitespace-nowrap text-end">
              {{ t("admin.actions") }}
            </th>
          </tr>
        </thead>
        <tbody class="max-md:block max-md:divide-y max-md:divide-base-300/70">
          <tr
            v-for="user in users"
            :key="user.id"
            class="transition-colors max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-3 max-md:gap-y-1.5 max-md:py-3"
            :class="[
              user.manageable || user.current ? 'cursor-pointer' : '',
              inspectingId === user.id
                ? 'bg-primary/6'
                : 'hover:bg-base-200/45',
            ]"
            @click="onRowClick(user, $event)"
          >
            <td class="md:w-px max-md:hidden">
              <input
                type="checkbox"
                class="checkbox checkbox-xs"
                :checked="selection.isSelected(user.id)"
                :disabled="busy || !user.manageable"
                :aria-label="t('admin.selectUser') + ' · ' + user.displayName"
                @change="selection.toggle(user.id, $event.target.checked)"
              />
            </td>
            <td class="whitespace-nowrap md:w-px max-md:hidden">
              <template v-if="canEditUid">
                <span
                  v-if="user.uid == null"
                  class="badge badge-soft badge-warning badge-xs"
                >
                  {{ t("admin.uidUnassigned") }}
                </span>
                <span
                  v-else-if="
                    uidTier(user.uid) === 'owner' ||
                    uidTier(user.uid) === 'reserved'
                  "
                  class="badge badge-soft badge-sm font-mono tabular-nums"
                  :class="
                    uidTier(user.uid) === 'owner'
                      ? 'badge-primary'
                      : 'badge-info'
                  "
                >
                  {{ user.uid }}
                </span>
                <span
                  v-else
                  class="font-mono text-xs tabular-nums text-base-content/75"
                >
                  {{ user.uid }}
                </span>
              </template>
              <span
                v-else-if="user.uid != null"
                class="font-mono text-xs tabular-nums text-base-content/75"
              >
                {{ user.uid }}
              </span>
              <span v-else class="text-xs text-base-content/45">—</span>
            </td>
            <th scope="row" class="max-md:w-full max-md:p-0">
              <div class="flex items-center gap-2">
                <input
                  type="checkbox"
                  class="checkbox checkbox-xs shrink-0 md:hidden"
                  :checked="selection.isSelected(user.id)"
                  :disabled="busy || !user.manageable"
                  :aria-label="t('admin.selectUser') + ' · ' + user.displayName"
                  @change="selection.toggle(user.id, $event.target.checked)"
                />
                <Avatar
                  :src="user.avatarUrl"
                  :name="user.displayName"
                  class="shrink-0"
                />
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5">
                    <span
                      v-if="user.uid != null || canEditUid"
                      class="badge badge-soft badge-xs shrink-0 font-mono tabular-nums md:hidden"
                      :class="
                        canEditUid ? uidBadgeClass(user.uid) : 'badge-ghost'
                      "
                    >
                      {{
                        user.uid != null
                          ? formatUid(user.uid)
                          : t("admin.uidUnassigned")
                      }}
                    </span>
                    <span
                      class="max-w-32 truncate font-semibold sm:max-w-60"
                      :title="user.displayName"
                      >{{ user.displayName }}</span
                    >
                    <span
                      v-if="user.current"
                      class="badge badge-soft badge-primary badge-xs shrink-0 whitespace-nowrap"
                      >{{ t("admin.currentAccount") }}</span
                    >
                  </div>
                  <p
                    class="max-w-44 truncate text-sm font-normal text-base-content/70 sm:max-w-72"
                    :title="accountSubtitle(user)"
                  >
                    {{ accountSubtitle(user) }}
                  </p>
                </div>
              </div>
            </th>
            <td class="max-md:p-0 max-md:text-xs max-md:text-base-content/70">
              {{ new Date(user.createdAt).toLocaleDateString(locale) }}
            </td>
            <td
              class="tabular-nums max-md:p-0 max-md:text-xs max-md:text-base-content/70"
            >
              <button
                v-if="user.manageable || user.current"
                type="button"
                class="link link-hover inline-flex items-center gap-1"
                @click="openDetail(user.id, 'sessions')"
              >
                <span class="md:hidden">{{ t("admin.sessions") }} · </span
                >{{ user.activeSessions }}
              </button>
              <span v-else
                ><span class="md:hidden">{{ t("admin.sessions") }} · </span
                >{{ user.activeSessions }}</span
              >
            </td>
            <td class="max-md:p-0">
              <ActionMenu
                v-if="user.manageable && assignableRoles.length"
                :label="t('admin.role') + ' · ' + user.displayName"
                :disabled="busy"
                :groups="roleGroupsFor(user)"
                :trigger-class="
                  'btn btn-xs font-medium ' + roleButtonStyle[user.role]
                "
                @select="(role) => setRole(user, role)"
              >
                <template #trigger>
                  <i :class="roleIcon[user.role]" aria-hidden="true"></i>
                  <span>{{ t("auth.roles." + user.role) }}</span>
                  <i
                    class="ri-arrow-down-s-line text-xs opacity-70"
                    aria-hidden="true"
                  ></i>
                </template>
              </ActionMenu>
              <span
                v-else
                class="badge badge-soft badge-sm gap-1"
                :class="roleBadgeStyle[user.role]"
              >
                <i :class="roleIcon[user.role]" aria-hidden="true"></i
                >{{ t("auth.roles." + user.role) }}
              </span>
            </td>
            <td class="max-md:p-0">
              <span
                class="badge badge-soft badge-sm"
                :class="
                  user.status === 'active' ? 'badge-success' : 'badge-error'
                "
              >
                {{
                  t(
                    user.status === "active"
                      ? "admin.enabled"
                      : "admin.disabled",
                  )
                }}
              </span>
            </td>
            <td
              class="whitespace-nowrap text-end md:w-px max-md:ms-auto max-md:p-0"
            >
              <div class="inline-flex justify-end gap-1">
                <Tooltip
                  as="button"
                  type="button"
                  :text="t('admin.userDetail')"
                  :aria-label="t('admin.userDetail')"
                  :disabled="busy || (!user.manageable && !user.current)"
                  trigger-class="btn btn-square btn-ghost btn-sm"
                  placement="top"
                  @click="openDetail(user.id, 'profile')"
                >
                  <i
                    class="ri-user-settings-line text-base"
                    aria-hidden="true"
                  ></i>
                </Tooltip>
                <Tooltip
                  as="button"
                  type="button"
                  :text="
                    t(
                      user.status === 'active'
                        ? 'admin.disable'
                        : 'admin.enable',
                    )
                  "
                  :aria-label="
                    t(
                      user.status === 'active'
                        ? 'admin.disable'
                        : 'admin.enable',
                    )
                  "
                  :disabled="!user.manageable || busy"
                  trigger-class="btn btn-square btn-ghost btn-sm"
                  placement="top"
                  @click="
                    confirm(
                      user,
                      user.status === 'active' ? 'disable' : 'enable',
                    )
                  "
                >
                  <i
                    :class="
                      user.status === 'active'
                        ? 'ri-user-forbid-line'
                        : 'ri-user-follow-line'
                    "
                    class="text-base"
                    aria-hidden="true"
                  ></i>
                </Tooltip>
                <Tooltip
                  as="button"
                  type="button"
                  :text="t('admin.revoke')"
                  :aria-label="t('admin.revoke')"
                  :disabled="!user.manageable || busy"
                  trigger-class="btn btn-square btn-ghost btn-sm"
                  placement="top"
                  @click="confirm(user, 'revoke')"
                >
                  <i
                    class="ri-logout-box-r-line text-base"
                    aria-hidden="true"
                  ></i>
                </Tooltip>
              </div>
            </td>
          </tr>
        </tbody>
      </table>

      <div
        v-if="pages > 1"
        class="flex justify-end border-t border-base-300/70 px-4 py-3"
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
        <ActionMenu
          v-if="assignableRoles.length"
          :label="t('admin.batchSetRole')"
          :disabled="busy"
          :groups="batchRoleGroups"
          trigger-class="btn btn-sm btn-outline border-base-300"
          @select="(role) => runBatch('role', { role })"
        >
          <template #trigger>
            <i class="ri-user-star-line text-sm" aria-hidden="true"></i
            >{{ t("admin.batchSetRole") }}
            <i class="ri-arrow-down-s-line text-sm" aria-hidden="true"></i>
          </template>
        </ActionMenu>
        <button
          type="button"
          class="btn btn-outline btn-sm border-base-300"
          :disabled="busy"
          @click="runBatch('enable')"
        >
          <i class="ri-user-follow-line text-sm" aria-hidden="true"></i
          >{{ t("admin.enable") }}
        </button>
        <button
          type="button"
          class="btn btn-outline btn-sm border-base-300"
          :disabled="busy"
          @click="confirmBatch('disable')"
        >
          <i class="ri-user-forbid-line text-sm" aria-hidden="true"></i
          >{{ t("admin.disable") }}
        </button>
        <button
          type="button"
          class="btn btn-outline btn-sm border-base-300"
          :disabled="busy"
          @click="confirmBatch('revoke')"
        >
          <i class="ri-logout-box-r-line text-sm" aria-hidden="true"></i
          >{{ t("admin.revoke") }}
        </button>
      </BatchBar>
    </div>
  </section>
  <DetailDrawer
    :user="inspecting"
    :initial-tab="inspectTab"
    :can-edit-uid="Boolean(result?.policy?.canEditUid)"
    :can-edit-profile="Boolean(result?.policy?.canEditProfile)"
    :has-prev="inspectingIndex > 0"
    :has-next="
      inspectingIndex >= 0 && inspectingIndex < inspectableUsers.length - 1
    "
    @close="inspectingId = null"
    @step="stepInspecting"
    @changed="onDetailChanged"
  />
  <Modal
    :visible="Boolean(pending)"
    :title="t('admin.' + (pending?.action ?? 'disable'))"
    :description="pendingDescription"
    button-mode="confirm"
    :button-text="t('admin.confirm')"
    :cancel-text="t('admin.cancel')"
    :on-submit="execute"
    @close="pending = null"
  />
</template>

<script setup>
import { computed, onMounted, ref, shallowRef } from "vue";
import { useLocale } from "@/i18n";
import Avatar from "@/components/auth/Avatar.vue";
import Tooltip from "@/components/display/Tooltip.vue";
import ActionMenu from "@/components/display/menu/ActionMenu.vue";
import Modal from "@/components/interaction/overlay/Modal.vue";
import { useAdminRequest } from "@/composables/admin/useAdminRequest";
import { useBatchSelection } from "@/composables/admin/useBatchSelection";
import { useTableSort } from "@/composables/admin/useTableSort";
import { useMoriAuth } from "@/composables/auth/useMoriAuth";
import { adminUserFilters } from "../../../shared/admin.js";
import { DEFAULT_USER_ROLES } from "../../../shared/roles.js";
import { formatUid, uidTier } from "../../../shared/users.js";
import BatchBar from "@/components/admin/BatchBar.vue";
import SortHeader from "@/components/admin/SortHeader.vue";
import StateNotice from "@/components/admin/StateNotice.vue";
import DetailDrawer from "@/components/admin/users/DetailDrawer.vue";

const { t, number, locale } = useLocale();
const auth = useMoriAuth();
const { busy, error, result, run } = useAdminRequest();
const metrics = [
  ["users", "admin.registeredUsers", "ri-group-line"],
  ["activeSessions", "admin.sessions", "ri-pulse-line"],
  ["members", "admin.memberUsers", "ri-vip-crown-line"],
  ["staff", "admin.userFilters.staff", "ri-shield-user-line"],
];
const roleIcon = {
  owner: "ri-vip-crown-2-line",
  admin: "ri-shield-user-line",
  member: "ri-book-open-line",
  user: "ri-user-line",
};
const roleBadgeStyle = {
  owner: "badge-primary",
  admin: "badge-secondary",
  member: "badge-info",
  user: "badge-ghost",
};
const roleButtonStyle = {
  owner: "btn-soft btn-primary",
  admin: "btn-soft btn-secondary",
  member: "btn-soft btn-info",
  user: "btn-ghost border border-base-300",
};

const query = ref("");
const filter = ref("all");
const pending = shallowRef(null);
const inspectingId = ref(null);
const inspectTab = ref("profile");
const users = computed(() => result.value?.users ?? []);
const inspectableUsers = computed(() =>
  users.value.filter((user) => user.manageable || user.current),
);
const inspectingIndex = computed(() =>
  inspectingId.value
    ? inspectableUsers.value.findIndex((user) => user.id === inspectingId.value)
    : -1,
);
const inspecting = computed(() =>
  inspectingIndex.value >= 0
    ? inspectableUsers.value[inspectingIndex.value]
    : null,
);
function openDetail(id, tab = "profile") {
  inspectTab.value = tab;
  inspectingId.value = id;
}
function onRowClick(user, event) {
  if (!user.manageable && !user.current) return;
  if (event.target.closest("a, button, input, label")) return;
  openDetail(user.id, "profile");
}
function stepInspecting(delta) {
  const target = inspectableUsers.value[inspectingIndex.value + delta];
  if (target) inspectingId.value = target.id;
}
function onDetailChanged({ current } = {}) {
  void load(result.value?.page);
  if (current) void auth.retry();
}
function uidBadgeClass(uid) {
  return {
    owner: "badge-primary",
    reserved: "badge-info",
    standard: "badge-ghost",
    unassigned: "badge-warning",
  }[uidTier(uid)];
}
function accountSubtitle(user) {
  if (
    user.username &&
    user.username.toLowerCase() !== (user.login || "").toLowerCase()
  ) {
    return `@${user.username} · GitHub @${user.login}`;
  }
  return `@${user.username || user.login}`;
}
const assignableRoles = computed(
  () => result.value?.policy?.assignableRoles ?? [],
);
const canEditUid = computed(() => Boolean(result.value?.policy?.canEditUid));
const selection = useBatchSelection(users, {
  isSelectable: (user) => Boolean(user.manageable),
});
const hasSelectable = computed(() =>
  users.value.some((user) => user.manageable),
);
const pages = computed(() =>
  Math.ceil((result.value?.total ?? 0) / (result.value?.pageSize || 25)),
);
const batchRoleGroups = computed(() => [
  {
    items: assignableRoles.value.map((role) => ({
      id: role,
      icon: roleIcon[role],
      label: t("auth.roles." + role),
    })),
  },
]);
const roleGroupsFor = (user) => [
  {
    items: assignableRoles.value.map((role) => ({
      id: role,
      icon: roleIcon[role],
      label: t("auth.roles." + role),
      active: user.role === role,
      checked: user.role === role,
    })),
  },
];
const pendingDescription = computed(() => {
  if (!pending.value) return "";
  if (pending.value.batchIds)
    return t("admin.confirmBatchCount", {
      count: pending.value.batchIds.length,
    });
  return pending.value.user?.displayName ?? pending.value.user?.name ?? "";
});

let appliedQuery = "";
let appliedFilter = "all";

const sort = useTableSort({
  defaultKey: "createdAt",
  defaultDir: "desc",
  columns: {
    uid: { defaultDir: "asc" },
    account: { defaultDir: "asc" },
    createdAt: { defaultDir: "desc" },
    sessions: { defaultDir: "desc" },
    role: { defaultDir: "desc" },
    status: { defaultDir: "desc" },
  },
  onChange: () => void load(1),
});

function load(page = 1) {
  selection.clear();
  return run(
    "users?" +
      new URLSearchParams({
        q: appliedQuery,
        filter: appliedFilter,
        sort: sort.key.value,
        dir: sort.dir.value,
        page,
      }),
  );
}
function search() {
  appliedQuery = query.value;
  appliedFilter = filter.value;
  void load();
}
onMounted(() => void load());

async function setPolicy(defaultRole) {
  if (defaultRole === result.value?.policy?.defaultRole) return;
  const ok = await run("users/policy", {
    method: "PATCH",
    data: { defaultRole },
    replace: false,
  });
  if (ok) await load(result.value.page);
}
async function runBatch(action, extra = {}, ids = selection.selectedIds.value) {
  if (!ids.length) return;
  const ok = await run("users/batch", {
    method: "POST",
    data: { action, ids, ...extra },
    replace: false,
  });
  if (ok) await load(result.value.page);
}
async function mutate(user, data, revoke = false) {
  const value = await run(
    "users/" + encodeURIComponent(user.id) + (revoke ? "/revoke-sessions" : ""),
    { method: revoke ? "POST" : "PATCH", data, replace: false },
  );
  if (value) {
    const updated = await load(result.value.page);
    if (updated && !updated.users.length && updated.page > 1)
      await load(updated.page - 1);
  }
}
const setRole = (user, role) => {
  if (role !== user.role) void mutate(user, { role });
};
const confirm = (user, action) => {
  pending.value = { user, action };
};
const confirmBatch = (action) => {
  pending.value = { action, batchIds: [...selection.selectedIds.value] };
};
function execute() {
  const { user, action, batchIds } = pending.value;
  if (batchIds) {
    void runBatch(action, {}, batchIds);
    return;
  }
  if (action === "revoke") void mutate(user, {}, true);
  else
    void mutate(user, { status: action === "disable" ? "disabled" : "active" });
}
</script>
