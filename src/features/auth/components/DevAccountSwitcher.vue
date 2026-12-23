<template>
  <div class="space-y-2.5">
    <div
      role="tablist"
      class="tabs tabs-box tabs-xs grid w-full grid-cols-2"
      :aria-label="t('auth.devSwitcher.title')"
    >
      <button
        type="button"
        role="tab"
        class="tab gap-1"
        :class="{ 'tab-active': tab === 'switch' }"
        :aria-selected="tab === 'switch'"
        @click="tab = 'switch'"
      >
        <i class="ri-user-shared-line text-xs" aria-hidden="true"></i>
        <span>{{ t("auth.devSwitcher.switchTab") }}</span>
        <span class="badge badge-ghost badge-xs tabular-nums">{{
          totalCount
        }}</span>
      </button>
      <button
        type="button"
        role="tab"
        class="tab gap-1"
        :class="{ 'tab-active': tab === 'create' }"
        :aria-selected="tab === 'create'"
        @click="tab = 'create'"
      >
        <i class="ri-user-add-line text-xs" aria-hidden="true"></i>
        <span>{{ t("auth.devSwitcher.createTab") }}</span>
      </button>
    </div>

    <div v-if="tab === 'switch'" class="space-y-1.5">
      <p v-if="loadFailed" class="px-1 text-xs text-warning">
        {{ t("auth.devSwitcher.loadFailed") }}
      </p>
      <div class="max-h-72 space-y-2.5 overflow-y-auto pe-1 scrollbar-thin">
        <section class="space-y-1">
          <h3 class="px-1 text-xs font-medium text-base-content/60">
            {{ t("auth.devSwitcher.presetsGroup") }}
          </h3>
          <AccountList
            :accounts="presetItems"
            selectable
            :disabled="mutating"
            :show-arrow="false"
            @select="switchTo($event.fixture)"
          >
            <template #status="{ item }">
              <span
                class="badge badge-xs shrink-0"
                :class="badgeClassFor(item)"
              >
                {{ badgeLabelFor(item) }}
              </span>
            </template>
          </AccountList>
        </section>

        <section class="space-y-1">
          <div
            class="flex items-center justify-between px-1 text-xs font-medium text-base-content/60"
          >
            <h3>{{ t("auth.devSwitcher.customGroup") }}</h3>
            <span v-if="custom.length" class="tabular-nums opacity-75">
              {{ custom.length }}
            </span>
          </div>
          <AccountList
            v-if="customItems.length"
            :accounts="customItems"
            selectable
            :disabled="mutating"
            :show-arrow="false"
            @select="switchTo($event.fixture)"
          >
            <template #status="{ item }">
              <span
                class="badge badge-xs shrink-0"
                :class="badgeClassFor(item)"
              >
                {{ badgeLabelFor(item) }}
              </span>
            </template>
            <template #actions="{ item }">
              <Tooltip
                v-if="!item.current"
                as="button"
                type="button"
                placement="left"
                :text="t('auth.devSwitcher.deleteAccount')"
                :aria-label="
                  t('auth.devSwitcher.deleteAccount') + ' · ' + item.name
                "
                :disabled="mutating"
                trigger-class="inline-flex"
                class="btn btn-ghost btn-square btn-xs shrink-0 text-base-content/50 hover:text-error"
                @click="removeAccount(item)"
              >
                <i
                  class="ri-delete-bin-line text-xs leading-none"
                  aria-hidden="true"
                ></i>
              </Tooltip>
            </template>
          </AccountList>
          <div
            v-else
            class="flex items-center justify-between gap-2 rounded-box border border-dashed border-base-300 px-3 py-2 text-xs text-base-content/55"
          >
            <span>{{ t("auth.devSwitcher.noCustom") }}</span>
            <button
              type="button"
              class="link link-primary link-hover shrink-0"
              @click="tab = 'create'"
            >
              {{ t("auth.devSwitcher.goCreate") }}
            </button>
          </div>
        </section>
      </div>
    </div>

    <form
      v-else
      class="space-y-3 px-0.5 pt-0.5"
      @submit.prevent="createAccount(true)"
    >
      <fieldset class="fieldset">
        <legend class="fieldset-legend">
          {{ t("auth.devSwitcher.nameLabel") }}
        </legend>
        <input
          v-model.trim="newName"
          type="text"
          class="input input-sm w-full"
          maxlength="40"
          :disabled="mutating"
          :placeholder="t('auth.devSwitcher.namePlaceholder')"
        />
      </fieldset>

      <fieldset class="fieldset">
        <legend class="fieldset-legend">
          {{ t("auth.devSwitcher.roleLabel") }}
        </legend>
        <div
          class="space-y-1.5"
          role="radiogroup"
          :aria-label="t('auth.devSwitcher.roleLabel')"
        >
          <button
            type="button"
            role="radio"
            :aria-checked="newRole === 'default'"
            :disabled="mutating"
            class="btn btn-xs w-full justify-start"
            :class="
              newRole === 'default'
                ? 'btn-primary'
                : 'btn-outline border-base-300 font-normal'
            "
            @click="newRole = 'default'"
          >
            <i class="ri-sparkling-line text-xs" aria-hidden="true"></i>
            <span class="truncate">
              {{
                t("auth.devSwitcher.followDefault", {
                  role: t("auth.roles." + defaultRole),
                })
              }}
            </span>
          </button>
          <div class="join w-full">
            <button
              v-for="role in explicitRoles"
              :key="role"
              type="button"
              role="radio"
              :aria-checked="newRole === role"
              :disabled="mutating"
              class="btn btn-xs join-item flex-1"
              :class="
                newRole === role
                  ? 'btn-primary'
                  : 'btn-outline border-base-300 font-normal'
              "
              @click="newRole = role"
            >
              <i :class="roleIcon[role]" class="text-xs" aria-hidden="true"></i>
              <span class="truncate">{{ t("auth.roles." + role) }}</span>
            </button>
          </div>
        </div>
      </fieldset>

      <div class="flex items-center gap-2 pt-1">
        <button
          type="submit"
          class="btn btn-primary btn-sm flex-1"
          :disabled="mutating"
        >
          <span
            v-if="mutating"
            class="loading loading-spinner loading-xs"
            aria-hidden="true"
          ></span>
          <i v-else class="ri-login-box-line text-sm" aria-hidden="true"></i>
          {{ t("auth.devSwitcher.createAndLogin") }}
        </button>
        <button
          type="button"
          class="btn btn-outline btn-sm border-base-300"
          :disabled="mutating"
          @click="createAccount(false)"
        >
          {{ t("auth.devSwitcher.createOnly") }}
        </button>
      </div>
    </form>
  </div>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import AccountList from "@/features/auth/components/AccountList.vue";
import Tooltip from "@/ui/display/Tooltip.vue";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { useToast } from "@/core/composables/useToast";
import { useLocale } from "@/i18n";

const props = defineProps({
  active: { type: Boolean, default: true },
});
const emit = defineEmits(["select"]);
const { state, login } = useMoriAuth();
const toast = useToast({ soft: true });
const { t } = useLocale();

const fallbackPresets = [
  {
    fixture: "admin",
    id: "local-admin",
    login: "local-admin",
    name: "Local admin",
    role: "owner",
    status: "active",
    preset: true,
  },
  {
    fixture: "staff",
    id: "local-staff",
    login: "local-staff",
    name: "Local staff",
    role: "admin",
    status: "active",
    preset: true,
  },
  {
    fixture: "reader",
    id: "local-reader",
    login: "local-reader",
    name: "Local reader",
    role: "member",
    status: "active",
    preset: true,
  },
  {
    fixture: "site",
    id: "local-site",
    login: null,
    username: "local_site",
    email: "site@localhost.test",
    name: "Local site user",
    role: "member",
    status: "active",
    preset: true,
  },
  {
    fixture: "restricted",
    id: "local-restricted",
    login: "local-restricted",
    name: "Local restricted",
    role: "user",
    status: "active",
    preset: true,
  },
];
const roleIcon = {
  owner: "ri-vip-crown-line",
  admin: "ri-shield-user-line",
  member: "ri-book-open-line",
  user: "ri-user-line",
};
const roleBadge = {
  owner: "badge-soft badge-primary",
  admin: "badge-soft badge-secondary",
  member: "badge-soft badge-info",
  user: "badge-ghost",
};
const explicitRoles = ["user", "member", "admin"];

const tab = ref("switch");
const presets = ref(fallbackPresets);
const custom = ref([]);
const defaultRole = ref("member");
const loadFailed = ref(false);
const mutating = ref(false);
const newName = ref("");
const newRole = ref("default");
let loadRequest = 0;

const totalCount = computed(() => presets.value.length + custom.value.length);
const isCurrent = (account) =>
  state.authenticated &&
  (state.profile?.id === (account.id || `local-${account.fixture}`) ||
    (account.login && state.profile?.login === account.login));

const isPermanentlyDisabled = (account) =>
  account.status === "disabled" && account.disabledUntil == null;
const isTempDisabled = (account) =>
  account.status === "disabled" && account.disabledUntil != null;

function toAccountItem(account) {
  return {
    ...account,
    icon: roleIcon[account.role],
    current: isCurrent(account),
    disabled: isPermanentlyDisabled(account),
  };
}

const presetItems = computed(() => presets.value.map(toAccountItem));
const customItems = computed(() => custom.value.map(toAccountItem));

function badgeClassFor(account) {
  if (isCurrent(account)) return "badge-soft badge-primary";
  if (isTempDisabled(account)) return "badge-soft badge-warning";
  if (account.status !== "active") return "badge-soft badge-error";
  return roleBadge[account.role] || "badge-ghost";
}

function badgeLabelFor(account) {
  if (isCurrent(account)) return t("auth.devSwitcher.current");
  if (isTempDisabled(account)) return t("auth.devSwitcher.tempDisabled");
  if (account.status !== "active") return t("auth.devSwitcher.disabled");
  return t("auth.roles." + account.role);
}

async function refreshAccounts() {
  if (import.meta.env.SSR) return;
  const id = ++loadRequest;
  try {
    const response = await fetch("/auth/local/accounts", {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error("LOAD_FAILED");
    const data = await response.json();
    if (id !== loadRequest) return;
    presets.value = data.presets;
    custom.value = data.custom;
    defaultRole.value = data.defaultRole;
    loadFailed.value = false;
  } catch {
    if (id === loadRequest) loadFailed.value = true;
  }
}

watch(
  () => [props.active, state.revision],
  ([active]) => {
    if (active) void refreshAccounts();
  },
  { immediate: true },
);

function switchTo(fixture) {
  emit("select", fixture);
  login({ fixture });
}

async function createAccount(andLogin) {
  if (mutating.value) return;
  mutating.value = true;
  try {
    const response = await fetch("/auth/local/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newName.value, role: newRole.value }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error("CREATE_FAILED");
    const data = await response.json();
    newName.value = "";
    newRole.value = "default";
    defaultRole.value = data.defaultRole;
    custom.value = [data.account, ...custom.value];
    if (andLogin) {
      switchTo(data.account.fixture);
      return;
    }
    tab.value = "switch";
    toast.success(
      t("auth.devSwitcher.createdToast", { name: data.account.name }),
    );
  } catch {
    toast.error(t("auth.devSwitcher.actionFailed"));
  } finally {
    mutating.value = false;
  }
}

async function removeAccount(account) {
  if (mutating.value) return;
  mutating.value = true;
  try {
    const response = await fetch(
      "/auth/local/accounts/" + encodeURIComponent(account.fixture),
      {
        method: "DELETE",
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!response.ok) throw new Error("DELETE_FAILED");
    custom.value = custom.value.filter(
      (item) => item.fixture !== account.fixture,
    );
    toast.success(t("auth.devSwitcher.deletedToast", { name: account.name }));
  } catch {
    toast.error(t("auth.devSwitcher.actionFailed"));
  } finally {
    mutating.value = false;
  }
}
</script>
