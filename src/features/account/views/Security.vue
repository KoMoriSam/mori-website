<template>
  <div class="space-y-4 sm:space-y-6">
    <EmailVerificationForm
      ref="emailFormRef"
      :security="security"
      :busy="busySecurity || restricted"
      :on-send-verify="onSendEmailVerify"
      :on-confirm-verify="onConfirmEmailVerify"
      :on-change-email="onChangeEmail"
      :on-cancel-change="onCancelEmailChange"
    />

    <div class="divider my-1 sm:my-2"></div>

    <PasswordForm
      ref="passwordFormRef"
      :user="user"
      :security="security"
      :busy="busySecurity || restricted"
      :on-save-password="onSavePassword"
      @verify-email="openEmailVerification(true)"
    />

    <div class="divider my-1 sm:my-2"></div>

    <PasskeyList
      :passkeys="passkeys"
      :auth-method-count="security.authMethodCount"
      :busy="busySecurity"
      :disabled="restricted"
      :on-register="onRegisterPasskey"
      :on-rename="onRenamePasskey"
      :on-delete="onDeletePasskey"
    />

    <div class="divider my-1 sm:my-2"></div>

    <ConnectedAccounts
      :email-verified="hasVerifiedEmail"
      :identities="identities"
      :auth-method-count="security.authMethodCount"
      :busy="busySecurity || restricted"
      :on-unlink="onUnlinkIdentity"
    />

    <div class="divider my-1 sm:my-2"></div>

    <section
      class="space-y-2 sm:space-y-3"
      :aria-label="t('account.security.sessionsTitle')"
    >
      <div
        class="flex min-h-8 flex-wrap items-center justify-between gap-2 sm:min-h-9"
      >
        <h2
          class="text-base min-h-8 leading-8 font-semibold sm:text-lg sm:min-h-9 sm:leading-9"
        >
          {{ t("account.security.sessionsTitle") }}
        </h2>
        <div class="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <button
            v-if="otherSessionsCount > 0"
            type="button"
            class="btn btn-error btn-sm"
            :disabled="busy"
            @click="confirmRevokeOpen = true"
          >
            {{ t("account.security.revokeOthers") }}
          </button>
          <button type="button" class="btn btn-ghost btn-sm" @click="logout">
            <i class="ri-logout-box-r-line text-base" aria-hidden="true"></i>
            {{ t("auth.logout") }}
          </button>
        </div>
      </div>

      <SessionDeviceList
        :sessions="sessions"
        :busy="busy"
        @revoke="emit('revoke', $event)"
      >
        <template #empty>
          <p class="py-4 text-sm opacity-65">
            {{ t("account.security.noSessions") }}
          </p>
        </template>
      </SessionDeviceList>

      <details
        v-if="parsedHistory.length"
        class="collapse collapse-arrow rounded-box border border-base-300 bg-base-100"
      >
        <summary
          class="collapse-title flex items-center gap-2 text-sm font-medium"
        >
          <span>{{ t("account.security.sessionHistoryTitle") }}</span>
          <span class="badge badge-ghost badge-xs tabular-nums">
            {{ parsedHistory.length }}
          </span>
        </summary>
        <div class="collapse-content overflow-x-auto px-0 pb-2">
          <table class="table table-sm">
            <thead>
              <tr>
                <th>{{ t("account.security.historyDevice") }}</th>
                <th>{{ t("account.security.historySignedIn") }}</th>
                <th>{{ t("account.security.historyStatus") }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(item, index) in parsedHistory" :key="index">
                <td class="max-w-60 truncate">
                  <span
                    class="inline-flex items-center gap-2"
                    :title="item.parsed.raw || undefined"
                  >
                    <i
                      :class="item.parsed.icon"
                      class="text-base opacity-65"
                      aria-hidden="true"
                    ></i>
                    <span>{{
                      item.parsed.label || t("auth.sessions.unknownDevice")
                    }}</span>
                  </span>
                </td>
                <td
                  class="whitespace-nowrap text-xs tabular-nums opacity-75 sm:text-sm"
                >
                  <span class="md:hidden">{{
                    formatDateTime(item.createdAt, "short")
                  }}</span>
                  <span class="hidden md:inline">{{
                    formatDateTime(item.createdAt, "medium")
                  }}</span>
                </td>
                <td>
                  <span
                    class="badge badge-soft badge-xs"
                    :class="historyStatusBadge(item)"
                  >
                    {{ historyStatusLabel(item) }}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </details>
    </section>

    <template v-if="!isOwner">
      <div class="divider my-1 sm:my-2"></div>

      <section
        class="space-y-2 sm:space-y-3"
        :aria-label="t('account.security.dangerZoneTitle')"
      >
        <h2 class="text-base font-semibold text-error sm:text-lg">
          {{ t("account.security.dangerZoneTitle") }}
        </h2>

        <ul class="list rounded-box border border-error/40 bg-error/5">
          <li
            class="list-row items-center max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:justify-between"
          >
            <div class="list-col-grow min-w-44 flex-1">
              <div class="text-sm font-semibold text-error">
                {{ t("account.security.deleteAccount") }}
              </div>
              <div class="mt-0.5 text-xs text-error opacity-70">
                {{ t("account.security.deleteAccountDesc") }}
              </div>
            </div>
            <button
              type="button"
              class="btn btn-error btn-sm shrink-0 max-sm:ms-auto"
              :disabled="deleting || restricted"
              @click="openDeleteModal"
            >
              <i class="ri-user-unfollow-line text-base" aria-hidden="true"></i>
              {{ t("account.security.deleteAccount") }}
            </button>
          </li>
        </ul>
      </section>
    </template>

    <Modal
      :visible="confirmRevokeOpen"
      :title="t('account.security.revokeOthers')"
      :description="
        t('account.security.revokeOthersConfirm', { count: otherSessionsCount })
      "
      button-mode="confirm"
      :button-text="t('account.security.revokeOthers')"
      :cancel-text="t('common.modal.cancel')"
      :on-submit="confirmRevokeOthers"
      @close="confirmRevokeOpen = false"
    />

    <Modal
      v-if="!isOwner"
      :visible="deleteModalOpen"
      :title="t('account.security.deleteModalTitle')"
      button-mode="close"
      panel-class="max-w-md"
      @close="closeDeleteModal"
    >
      <template #description>
        <form
          :id="deleteFormId"
          class="space-y-4"
          @submit.prevent="submitDelete"
        >
          <div role="alert" class="alert alert-error alert-soft text-sm">
            <i
              class="ri-error-warning-line shrink-0 text-lg"
              aria-hidden="true"
            ></i>
            <span>{{ t("account.security.deleteModalWarning") }}</span>
          </div>

          <fieldset class="fieldset">
            <legend class="fieldset-legend">
              {{
                t("account.security.deleteConfirmPrompt", {
                  handle: expectedHandle,
                })
              }}
            </legend>
            <label class="input validator w-full">
              <span v-if="hasAtHandle" class="label font-mono">@</span>
              <input
                ref="confirmInputEl"
                v-model.trim="confirmInput"
                type="text"
                class="font-mono"
                required
                :placeholder="expectedHandle"
                autocomplete="off"
                spellcheck="false"
                :disabled="deleting"
                @input="syncConfirmValidity"
              />
            </label>
            <p class="validator-hint hidden">
              {{ confirmHint }}
            </p>
          </fieldset>
        </form>
      </template>

      <template #actions>
        <button
          type="button"
          class="btn"
          :disabled="deleting"
          @click="closeDeleteModal"
        >
          {{ t("common.modal.cancel") }}
        </button>
        <button
          type="submit"
          :form="deleteFormId"
          class="btn btn-error"
          :disabled="deleting || !confirmMatches"
        >
          <span
            v-if="deleting"
            class="loading loading-spinner loading-sm"
            aria-hidden="true"
          ></span>
          {{ t("account.security.deleteConfirmButton") }}
        </button>
      </template>
    </Modal>
  </div>
</template>

<script setup>
import { computed, ref, useId, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import ConnectedAccounts from "@/features/account/components/ConnectedAccounts.vue";
import EmailVerificationForm from "@/features/account/components/EmailVerificationForm.vue";
import PasskeyList from "@/features/account/components/PasskeyList.vue";
import PasswordForm from "@/features/account/components/PasswordForm.vue";
import SessionDeviceList from "@/features/auth/components/SessionDeviceList.vue";
import Modal from "@/ui/overlay/Modal.vue";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { useLocale } from "@/i18n";
import { parseSessionDevice } from "@/features/auth/utils/session-device";

const props = defineProps({
  user: { type: Object, required: true },
  security: { type: Object, required: true },
  passkeys: { type: Array, default: () => [] },
  identities: { type: Array, default: () => [] },
  sessions: { type: Array, default: () => [] },
  sessionHistory: { type: Array, default: () => [] },
  busy: Boolean,
  busySecurity: Boolean,
  deleting: Boolean,
  restricted: Boolean,
  onSavePassword: { type: Function, required: true },
  onChangeEmail: { type: Function, required: true },
  onCancelEmailChange: { type: Function, required: true },
  onSendEmailVerify: { type: Function, required: true },
  onConfirmEmailVerify: { type: Function, required: true },
  onRegisterPasskey: { type: Function, required: true },
  onRenamePasskey: { type: Function, required: true },
  onDeletePasskey: { type: Function, required: true },
  onUnlinkIdentity: { type: Function, required: true },
});
const emit = defineEmits(["revoke", "revoke-others", "delete-account"]);

const { t, date: formatLocaleDate } = useLocale();
const { logout } = useMoriAuth();
const route = useRoute();
const router = useRouter();

const emailFormRef = ref(null);
const passwordFormRef = ref(null);
const deleteFormId = `account-delete-${useId()}`;
const confirmRevokeOpen = ref(false);
const deleteModalOpen = ref(false);
const confirmInput = ref("");
const confirmInputEl = ref(null);

const hasVerifiedEmail = computed(() =>
  Boolean(props.security.email && props.security.emailVerifiedAt),
);

function openEmailVerification(forPassword = false) {
  if (props.restricted) return;
  if (!forPassword && props.security.pendingEmail) {
    void emailFormRef.value?.openPendingCode();
  } else {
    emailFormRef.value?.openChangeModal(forPassword ? "password" : "verify");
  }
}

watch(
  [() => route.query.verifyEmail, emailFormRef],
  async ([requested, form]) => {
    if (requested !== "1" || !form) return;
    const query = { ...route.query };
    delete query.verifyEmail;
    await router.replace({ query, hash: route.hash });
    if (
      !props.restricted &&
      (!hasVerifiedEmail.value || props.security.pendingEmail) &&
      emailFormRef.value === form
    ) {
      openEmailVerification();
    }
  },
  { flush: "post" },
);

function openPasswordForm() {
  if (props.restricted) return;
  passwordFormRef.value?.openModal();
}

defineExpose({ openEmailVerification, openPasswordForm });

const isOwner = computed(() => props.user.role === "owner");
const otherSessionsCount = computed(
  () => props.sessions.filter((item) => !item.current).length,
);
const parsedHistory = computed(() =>
  props.sessionHistory.map((item) => ({
    ...item,
    parsed: parseSessionDevice(item.device),
  })),
);
const hasAtHandle = computed(() =>
  Boolean(props.user.username || props.user.login),
);
const expectedHandle = computed(
  () =>
    props.user.username ||
    props.user.login ||
    props.user.email ||
    (props.user.uid != null ? String(props.user.uid) : ""),
);
const confirmMatches = computed(() => {
  const target = expectedHandle.value.trim().toLowerCase();
  const value = confirmInput.value.trim().replace(/^@+/, "").toLowerCase();
  return Boolean(target && value === target);
});
const confirmHint = computed(() =>
  confirmInput.value.trim()
    ? t("account.errors.confirmationMismatch")
    : t("account.security.deleteConfirmPrompt", {
        handle: expectedHandle.value,
      }),
);

function syncConfirmValidity() {
  const hasValue = Boolean(confirmInput.value.trim());
  confirmInputEl.value?.setCustomValidity(
    hasValue && !confirmMatches.value
      ? t("account.errors.confirmationMismatch")
      : "",
  );
}

const formatDateTime = (value, dateStyle = "medium") =>
  formatLocaleDate(value, {
    dateStyle,
    timeStyle: "short",
  });

function historyStatusBadge(item) {
  if (item.current) return "badge-primary";
  if (item.status === "active") return "badge-success";
  return "badge-ghost";
}

function historyStatusLabel(item) {
  if (item.current) return t("auth.sessions.currentSession");
  return t("account.security.sessionStatus." + item.status);
}

function confirmRevokeOthers() {
  emit("revoke-others");
}

function openDeleteModal() {
  if (props.restricted) return;
  confirmInput.value = "";
  confirmInputEl.value?.setCustomValidity("");
  deleteModalOpen.value = true;
}

function closeDeleteModal() {
  if (!props.deleting) {
    deleteModalOpen.value = false;
  }
}

function submitDelete() {
  if (props.restricted || !confirmMatches.value || props.deleting) return;
  emit("delete-account", confirmInput.value);
}
</script>
