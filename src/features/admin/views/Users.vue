<template>
  <section aria-labelledby="admin-users-title" class="space-y-3.5 sm:space-y-5">
    <header
      class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:items-end sm:gap-4"
    >
      <div class="min-w-0">
        <p
          lang="en"
          class="mb-1.5 hidden text-xs font-semibold tracking-widest text-base-content/60 uppercase sm:block"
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

    <div v-if="result" class="space-y-2.5 sm:space-y-3">
      <div
        class="stats w-full border border-base-300 bg-base-100 max-sm:grid max-sm:grid-flow-row max-sm:grid-cols-2 max-sm:overflow-visible sm:stats-horizontal"
      >
        <div
          v-for="[key, label, icon] in metrics"
          :key="key"
          class="stat min-w-0 max-sm:border-0 max-sm:odd:border-e max-sm:odd:border-dashed max-sm:odd:border-base-content/10 max-sm:[&:nth-child(-n+2)]:border-b max-sm:[&:nth-child(-n+2)]:border-dashed max-sm:[&:nth-child(-n+2)]:border-base-content/10"
        >
          <div class="stat-figure text-base-content/50">
            <i :class="icon" class="text-lg sm:text-xl" aria-hidden="true"></i>
          </div>
          <div class="stat-title truncate">{{ t(label) }}</div>
          <div class="stat-value tabular-nums">
            {{ number(result.stats[key]) }}
          </div>
        </div>
      </div>

      <div
        v-if="result.policy?.canEditPolicy"
        class="flex flex-wrap items-center justify-between gap-2 min-h-9 text-xs text-base-content/75"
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
        class="flex flex-col gap-2 md:flex-row md:flex-nowrap md:items-end md:justify-between md:gap-x-4 md:border-b md:border-base-300"
      >
        <div class="min-w-0 flex-1 max-md:border-b max-md:border-base-300">
          <div
            class="-mb-px flex items-center overflow-x-auto scrollbar-none [&::-webkit-scrollbar]:hidden"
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
                :class="{ 'tab-active font-medium': filter === option }"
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
        </div>
        <div
          class="flex w-full shrink-0 flex-wrap items-center justify-end gap-2 pb-1 md:w-auto md:pb-2"
        >
          <form
            class="flex w-full items-center gap-2 md:w-auto"
            @submit.prevent="search"
          >
            <label class="input input-sm min-w-0 flex-1 md:w-56">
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

      <template v-if="users.length">
        <MobileTableBar
          :selection="selection"
          :sort="sort"
          :columns="sortColumns"
          :disabled="busy"
          :select-disabled="!hasSelectable"
        />

        <ul class="divide-y divide-base-300/75 md:hidden">
          <li
            v-for="user in users"
            :key="user.id"
            class="px-1 py-2.5 transition-colors"
            :class="[
              user.manageable || user.current ? 'cursor-pointer' : '',
              inspectingId === user.id
                ? 'bg-primary/6'
                : 'hover:bg-base-200/45',
            ]"
            @click="onRowClick(user, $event)"
          >
            <div class="flex items-start gap-2.5">
              <input
                type="checkbox"
                class="checkbox checkbox-xs mt-2 shrink-0"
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
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1.5">
                  <span
                    class="truncate text-sm font-semibold"
                    :title="user.displayName"
                    >{{ user.displayName }}</span
                  >
                  <span
                    v-if="user.current"
                    class="badge badge-soft badge-primary badge-xs shrink-0 whitespace-nowrap"
                    >{{ t("admin.currentAccount") }}</span
                  >
                </div>
                <div
                  class="mt-0.5 flex items-center gap-1.5 text-xs text-base-content/65"
                >
                  <span
                    v-if="user.uid != null || canEditUid"
                    class="badge badge-soft badge-xs shrink-0 font-mono"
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
                  <span class="min-w-0 truncate" :title="accountSubtitle(user)">
                    {{ accountSubtitle(user) }}
                  </span>
                </div>
              </div>
              <div class="flex shrink-0 items-center gap-1">
                <span
                  class="badge badge-soft badge-xs"
                  :class="userStatusClass(user)"
                  :title="userStatusTitle(user)"
                >
                  {{ userStatusLabel(user) }}
                </span>
                <ActionMenu
                  v-if="user.manageable || user.current"
                  :label="t('admin.actions') + ' · ' + user.displayName"
                  :disabled="busy"
                  :groups="userActionGroups(user)"
                  align="end"
                  trigger-class="btn btn-ghost btn-square btn-sm"
                  @select="(action) => chooseUserAction(action, user)"
                >
                  <template #trigger>
                    <i class="ri-more-2-fill text-base" aria-hidden="true"></i>
                  </template>
                </ActionMenu>
              </div>
            </div>

            <div
              class="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 ps-6 text-xs"
            >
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
                class="badge badge-soft badge-xs gap-1"
                :class="roleBadgeStyle[user.role]"
              >
                <i :class="roleIcon[user.role]" aria-hidden="true"></i
                >{{ t("auth.roles." + user.role) }}
              </span>

              <div
                class="ms-auto flex items-center gap-2 text-base-content/65 tabular-nums"
              >
                <button
                  v-if="user.manageable || user.current"
                  type="button"
                  class="link link-hover"
                  @click="openDetail(user.id, 'sessions')"
                >
                  {{ t("admin.sessions") }} {{ user.activeSessions }}
                </button>
                <span v-else
                  >{{ t("admin.sessions") }} {{ user.activeSessions }}</span
                >
                <span aria-hidden="true">·</span>
                <span>{{ formatShortDate(user.createdAt) }}</span>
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
            <tbody>
              <tr
                v-for="user in users"
                :key="user.id"
                class="transition-colors"
                :class="[
                  user.manageable || user.current ? 'cursor-pointer' : '',
                  inspectingId === user.id
                    ? 'bg-primary/6'
                    : 'hover:bg-base-200/45',
                ]"
                @click="onRowClick(user, $event)"
              >
                <td class="w-px">
                  <input
                    type="checkbox"
                    class="checkbox checkbox-xs"
                    :checked="selection.isSelected(user.id)"
                    :disabled="busy || !user.manageable"
                    :aria-label="
                      t('admin.selectUser') + ' · ' + user.displayName
                    "
                    @change="selection.toggle(user.id, $event.target.checked)"
                  />
                </td>
                <td class="w-px whitespace-nowrap">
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
                      class="badge badge-soft badge-sm font-mono"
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
                <th scope="row">
                  <div class="flex items-center gap-2">
                    <Avatar
                      :src="user.avatarUrl"
                      :name="user.displayName"
                      class="shrink-0"
                    />
                    <div class="min-w-0">
                      <div class="flex items-center gap-1.5">
                        <span
                          class="max-w-60 truncate font-semibold"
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
                        class="max-w-72 truncate text-xs font-mono font-normal text-base-content/70"
                        :title="accountSubtitle(user)"
                      >
                        {{ accountSubtitle(user) }}
                      </p>
                    </div>
                  </div>
                </th>
                <td class="whitespace-nowrap">
                  {{ new Date(user.createdAt).toLocaleDateString(locale) }}
                </td>
                <td class="tabular-nums">
                  <button
                    v-if="user.manageable || user.current"
                    type="button"
                    class="link link-hover"
                    @click="openDetail(user.id, 'sessions')"
                  >
                    {{ user.activeSessions }}
                  </button>
                  <span v-else>{{ user.activeSessions }}</span>
                </td>
                <td>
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
                <td>
                  <div class="flex flex-col items-start gap-0.5">
                    <span
                      class="badge badge-soft badge-sm whitespace-nowrap"
                      :class="userStatusClass(user)"
                    >
                      {{ userStatusLabel(user) }}
                    </span>
                    <span
                      v-if="userRemainingLabel(user)"
                      class="text-xs text-base-content/60 tabular-nums whitespace-nowrap"
                      :title="userStatusTitle(user)"
                    >
                      {{
                        t("auth.disabledNotice.remainingBadge", {
                          duration: userRemainingLabel(user),
                        })
                      }}
                    </span>
                  </div>
                </td>
                <td class="w-px whitespace-nowrap text-end">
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
                            : 'admin.disableSettings',
                        )
                      "
                      :aria-label="
                        t(
                          user.status === 'active'
                            ? 'admin.disable'
                            : 'admin.disableSettings',
                        )
                      "
                      :disabled="!user.manageable || busy"
                      trigger-class="btn btn-square btn-ghost btn-sm"
                      placement="top"
                      @click="
                        openDisableModal(user, user.status === 'disabled')
                      "
                    >
                      <i
                        class="ri-user-forbid-line text-base"
                        :class="
                          user.status === 'disabled'
                            ? isTempDisabled(user)
                              ? 'text-warning'
                              : 'text-error'
                            : ''
                        "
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
          @click="openBatchDisableModal"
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
    @manage-disable="(u) => openDisableModal(u, true)"
  />
  <DisableUserModal
    :visible="Boolean(disableDialog)"
    :targets="disableDialogTargets"
    :editing="Boolean(disableDialog?.editing)"
    :initial-until="disableDialog?.user?.disabledUntil ?? null"
    :initial-reason="disableDialog?.user?.disabledReason ?? ''"
    :busy="busy"
    @close="disableDialog = null"
    @submit="submitDisable"
  />
  <Modal
    :visible="Boolean(pending)"
    :title="t('admin.' + (pending?.action ?? 'revoke'))"
    button-mode="confirm"
    :button-text="t('admin.confirm')"
    :cancel-text="t('admin.cancel')"
    :on-submit="execute"
    @close="pending = null"
  >
    <template #description>
      <div v-if="displayedPendingTargets.length" class="space-y-1.5">
        <p
          v-if="displayedPendingTargets.length > 1"
          class="text-xs font-medium text-base-content/65"
        >
          {{
            t("admin.selectedCount", { count: displayedPendingTargets.length })
          }}
        </p>
        <AccountList
          :accounts="displayedPendingTargets"
          icon="ri-logout-box-r-line"
          scrollable
        />
      </div>
    </template>
  </Modal>
</template>

<script setup>
import { computed, onMounted, ref, shallowRef, watch } from "vue";
import { useNow } from "@vueuse/core";
import { useLocale } from "@/i18n";
import AccountList from "@/features/auth/components/AccountList.vue";
import Avatar from "@/features/auth/components/Avatar.vue";
import Tooltip from "@/ui/display/Tooltip.vue";
import ActionMenu from "@/ui/display/ActionMenu.vue";
import Modal from "@/ui/overlay/Modal.vue";
import { useAdminRequest } from "@/features/admin/composables/useAdminRequest";
import { useBatchSelection } from "@/features/admin/composables/useBatchSelection";
import { useTableSort } from "@/features/admin/composables/useTableSort";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { formatRemainingDuration } from "@/core/utils/format-duration";
import { adminUserFilters } from "../../../../shared/admin.js";
import { DEFAULT_USER_ROLES } from "../../../../shared/roles.js";
import { formatUid, uidTier } from "../../../../shared/users.js";
import BatchBar from "@/features/admin/components/BatchBar.vue";
import DisableUserModal from "@/features/admin/components/DisableUserModal.vue";
import MobileTableBar from "@/features/admin/components/MobileTableBar.vue";
import SortHeader from "@/features/admin/components/SortHeader.vue";
import StateNotice from "@/features/admin/components/StateNotice.vue";
import DetailDrawer from "@/features/admin/components/DetailDrawer.vue";

const { t, number, date, locale } = useLocale();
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
const disableDialog = shallowRef(null);
const inspectingId = ref(null);
const inspectTab = ref("profile");
const now = useNow({ interval: 30_000 });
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
  if (user.username) return `@${user.username}`;
  if (user.login) return `@${user.login}`;
  return user.email || (user.uid != null ? formatUid(user.uid) : "");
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
const formatShortDate = (value) => date(value, { dateStyle: "short" });
const sortColumns = computed(() => [
  { id: "createdAt", label: t("admin.registered") },
  { id: "uid", label: t("admin.uid") },
  { id: "account", label: t("admin.account") },
  { id: "sessions", label: t("admin.sessions") },
  { id: "role", label: t("admin.role") },
  { id: "status", label: t("admin.status") },
]);
function isTempDisabled(user) {
  return (
    user.status === "disabled" &&
    typeof user.disabledUntil === "number" &&
    user.disabledUntil > now.value.getTime()
  );
}
function userStatusClass(user) {
  if (user.status === "active") return "badge-success";
  return isTempDisabled(user) ? "badge-warning" : "badge-error";
}
function userStatusLabel(user) {
  if (user.status === "active") return t("admin.enabled");
  return t(isTempDisabled(user) ? "admin.tempDisabled" : "admin.permDisabled");
}
function userRemainingLabel(user) {
  if (!isTempDisabled(user)) return "";
  return formatRemainingDuration(user.disabledUntil - now.value.getTime(), t);
}
function userStatusTitle(user) {
  if (!isTempDisabled(user)) return undefined;
  return `${t("admin.disabledUntilLabel")} ${date(user.disabledUntil, { dateStyle: "medium", timeStyle: "short" })}`;
}
function userActionGroups(user) {
  const inspect = [
    {
      id: "profile",
      icon: "ri-user-settings-line",
      label: t("admin.userDetail"),
    },
    { id: "sessions", icon: "ri-device-line", label: t("admin.userSessions") },
  ];
  if (!user.manageable) return [{ items: inspect }];
  const statusAction =
    user.status === "active"
      ? {
          id: "disable",
          icon: "ri-user-forbid-line",
          label: t("admin.disable"),
        }
      : {
          id: "disableSettings",
          icon: "ri-user-forbid-line",
          label: t("admin.disableSettings"),
        };
  return [
    { items: inspect },
    {
      items: [
        statusAction,
        {
          id: "revoke",
          icon: "ri-logout-box-r-line",
          label: t("admin.revoke"),
          destructive: true,
        },
      ],
    },
  ];
}
function chooseUserAction(action, user) {
  if (action === "profile" || action === "sessions")
    openDetail(user.id, action);
  else if (action === "disable") openDisableModal(user, false);
  else if (action === "disableSettings") openDisableModal(user, true);
  else confirm(user, action);
}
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
const disableDialogTargets = computed(() => {
  if (!disableDialog.value) return [];
  if (disableDialog.value.batchUsers) return disableDialog.value.batchUsers;
  return disableDialog.value.user ? [disableDialog.value.user] : [];
});
const displayedPendingTargets = ref([]);
watch(
  pending,
  (value) => {
    if (!value) return;
    displayedPendingTargets.value =
      value.batchUsers ?? (value.user ? [value.user] : []);
  },
  { immediate: true, flush: "sync" },
);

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
  if (!ids.length) return false;
  const ok = await run("users/batch", {
    method: "POST",
    data: { action, ids, ...extra },
    replace: false,
  });
  if (ok) await load(result.value.page);
  return Boolean(ok);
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
  return Boolean(value);
}
const setRole = (user, role) => {
  if (role !== user.role) void mutate(user, { role });
};
const selectedUsers = () => {
  const selected = new Set(selection.selectedIds.value);
  return users.value.filter((user) => selected.has(user.id));
};
const confirm = (user, action) => {
  pending.value = { user, action };
};
const confirmBatch = (action) => {
  const batchUsers = selectedUsers();
  pending.value = {
    action,
    batchIds: batchUsers.map((user) => user.id),
    batchUsers,
  };
};
const openDisableModal = (user, editing = false) => {
  disableDialog.value = { user, editing };
};
const openBatchDisableModal = () => {
  const batchUsers = selectedUsers();
  disableDialog.value = {
    batchIds: batchUsers.map((user) => user.id),
    batchUsers,
  };
};
async function submitDisable({ status, disabledUntil, disabledReason }) {
  const dialog = disableDialog.value;
  if (!dialog) return;
  const ok = dialog.batchIds
    ? await runBatch(
        "disable",
        { disabledUntil, disabledReason },
        dialog.batchIds,
      )
    : status === "active"
      ? await mutate(dialog.user, { status: "active" })
      : await mutate(dialog.user, {
          status: "disabled",
          disabledUntil,
          disabledReason,
        });
  if (ok) disableDialog.value = null;
}
function execute() {
  const { user, action, batchIds } = pending.value;
  if (batchIds) {
    void runBatch(action, {}, batchIds);
    return;
  }
  void mutate(user, {}, true);
}
</script>
