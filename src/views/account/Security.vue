<template>
  <div class="space-y-6">
    <section class="space-y-3" :aria-label="t('account.security.githubTitle')">
      <h2 class="text-lg font-semibold">
        {{ t("account.security.githubTitle") }}
      </h2>

      <ul class="list rounded-box border border-base-300 bg-base-100">
        <li class="list-row items-center">
          <div class="avatar avatar-placeholder shrink-0" aria-hidden="true">
            <div class="bg-base-200 text-base-content/75 w-10 rounded-field">
              <i class="ri-github-fill text-xl"></i>
            </div>
          </div>

          <div class="list-col-grow min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <span
                v-if="user.login"
                class="font-mono text-sm font-semibold wrap-anywhere"
              >
                @{{ user.login }}
              </span>
              <span
                class="badge badge-soft badge-sm"
                :class="oauth?.connected ? 'badge-success' : 'badge-ghost'"
              >
                {{
                  t(
                    oauth?.connected
                      ? "auth.sessions.oauthConnected"
                      : "auth.sessions.oauthDisconnected",
                  )
                }}
              </span>
            </div>
            <p class="mt-0.5 text-xs opacity-60">
              <template v-if="oauth?.connected && oauth.refreshExpires">
                {{
                  t("account.security.oauthExpiresAt", {
                    date: formatDate(oauth.refreshExpires),
                  })
                }}
              </template>
              <template v-else-if="user.name">{{ user.name }}</template>
            </p>
          </div>

          <button
            type="button"
            class="btn btn-ghost btn-sm shrink-0"
            @click="logout"
          >
            <i class="ri-logout-box-r-line text-base" aria-hidden="true"></i>
            {{ t("auth.logout") }}
          </button>

          <div
            class="list-col-wrap col-start-1 col-span-3 flex flex-wrap items-center gap-2 border-t border-base-300/60 pt-3"
          >
            <button
              v-if="!isDev"
              type="button"
              class="btn btn-sm"
              @click="
                login({ reauthorize: true, returnTo: '/account/security' })
              "
            >
              <i class="ri-refresh-line text-base" aria-hidden="true"></i>
              {{ t("account.security.reauthorize") }}
            </button>
            <button
              v-if="!isDev"
              type="button"
              class="btn btn-sm"
              @click="
                login({ switchAccount: true, returnTo: '/account/security' })
              "
            >
              <i class="ri-user-shared-line text-base" aria-hidden="true"></i>
              {{ t("auth.switchAccount") }}
            </button>
            <a
              href="https://github.com/settings/applications"
              target="_blank"
              rel="noopener noreferrer"
              class="btn btn-ghost btn-sm"
            >
              {{ t("account.security.githubApps") }}
              <i class="ri-external-link-line text-sm" aria-hidden="true"></i>
            </a>
            <button
              v-if="oauth?.connected"
              type="button"
              class="btn btn-ghost btn-sm text-error"
              :disabled="revokingOauth"
              @click="confirmRevokeOauthOpen = true"
            >
              {{ t("account.security.revokeOauth") }}
            </button>
          </div>
        </li>
      </ul>
    </section>

    <div class="divider"></div>

    <section
      class="space-y-3"
      :aria-label="t('account.security.sessionsTitle')"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-lg font-semibold">
          {{ t("account.security.sessionsTitle") }}
        </h2>
        <button
          v-if="otherSessionsCount > 0"
          type="button"
          class="btn btn-error btn-soft btn-sm"
          :disabled="busy"
          @click="confirmRevokeOpen = true"
        >
          <i class="ri-logout-circle-r-line text-base" aria-hidden="true"></i>
          {{ t("account.security.revokeOthers") }}
        </button>
      </div>

      <SessionDeviceList
        :sessions="sessions"
        :oauth="oauth"
        :show-oauth="false"
        bordered
        :busy="busy"
        @revoke="emit('revoke', $event)"
      />

      <details
        v-if="parsedHistory.length"
        class="collapse collapse-arrow border border-base-300 bg-base-100"
      >
        <summary class="collapse-title text-sm font-medium">
          {{ t("account.security.sessionHistoryTitle") }}
        </summary>
        <div class="collapse-content overflow-x-auto">
          <table class="table table-sm">
            <thead>
              <tr>
                <th>{{ t("account.security.historyDevice") }}</th>
                <th>{{ t("account.security.historySignedIn") }}</th>
                <th>{{ t("account.security.historyStatus") }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(item, index) in parsedHistory"
                :key="`${item.createdAt}-${index}`"
              >
                <td>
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
                <td class="whitespace-nowrap tabular-nums opacity-75">
                  {{ formatDateTime(item.createdAt) }}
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
      <div class="divider"></div>

      <section
        class="space-y-3"
        :aria-label="t('account.security.dangerZoneTitle')"
      >
        <h2 class="text-lg font-semibold text-error">
          {{ t("account.security.dangerZoneTitle") }}
        </h2>

        <ul class="list rounded-box border border-error/40 bg-base-100">
          <li
            class="list-row items-center max-sm:flex max-sm:flex-col max-sm:items-start"
          >
            <div class="list-col-grow min-w-0">
              <div class="text-sm font-semibold">
                {{ t("account.security.deleteAccount") }}
              </div>
              <div class="mt-0.5 text-xs opacity-70">
                {{ t("account.security.deleteAccountDesc") }}
              </div>
            </div>
            <button
              type="button"
              class="btn btn-error btn-soft btn-sm shrink-0"
              :disabled="deleting"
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
      :visible="confirmRevokeOauthOpen"
      :title="t('account.security.revokeOauth')"
      :description="t('account.security.revokeOauthConfirm')"
      button-mode="confirm"
      :button-text="t('account.security.revokeOauth')"
      :cancel-text="t('common.modal.cancel')"
      :on-submit="confirmRevokeOauth"
      @close="confirmRevokeOauthOpen = false"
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
              <span class="label font-mono">@</span>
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
import { computed, ref, useId } from "vue";
import SessionDeviceList from "@/components/auth/SessionDeviceList.vue";
import Modal from "@/components/interaction/overlay/Modal.vue";
import { useMoriAuth } from "@/composables/auth/useMoriAuth";
import { useLocale } from "@/i18n";
import { parseSessionDevice } from "@/utils/auth/session-device";

const props = defineProps({
  user: { type: Object, required: true },
  sessions: { type: Array, default: () => [] },
  sessionHistory: { type: Array, default: () => [] },
  oauth: { type: Object, default: null },
  busy: Boolean,
  revokingOauth: Boolean,
  deleting: Boolean,
});
const emit = defineEmits([
  "revoke",
  "revoke-others",
  "revoke-oauth",
  "delete-account",
]);

const isDev = import.meta.env.DEV;
const { t, locale } = useLocale();
const { login, logout } = useMoriAuth();

const deleteFormId = `account-delete-${useId()}`;
const confirmRevokeOpen = ref(false);
const confirmRevokeOauthOpen = ref(false);
const deleteModalOpen = ref(false);
const confirmInput = ref("");
const confirmInputEl = ref(null);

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
const expectedHandle = computed(
  () => props.user.username || props.user.login || "",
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

const formatDate = (value) =>
  new Intl.DateTimeFormat(locale.value, { dateStyle: "medium" }).format(
    new Date(value),
  );
const formatDateTime = (value) =>
  new Intl.DateTimeFormat(locale.value, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));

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

function confirmRevokeOauth() {
  emit("revoke-oauth");
}

function openDeleteModal() {
  confirmInput.value = "";
  confirmInputEl.value?.setCustomValidity("");
  deleteModalOpen.value = true;
}

function closeDeleteModal() {
  if (!props.deleting) {
    deleteModalOpen.value = false;
    confirmInput.value = "";
    confirmInputEl.value?.setCustomValidity("");
  }
}

function submitDelete() {
  if (!confirmMatches.value || props.deleting) return;
  emit("delete-account", confirmInput.value);
}
</script>
