<template>
  <section
    class="space-y-2 sm:space-y-3"
    :aria-label="t('account.security.emailTitle')"
  >
    <h2
      class="text-base min-h-8 leading-8 font-semibold sm:text-lg sm:min-h-9 sm:leading-9"
    >
      {{ t("account.security.emailTitle") }}
    </h2>

    <ul class="list rounded-box border border-base-300 bg-base-100">
      <li
        class="list-row items-center max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:justify-between"
      >
        <div class="list-col-grow min-w-44 flex-1">
          <div class="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <span class="max-w-full truncate font-mono text-sm font-medium">
              {{ security.email || t("account.security.emailUnset") }}
            </span>
            <span
              v-if="security.email"
              class="badge badge-soft badge-sm"
              :class="
                security.emailVerifiedAt ? 'badge-success' : 'badge-warning'
              "
            >
              {{
                t(
                  security.emailVerifiedAt
                    ? "account.security.emailVerified"
                    : "account.security.emailUnverified",
                )
              }}
            </span>
            <span
              v-if="security.emailQuotaPaused"
              class="badge badge-soft badge-warning badge-sm"
            >
              {{ t("account.security.emailQuotaPausedBadge") }}
            </span>
            <span
              v-else-if="!security.emailDeliveryAvailable"
              class="badge badge-soft badge-sm"
            >
              {{ t("account.security.emailUnavailableBadge") }}
            </span>
          </div>
        </div>

        <div
          class="flex shrink-0 flex-wrap items-center gap-1.5 sm:gap-2 max-sm:ms-auto"
        >
          <button
            v-if="
              security.email &&
              !security.emailVerifiedAt &&
              !security.pendingEmail
            "
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="busy || cooldown > 0 || emailDisabled"
            :title="emailDisabledReason"
            @click="requestCurrentVerification"
          >
            {{
              cooldown > 0
                ? t("account.security.resendWait", { seconds: cooldown })
                : t("account.security.verifyEmail")
            }}
          </button>
          <button
            type="button"
            class="btn btn-outline border-base-300 btn-sm"
            :disabled="busy || emailDisabled"
            :title="emailDisabledReason"
            @click="openChangeModal()"
          >
            {{
              t(
                security.email
                  ? "account.security.changeEmail"
                  : "account.security.setEmail",
              )
            }}
          </button>
        </div>
      </li>

      <li
        v-if="security.pendingEmail"
        class="list-row flex-col items-stretch gap-3"
      >
        <div class="flex flex-wrap items-center justify-between gap-2 min-h-9">
          <div class="flex min-w-0 flex-wrap items-center gap-2">
            <span class="truncate font-mono text-sm font-medium">
              {{ security.pendingEmail }}
            </span>
            <span class="badge badge-soft badge-info badge-sm">
              {{ t("account.security.pendingEmailBadge") }}
            </span>
          </div>
          <div class="flex shrink-0 items-center gap-1">
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              :disabled="busy || cooldown > 0 || emailDisabled"
              @click="resendPendingVerification"
            >
              {{
                cooldown > 0
                  ? t("account.security.resendWait", { seconds: cooldown })
                  : t("account.security.resend")
              }}
            </button>
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              :disabled="busy"
              @click="cancelPending"
            >
              {{ t("common.modal.cancel") }}
            </button>
          </div>
        </div>

        <form
          class="flex flex-wrap items-center gap-3"
          @submit.prevent="submitPendingCode"
        >
          <OtpInput
            ref="pendingOtp"
            v-model="verifyCode"
            size="sm"
            autofocus
            :disabled="busy"
            :aria-label="t('account.security.otpPlaceholder')"
            :hint="t('account.security.otpHint')"
            @complete="submitPendingCode"
          />
          <button
            type="submit"
            class="btn btn-primary btn-sm"
            :disabled="busy || verifyCode.length !== 6"
          >
            {{ t("account.security.confirmVerify") }}
          </button>
        </form>
      </li>

      <li
        v-else-if="
          verifyStepOpen && security.email && !security.emailVerifiedAt
        "
        class="list-row items-center"
      >
        <form
          class="list-col-grow flex flex-wrap items-center gap-3"
          @submit.prevent="submitCurrentCode"
        >
          <OtpInput
            v-model="verifyCode"
            size="sm"
            autofocus
            :disabled="busy"
            :aria-label="t('account.security.otpPlaceholder')"
            :hint="t('account.security.otpHint')"
            @complete="submitCurrentCode"
          />
          <div class="flex items-center gap-2">
            <button
              type="submit"
              class="btn btn-primary btn-sm"
              :disabled="busy || verifyCode.length !== 6"
            >
              {{ t("account.security.confirmVerify") }}
            </button>
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              :disabled="busy"
              @click="verifyStepOpen = false"
            >
              {{ t("common.modal.cancel") }}
            </button>
          </div>
        </form>
      </li>
    </ul>

    <Modal
      :visible="changeModalOpen"
      :title="
        t(
          !security.email
            ? 'account.security.setEmail'
            : emailModalMode === 'change'
              ? 'account.security.changeEmail'
              : 'account.security.verifyEmail',
        )
      "
      button-mode="close"
      panel-class="max-w-md"
      @close="closeChangeModal"
    >
      <template #description>
        <p v-if="emailDisabled && !usePendingCode" class="text-sm">
          {{ emailDisabledReason }}
        </p>
        <p v-else-if="emailDisabled" class="text-sm">
          {{ security.pendingEmail }}
        </p>
        <p v-else-if="emailModalMode === 'password'" class="mb-3 text-sm">
          {{ t("account.security.verifyEmailForPassword") }}
        </p>
        <form
          v-if="!emailDisabled"
          :id="formId"
          class="space-y-4"
          @submit.prevent="submitChangeEmail"
        >
          <fieldset class="fieldset">
            <legend class="fieldset-legend">
              {{
                t(
                  emailModalMode === "change"
                    ? "account.security.newEmail"
                    : "account.security.emailTitle",
                )
              }}
            </legend>
            <input
              v-model.trim="nextEmail"
              type="email"
              maxlength="254"
              required
              class="input validator w-full"
              placeholder="name@example.com"
              autocomplete="email"
              :disabled="busy"
            />
            <p class="validator-hint hidden">
              {{ t("account.profile.emailHint") }}
            </p>
          </fieldset>

          <fieldset v-if="security.hasPassword" class="fieldset">
            <legend class="fieldset-legend">
              {{ t("account.security.currentPassword") }}
            </legend>
            <input
              v-model="currentPassword"
              type="password"
              required
              :maxlength="PASSWORD_MAX_LENGTH"
              class="input w-full"
              :placeholder="t('account.security.currentPasswordPlaceholder')"
              autocomplete="current-password"
              :disabled="busy"
            />
          </fieldset>
        </form>
      </template>

      <template #actions>
        <button
          type="button"
          class="btn"
          :disabled="busy"
          @click="closeChangeModal"
        >
          {{ t("common.modal.cancel") }}
        </button>
        <button
          v-if="usePendingCode"
          type="button"
          class="btn btn-primary"
          :disabled="busy"
          @click="openPendingCode"
        >
          {{ t("account.security.enterCode") }}
        </button>
        <button
          v-else-if="!emailDisabled"
          type="submit"
          :form="formId"
          class="btn btn-primary"
          :disabled="busy"
        >
          <span
            v-if="busy"
            class="loading loading-spinner loading-sm"
            aria-hidden="true"
          ></span>
          {{ t("account.security.sendCode") }}
        </button>
      </template>
    </Modal>
  </section>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, useId } from "vue";
import { PASSWORD_MAX_LENGTH } from "../../../../shared/password.js";
import OtpInput from "@/ui/controls/OtpInput.vue";
import Modal from "@/ui/overlay/Modal.vue";
import { useLocale } from "@/i18n";

const props = defineProps({
  security: { type: Object, required: true },
  busy: Boolean,
  onSendVerify: { type: Function, required: true },
  onConfirmVerify: { type: Function, required: true },
  onChangeEmail: { type: Function, required: true },
  onCancelChange: { type: Function, required: true },
});

const { t } = useLocale();
const formId = `account-email-${useId()}`;

const changeModalOpen = ref(false);
const emailModalMode = ref("change");
const pendingOtp = ref(null);
const nextEmail = ref("");
const currentPassword = ref("");
const verifyStepOpen = ref(false);
const verifyCode = ref("");
const cooldown = ref(0);
let cooldownTimer = null;

const emailDisabled = computed(() => !props.security.emailDeliveryAvailable);
const usePendingCode = computed(() => {
  const pending = props.security.pendingEmail;
  return Boolean(
    pending &&
    (emailDisabled.value ||
      nextEmail.value.toLowerCase() === pending.toLowerCase()),
  );
});
const emailDisabledReason = computed(() => {
  if (props.security.emailQuotaPaused)
    return t("account.errors.emailQuotaExceeded");
  if (!props.security.emailDeliveryAvailable)
    return t("account.errors.emailDeliveryUnavailable");
  return undefined;
});

function startCooldown(seconds = 60) {
  clearInterval(cooldownTimer);
  cooldown.value = seconds;
  cooldownTimer = window.setInterval(() => {
    cooldown.value = Math.max(0, cooldown.value - 1);
    if (cooldown.value === 0) clearInterval(cooldownTimer);
  }, 1000);
}

function openChangeModal(mode = "change") {
  emailModalMode.value = mode;
  nextEmail.value = props.security.pendingEmail || props.security.email || "";
  currentPassword.value = "";
  changeModalOpen.value = true;
}

function closeChangeModal() {
  if (!props.busy) changeModalOpen.value = false;
}

async function openPendingCode() {
  closeChangeModal();
  await nextTick();
  pendingOtp.value?.focus();
}

async function submitChangeEmail() {
  if (usePendingCode.value) return openPendingCode();
  const result = await props.onChangeEmail({
    email: nextEmail.value,
    currentPassword: currentPassword.value,
  });
  if (result?.ok) {
    changeModalOpen.value = false;
    currentPassword.value = "";
    if (result.verificationSent) {
      verifyCode.value = "";
      startCooldown(60);
    }
  } else if (result?.retryAfter) {
    startCooldown(result.retryAfter);
  }
}

async function requestCurrentVerification() {
  const result = await props.onSendVerify("current");
  if (result?.ok) {
    verifyStepOpen.value = true;
    verifyCode.value = "";
    startCooldown(60);
  } else if (result?.retryAfter) {
    startCooldown(result.retryAfter);
  }
}

async function resendPendingVerification() {
  const result = await props.onSendVerify("pending");
  if (result?.ok) {
    verifyCode.value = "";
    startCooldown(60);
  } else if (result?.retryAfter) {
    startCooldown(result.retryAfter);
  }
}

async function cancelPending() {
  const result = await props.onCancelChange();
  if (result?.ok) {
    verifyCode.value = "";
  }
}

async function submitPendingCode() {
  if (props.busy || verifyCode.value.length !== 6) return;
  const result = await props.onConfirmVerify(verifyCode.value, "pending");
  if (result?.ok) {
    verifyCode.value = "";
  }
}

async function submitCurrentCode() {
  if (props.busy || verifyCode.value.length !== 6) return;
  const result = await props.onConfirmVerify(verifyCode.value, "current");
  if (result?.ok) {
    verifyStepOpen.value = false;
    verifyCode.value = "";
  }
}

defineExpose({ openChangeModal, openPendingCode });

onBeforeUnmount(() => clearInterval(cooldownTimer));
</script>
