<template>
  <Modal
    :visible="modalOpen"
    :title="modalTitle"
    button-mode="close"
    panel-class="max-w-md"
    @close="closeModal"
  >
    <template #description>
      <template v-if="modalStep === 'verify'">
        <p v-if="modalMode === 'password'" class="mb-3 text-sm opacity-75">
          {{ t("account.security.verifyEmailForPassword") }}
        </p>

        <form
          :id="verifyFormId"
          class="space-y-4"
          @submit.prevent="submitVerifyCode"
        >
          <p class="text-sm opacity-75">
            {{
              t("account.security.verifyCodeSubtitle", {
                email: activeVerifyEmail,
              })
            }}
          </p>

          <fieldset class="fieldset items-center">
            <legend class="fieldset-legend w-full">
              {{ t("account.security.otpPlaceholder") }}
            </legend>
            <div class="flex justify-center py-1">
              <OtpInput
                ref="verifyOtpRef"
                v-model="verifyCode"
                autofocus
                :disabled="busy"
                :aria-label="t('account.security.otpPlaceholder')"
                :hint="t('account.security.otpHint')"
                @complete="submitVerifyCode"
              />
            </div>
          </fieldset>

          <div class="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              :disabled="busy || cooldown > 0 || emailDisabled"
              :title="emailDisabledReason"
              @click="resendVerificationCode"
            >
              <span
                v-if="resending"
                class="loading loading-spinner loading-xs"
                aria-hidden="true"
              ></span>
              {{
                cooldown > 0
                  ? t("account.security.resendWait", { seconds: cooldown })
                  : t("account.security.resend")
              }}
            </button>

            <button
              v-if="!emailDisabled"
              type="button"
              class="btn btn-ghost btn-sm"
              :disabled="busy"
              @click="switchToEmailForm"
            >
              {{ t("account.security.changeEmail") }}
            </button>
          </div>
        </form>
      </template>

      <template v-else>
        <p v-if="emailDisabled && !matchesExistingCode" class="text-sm">
          {{ emailDisabledReason }}
        </p>
        <template v-else>
          <p v-if="modalMode === 'password'" class="mb-3 text-sm opacity-75">
            {{ t("account.security.verifyEmailForPassword") }}
          </p>
          <p v-if="emailDisabled" class="font-mono text-sm">
            {{ existingCodeEmail }}
          </p>
          <form
            v-else
            :id="emailFormId"
            class="space-y-4"
            @submit.prevent="submitEmailForm"
          >
            <fieldset class="fieldset">
              <legend class="fieldset-legend">
                {{
                  t(
                    modalMode === "change" && security.email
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

            <fieldset v-if="needsCurrentPassword" class="fieldset">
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
      </template>
    </template>

    <template #actions>
      <template v-if="modalStep === 'verify'">
        <button
          type="button"
          class="btn"
          :disabled="busy"
          @click="closeModal"
        >
          {{ t("account.security.verifyLater") }}
        </button>
        <button
          type="submit"
          :form="verifyFormId"
          class="btn btn-primary"
          :disabled="busy || verifyCode.length !== 6"
        >
          <span
            v-if="busy && !resending"
            class="loading loading-spinner loading-sm"
            aria-hidden="true"
          ></span>
          {{ t("account.security.confirmVerify") }}
        </button>
      </template>

      <template v-else>
        <button
          type="button"
          class="btn"
          :disabled="busy"
          @click="closeModal"
        >
          {{ t("common.modal.cancel") }}
        </button>
        <button
          v-if="matchesExistingCode"
          type="button"
          class="btn btn-primary"
          :disabled="busy"
          @click="enterExistingVerifyStep"
        >
          {{ t("account.security.enterCode") }}
        </button>
        <button
          v-else-if="!emailDisabled"
          type="submit"
          :form="emailFormId"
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
    </template>
  </Modal>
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
});

const { t } = useLocale();
const uid = useId();
const emailFormId = `account-email-${uid}`;
const verifyFormId = `account-email-verify-${uid}`;

const modalOpen = ref(false);
const modalStep = ref("form");
const modalMode = ref("change");
const verifyTarget = ref("pending");
const verifyEmail = ref("");
const verifyOtpRef = ref(null);
const nextEmail = ref("");
const currentPassword = ref("");
const verifyCode = ref("");
const resending = ref(false);
const cooldown = ref(0);
let cooldownTimer = null;

const emailDisabled = computed(() => !props.security.emailDeliveryAvailable);
const emailDisabledReason = computed(() => {
  if (props.security.emailQuotaPaused)
    return t("account.errors.emailQuotaExceeded");
  if (!props.security.emailDeliveryAvailable)
    return t("account.errors.emailDeliveryUnavailable");
  return undefined;
});

const hasPendingCurrentVerify = computed(() =>
  Boolean(
    props.security.email &&
    !props.security.emailVerifiedAt &&
    !props.security.pendingEmail &&
    props.security.pendingVerifyExpiresAt,
  ),
);

const existingCodeEmail = computed(
  () =>
    props.security.pendingEmail ||
    (hasPendingCurrentVerify.value ? props.security.email : ""),
);

const matchesExistingCode = computed(() => {
  if (!existingCodeEmail.value) return false;
  if (emailDisabled.value) return true;
  return (
    nextEmail.value.trim().toLowerCase() ===
    existingCodeEmail.value.toLowerCase()
  );
});

const isVerifyingCurrentUnverified = computed(() => {
  const normalized = nextEmail.value.trim().toLowerCase();
  return Boolean(
    normalized &&
    !props.security.pendingEmail &&
    props.security.email &&
    !props.security.emailVerifiedAt &&
    normalized === props.security.email.toLowerCase(),
  );
});

const needsCurrentPassword = computed(
  () =>
    Boolean(props.security.hasPassword) &&
    !matchesExistingCode.value &&
    !isVerifyingCurrentUnverified.value,
);

const activeVerifyEmail = computed(() =>
  verifyTarget.value === "pending"
    ? props.security.pendingEmail || verifyEmail.value
    : props.security.email || verifyEmail.value,
);

const modalTitle = computed(() => {
  if (modalStep.value === "verify") {
    return t("account.security.verifyEmail");
  }
  if (!props.security.email && !props.security.pendingEmail) {
    return t("account.security.setEmail");
  }
  return t(
    modalMode.value === "change"
      ? "account.security.changeEmail"
      : "account.security.verifyEmail",
  );
});

function startCooldown(seconds = 60) {
  clearInterval(cooldownTimer);
  cooldown.value = seconds;
  cooldownTimer = window.setInterval(() => {
    cooldown.value = Math.max(0, cooldown.value - 1);
    if (cooldown.value === 0) clearInterval(cooldownTimer);
  }, 1000);
}

async function focusVerifyOtp() {
  await nextTick();
  await nextTick();
  verifyOtpRef.value?.focus();
}

function enterVerifyStep(target, email) {
  verifyTarget.value = target;
  verifyEmail.value = email || "";
  verifyCode.value = "";
  modalStep.value = "verify";
  void focusVerifyOtp();
}

function openVerifyStep(target, email, { mode = "verify", cooldownSeconds = 0 } = {}) {
  modalMode.value = mode;
  if (cooldownSeconds > 0) startCooldown(cooldownSeconds);
  enterVerifyStep(target, email);
  modalOpen.value = true;
}

function openForm(mode = "change") {
  modalMode.value = mode;
  modalStep.value = "form";
  nextEmail.value = props.security.pendingEmail || props.security.email || "";
  currentPassword.value = "";
  verifyCode.value = "";
  modalOpen.value = true;
}

function openVerify(mode = "verify") {
  if (props.security.pendingEmail) {
    openVerifyStep("pending", props.security.pendingEmail, { mode });
    return;
  }
  if (hasPendingCurrentVerify.value) {
    openVerifyStep("current", props.security.email, { mode });
    return;
  }
  openForm(mode);
}

function openVerification(mode = "verify") {
  if (props.security.pendingEmail || hasPendingCurrentVerify.value) {
    openVerify(mode);
  } else {
    openForm(mode);
  }
}

function closeModal() {
  if (!props.busy) modalOpen.value = false;
}

function switchToEmailForm() {
  nextEmail.value =
    activeVerifyEmail.value ||
    props.security.pendingEmail ||
    props.security.email ||
    "";
  currentPassword.value = "";
  verifyCode.value = "";
  modalStep.value = "form";
}

function enterExistingVerifyStep() {
  if (props.security.pendingEmail) {
    enterVerifyStep("pending", props.security.pendingEmail);
  } else if (hasPendingCurrentVerify.value) {
    enterVerifyStep("current", props.security.email);
  }
}

async function submitEmailForm() {
  if (matchesExistingCode.value) {
    enterExistingVerifyStep();
    return;
  }

  if (isVerifyingCurrentUnverified.value) {
    const result = await props.onSendVerify("current");
    if (result?.ok) {
      if (result.alreadyVerified) {
        modalOpen.value = false;
      } else {
        startCooldown(60);
        enterVerifyStep("current", props.security.email);
      }
    } else if (result?.retryAfter) {
      startCooldown(result.retryAfter);
      enterVerifyStep("current", props.security.email);
    }
    return;
  }

  const result = await props.onChangeEmail({
    email: nextEmail.value,
    currentPassword: currentPassword.value,
  });
  if (result?.ok) {
    currentPassword.value = "";
    if (result.verificationSent) {
      startCooldown(60);
      enterVerifyStep("pending", result.pendingEmail || nextEmail.value);
    } else {
      modalOpen.value = false;
    }
  } else if (result?.retryAfter) {
    startCooldown(result.retryAfter);
  }
}

async function resendVerificationCode() {
  if (props.busy || cooldown.value > 0 || emailDisabled.value) return;
  resending.value = true;
  try {
    const result = await props.onSendVerify(verifyTarget.value);
    if (result?.ok) {
      if (result.alreadyVerified) {
        modalOpen.value = false;
        verifyCode.value = "";
      } else {
        verifyCode.value = "";
        startCooldown(60);
        void focusVerifyOtp();
      }
    } else if (result?.retryAfter) {
      startCooldown(result.retryAfter);
    } else if (result?.code === "OTP_EXPIRED") {
      switchToEmailForm();
    }
  } finally {
    resending.value = false;
  }
}

async function submitVerifyCode() {
  if (props.busy || verifyCode.value.length !== 6) return;
  const result = await props.onConfirmVerify(
    verifyCode.value,
    verifyTarget.value,
  );
  if (result?.ok) {
    modalOpen.value = false;
    verifyCode.value = "";
  } else if (result?.code === "OTP_EXPIRED") {
    verifyCode.value = "";
    if (verifyTarget.value === "pending" || emailDisabled.value) {
      switchToEmailForm();
    }
  }
}

defineExpose({
  openForm,
  openVerify,
  openVerifyStep,
  openVerification,
});

onBeforeUnmount(() => clearInterval(cooldownTimer));
</script>
