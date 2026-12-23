<template>
  <Drawer
    :visible="Boolean(user)"
    :title="activeUser ? activeUser.displayName : t('admin.userDetail')"
    :busy="mutating"
    panel-class="max-w-lg"
    :scroll-key="(activeUser?.id ?? '') + ':' + activeTab"
    @close="emit('close')"
  >
    <template v-if="activeUser" #title>
      <div class="min-w-0">
        <div class="flex items-center gap-1.5">
          <span
            v-if="activeUser.uid != null || canEditUid"
            class="badge badge-soft badge-xs shrink-0 font-mono"
            :class="canEditUid ? uidBadgeClass : 'badge-ghost'"
          >
            {{
              activeUser.uid != null
                ? formatUid(activeUser.uid)
                : t("admin.uidUnassigned")
            }}
          </span>
          <h2 class="truncate font-serif text-lg leading-snug font-bold">
            {{ activeUser.displayName }}
          </h2>
        </div>
        <p class="mt-0.5 truncate text-xs text-base-content/60">
          <span v-if="activeUser.username">@{{ activeUser.username }} · </span>
          <span v-else-if="activeUser.login">@{{ activeUser.login }} · </span>
          <span v-else-if="activeUser.email">{{ activeUser.email }} · </span>
          <span>{{ t("auth.roles." + activeUser.role) }}</span>
        </p>
      </div>
    </template>

    <template #header-actions>
      <Tooltip placement="bottom" :text="t('admin.prevUser')">
        <button
          type="button"
          class="btn btn-ghost btn-square btn-sm"
          :disabled="!hasPrev || mutating"
          :aria-label="t('admin.prevUser')"
          @click="emit('step', -1)"
        >
          <i class="ri-arrow-up-s-line text-base" aria-hidden="true"></i>
        </button>
      </Tooltip>
      <Tooltip placement="bottom" :text="t('admin.nextUser')">
        <button
          type="button"
          class="btn btn-ghost btn-square btn-sm"
          :disabled="!hasNext || mutating"
          :aria-label="t('admin.nextUser')"
          @click="emit('step', 1)"
        >
          <i class="ri-arrow-down-s-line text-base" aria-hidden="true"></i>
        </button>
      </Tooltip>
    </template>

    <template v-if="activeUser" #header-details>
      <div
        class="mt-3 tabs tabs-box tabs-sm w-fit"
        role="tablist"
        :aria-label="t('admin.userDetail')"
      >
        <button
          type="button"
          role="tab"
          class="tab gap-1"
          :class="{ 'tab-active font-medium': activeTab === 'profile' }"
          :aria-selected="activeTab === 'profile'"
          @click="activeTab = 'profile'"
        >
          <i class="ri-id-card-line text-xs" aria-hidden="true"></i>
          {{ t(canEditUid ? "admin.userProfileTab" : "admin.userProfile") }}
        </button>
        <button
          type="button"
          role="tab"
          class="tab gap-1"
          :class="{ 'tab-active font-medium': activeTab === 'sessions' }"
          :aria-selected="activeTab === 'sessions'"
          @click="activeTab = 'sessions'"
        >
          <i class="ri-device-line text-xs" aria-hidden="true"></i>
          {{ t("admin.userSessions") }}
          <span v-if="detail" class="text-xs opacity-65 tabular-nums">{{
            detail.sessions.length
          }}</span>
        </button>
      </div>
    </template>

    <template v-if="activeUser">
      <ProfileForm
        v-if="activeTab === 'profile'"
        ref="profilePanelRef"
        :user="activeUser"
        :form-id="profileFormId"
        :can-edit-uid="canEditUid"
        :can-edit-profile="canEditProfile"
        :pool="uidPool"
        :pool-loading="poolReq.busy.value"
        :busy="mutating"
        @assign-uid="assignUid"
        @save-profile="saveProfile"
        @load-pool="loadPool"
        @dirty-change="profileDirty = $event"
        @manage-disable="emit('manage-disable', activeUser)"
      />
      <div v-else class="space-y-4">
        <StateNotice
          :error="detailReq.error.value"
          :loading="detailReq.busy.value && !detail"
        />
        <SessionDeviceList
          v-if="detail"
          :sessions="detail.sessions"
          :oauth="detail.oauth"
          :busy="detailReq.busy.value"
          @revoke="revokeSession"
        >
          <template #empty>
            <StateNotice empty />
          </template>
        </SessionDeviceList>
      </div>
    </template>

    <template
      v-if="activeUser && activeTab === 'profile' && canEditProfile"
      #footer
    >
      <div class="flex items-center justify-end gap-2">
        <button
          type="button"
          class="btn btn-ghost"
          :disabled="mutating || !profileDirty"
          @click="profilePanelRef?.reset()"
        >
          {{ t("admin.reset") }}
        </button>
        <button
          type="submit"
          :form="profileFormId"
          class="btn btn-primary"
          :disabled="mutating || !profileDirty"
        >
          <span
            v-if="mutating"
            class="loading loading-spinner loading-xs"
            aria-hidden="true"
          ></span>
          {{ t("admin.save") }}
        </button>
      </div>
    </template>
  </Drawer>
</template>

<script setup>
import { computed, ref, shallowRef, useId, watch } from "vue";
import SessionDeviceList from "@/features/auth/components/SessionDeviceList.vue";
import Tooltip from "@/ui/display/Tooltip.vue";
import { useAdminRequest } from "@/features/admin/composables/useAdminRequest";
import { useLocale } from "@/i18n";
import { formatUid, uidTier } from "../../../../shared/users.js";
import Drawer from "./Drawer.vue";
import StateNotice from "./StateNotice.vue";
import ProfileForm from "./ProfileForm.vue";

const props = defineProps({
  user: { type: Object, default: null },
  initialTab: { type: String, default: "profile" },
  canEditUid: Boolean,
  canEditProfile: Boolean,
  hasPrev: Boolean,
  hasNext: Boolean,
});
const emit = defineEmits([
  "close",
  "changed",
  "step",
  "manage-disable",
]);

const { t } = useLocale();
const profileFormId = useId();
const detailReq = useAdminRequest();
const mutationReq = useAdminRequest();
const poolReq = useAdminRequest();

const renderedUser = shallowRef(props.user);
const activeTab = ref(props.initialTab);
const profilePanelRef = ref(null);
const profileDirty = ref(false);

const detail = computed(() => detailReq.result.value);
const uidPool = computed(() => poolReq.result.value);
const mutating = computed(() => mutationReq.busy.value);

const activeUser = computed(() => {
  if (detail.value?.user && detail.value.user.id === renderedUser.value?.id) {
    return detail.value.user;
  }
  return renderedUser.value;
});

const uidBadgeClass = computed(
  () =>
    ({
      owner: "badge-primary",
      reserved: "badge-info",
      standard: "badge-ghost",
      unassigned: "badge-warning",
    })[uidTier(activeUser.value?.uid)],
);

const loadDetail = () =>
  props.user &&
  detailReq.run("users/" + encodeURIComponent(props.user.id) + "/sessions");

const loadPool = () => props.canEditUid && poolReq.run("users/uid-pool");

watch(
  () => props.user,
  (user, prev) => {
    if (!user) return;
    renderedUser.value = user;
    if (
      prev &&
      prev.id === user.id &&
      (prev.status !== user.status ||
        prev.disabledUntil !== user.disabledUntil ||
        prev.disabledReason !== user.disabledReason ||
        prev.disabledAt !== user.disabledAt)
    ) {
      void loadDetail();
    }
  },
);

watch(
  () => [props.user?.id, props.initialTab],
  ([id, tab], [prevId, prevTab]) => {
    if (id && (!prevId || tab !== prevTab)) activeTab.value = tab || "profile";
    if (id !== prevId) {
      detailReq.result.value = null;
      profileDirty.value = false;
      if (id) {
        void loadDetail();
        if (props.canEditUid && !uidPool.value) void loadPool();
      }
    }
  },
);

async function assignUid(payload) {
  if (!props.user) return;
  const ok = await mutationReq.run(
    "users/" + encodeURIComponent(props.user.id) + "/uid",
    {
      method: "PATCH",
      data: payload,
      replace: false,
    },
  );
  if (ok) {
    emit("changed", {
      userId: props.user.id,
      current: Boolean(props.user.current),
    });
    await Promise.all([loadDetail(), loadPool()]);
  }
}

async function saveProfile(fields) {
  if (!props.user) return;
  const ok = await mutationReq.run(
    "users/" + encodeURIComponent(props.user.id) + "/profile",
    {
      method: "PATCH",
      data: fields,
      replace: false,
    },
  );
  if (ok) {
    emit("changed", {
      userId: props.user.id,
      current: Boolean(props.user.current),
    });
    await loadDetail();
  }
}

async function revokeSession(family) {
  if (!props.user) return;
  const ok = await detailReq.run(
    "users/" +
      encodeURIComponent(props.user.id) +
      "/sessions/" +
      encodeURIComponent(family),
    { method: "DELETE", data: {}, replace: false },
  );
  if (ok) {
    emit("changed", {
      userId: props.user.id,
      current: Boolean(props.user.current),
    });
    await loadDetail();
  }
}
</script>
