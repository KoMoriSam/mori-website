<template>
  <div class="space-y-4">
    <AccountDisabledNotice
      v-if="disabledNotice"
      context="login"
      :account="disabledNotice.account"
      :disabled-at="disabledNotice.disabledAt"
      :disabled-until="disabledNotice.disabledUntil"
      :reason="disabledNotice.disabledReason"
      :show-appeal-hint="!disabledContactHref"
    >
      <template #actions>
        <a
          v-if="contactHref"
          :href="contactHref"
          class="btn btn-outline border-base-300 w-full"
        >
          <i class="ri-mail-line text-base" aria-hidden="true"></i>
          <span>{{ t("auth.disabledNotice.contactAction") }}</span>
        </a>
      </template>
    </AccountDisabledNotice>

    <template v-else>
      <div
        v-if="errorMessage"
        role="alert"
        class="alert alert-error alert-soft text-sm"
      >
        <i class="ri-error-warning-line shrink-0 text-lg" aria-hidden="true"></i>
        <span>{{ errorMessage }}</span>
      </div>

      <div
        v-if="step === 'request' && !emailConfigured"
      role="status"
      class="alert alert-warning alert-soft text-sm"
    >
      <i class="ri-mail-close-line shrink-0 text-lg" aria-hidden="true"></i>
      <div>
        <div class="font-semibold">
          {{ t("authCenter.forgot.unavailableTitle") }}
        </div>
        <p class="mt-0.5 text-xs opacity-85">
          {{ t("authCenter.forgot.unavailableDesc") }}
        </p>
      </div>
    </div>

    <template v-else-if="step === 'request'">
      <div
        v-if="emailQuotaPaused"
        role="status"
        class="alert alert-warning alert-soft text-sm"
      >
        <i class="ri-mail-forbid-line shrink-0 text-lg" aria-hidden="true"></i>
        <div>
          <div class="font-semibold">
            {{ t("authCenter.forgot.quotaPausedTitle") }}
          </div>
          <p class="mt-0.5 text-xs opacity-85">
            {{ t("authCenter.forgot.quotaPausedDesc") }}
          </p>
        </div>
      </div>

      <p v-else class="text-sm opacity-75">
        {{ t("authCenter.forgot.subtitle") }}
      </p>

      <form class="space-y-3" @submit.prevent="requestReset">
        <fieldset class="fieldset">
          <legend class="fieldset-legend">
            {{ t("authCenter.forgot.email") }}
          </legend>
          <input
            v-model.trim="email"
            type="email"
            class="input validator w-full"
            required
            maxlength="254"
            :placeholder="t('authCenter.forgot.emailPlaceholder')"
            autocomplete="email"
            :disabled="busy || emailQuotaPaused"
          />
          <p class="validator-hint hidden">
            {{ t("authCenter.register.emailHint") }}
          </p>
        </fieldset>

        <button
          type="submit"
          class="btn btn-primary w-full"
          :disabled="busy || emailQuotaPaused"
        >
          <span
            v-if="busy"
            class="loading loading-spinner loading-sm"
            aria-hidden="true"
          ></span>
          <span>{{ t("authCenter.forgot.sendCode") }}</span>
        </button>
      </form>
    </template>

    <template v-else>
      <div role="status" class="alert alert-info alert-soft text-sm">
        <i class="ri-mail-send-line shrink-0 text-lg" aria-hidden="true"></i>
        <span>{{ t("authCenter.forgot.codeSentNotice") }}</span>
      </div>

      <form class="space-y-3" @submit.prevent="submitReset">
        <fieldset class="fieldset items-center">
          <legend class="fieldset-legend w-full">
            {{ t("authCenter.forgot.codeLabel") }}
          </legend>
          <div class="flex justify-center py-1">
            <OtpInput
              v-model="code"
              autofocus
              :disabled="busy"
              :aria-label="t('authCenter.forgot.codeLabel')"
              :hint="t('authCenter.register.codeHint')"
              @complete="focusNewPassword"
            />
          </div>
        </fieldset>

        <fieldset class="fieldset">
          <legend class="fieldset-legend">
            {{ t("authCenter.forgot.newPassword") }}
          </legend>
          <label class="input validator w-full">
            <input
              ref="passwordInputEl"
              v-model="newPassword"
              :type="showPassword ? 'text' : 'password'"
              class="grow"
              required
              :minlength="PASSWORD_MIN_LENGTH"
              :maxlength="PASSWORD_MAX_LENGTH"
              :placeholder="t('authCenter.forgot.newPasswordPlaceholder')"
              autocomplete="new-password"
              :disabled="busy"
              @input="syncPasswordValidity"
            />
            <button
              type="button"
              class="btn btn-ghost btn-xs btn-square"
              :aria-label="
                t(
                  showPassword
                    ? 'authCenter.hidePassword'
                    : 'authCenter.showPassword',
                )
              "
              @click="showPassword = !showPassword"
            >
              <i
                :class="showPassword ? 'ri-eye-off-line' : 'ri-eye-line'"
                aria-hidden="true"
              ></i>
            </button>
          </label>
          <p class="validator-hint hidden">{{ passwordHint }}</p>
          <PasswordStrengthMeter :password="newPassword" :email="email" />
        </fieldset>

        <fieldset class="fieldset">
          <legend class="fieldset-legend">
            {{ t("authCenter.register.confirmPassword") }}
          </legend>
          <input
            ref="confirmInputEl"
            v-model="confirmPassword"
            :type="showPassword ? 'text' : 'password'"
            class="input validator w-full"
            required
            :minlength="PASSWORD_MIN_LENGTH"
            :maxlength="PASSWORD_MAX_LENGTH"
            :placeholder="t('authCenter.register.confirmPasswordPlaceholder')"
            autocomplete="new-password"
            :disabled="busy"
            @input="syncConfirmValidity"
          />
          <p class="validator-hint hidden">{{ confirmHint }}</p>
        </fieldset>

        <button
          type="submit"
          class="btn btn-primary w-full"
          :disabled="busy || code.length !== 6"
        >
          <span
            v-if="busy"
            class="loading loading-spinner loading-sm"
            aria-hidden="true"
          ></span>
          <span>{{ t("authCenter.forgot.submit") }}</span>
        </button>
      </form>
    </template>
    </template>

    <div class="divider"></div>

    <RouterLink
      :to="{ name: 'login', query: preservedQuery }"
      class="btn btn-ghost w-full"
    >
      {{ t("authCenter.forgot.backToLogin") }}
    </RouterLink>
  </div>
</template>

<script setup>
import { computed, ref } from "vue";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  evaluatePasswordStrength,
} from "../../../shared/password.js";
import AccountDisabledNotice from "@/features/auth/components/AccountDisabledNotice.vue";
import { buildAccountDisabledMailHref } from "@/core/utils/contact-mail";
import OtpInput from "@/ui/controls/OtpInput.vue";
import PasswordStrengthMeter from "@/ui/controls/PasswordStrengthMeter.vue";
import { useLocale } from "@/i18n";
import { authRequest, mapAuthErrorKey } from "../api.js";

const props = defineProps({
  bootstrap: { type: Object, default: null },
  flow: { type: Object, required: true },
});
const emit = defineEmits(["refresh-outbox", "refresh-bootstrap"]);

const { t, date, locale } = useLocale();

const step = ref("request");
const email = ref("");
const code = ref("");
const newPassword = ref("");
const confirmPassword = ref("");
const showPassword = ref(false);
const busy = ref(false);
const errorCode = ref("");
const errorReason = ref("");
const disabledNotice = ref(null);
const contactEmail = computed(() => props.bootstrap?.contactEmail || "");
const contactHref = computed(() =>
  buildAccountDisabledMailHref({
    recipient: contactEmail.value,
    account: disabledNotice.value?.account,
    disabledAt: disabledNotice.value?.disabledAt,
    disabledUntil: disabledNotice.value?.disabledUntil,
    reason: disabledNotice.value?.disabledReason,
    t,
    date,
  }),
);

const passwordInputEl = ref(null);
const confirmInputEl = ref(null);

const emailQuotaPaused = computed(() =>
  Boolean(props.bootstrap?.emailQuotaPaused),
);
const emailConfigured = computed(() =>
  Boolean(
    props.bootstrap?.emailDeliveryAvailable ||
    props.bootstrap?.emailQuotaPaused,
  ),
);
const errorMessage = computed(() =>
  errorCode.value ? t(mapAuthErrorKey(errorCode.value, errorReason.value)) : "",
);

const preservedQuery = computed(() => {
  const query = {};
  if (props.flow.challenge) query.challenge = props.flow.challenge;
  if (props.flow.returnTo && props.flow.returnTo !== "/")
    query.return = props.flow.returnTo;
  if (props.flow.switchAccount) query.switch = "1";
  return query;
});

const passwordStrength = computed(() =>
  evaluatePasswordStrength(newPassword.value, { email: email.value }),
);

const passwordHint = computed(() => {
  const reason = passwordStrength.value.reason;
  if (reason === "too_weak") return t("common.password.hintTooWeak");
  if (reason === "needs_variety") return t("common.password.hintNeedsVariety");
  return t("common.password.hintLength", {
    min: PASSWORD_MIN_LENGTH,
    max: PASSWORD_MAX_LENGTH,
  });
});

const confirmHint = computed(() =>
  confirmPassword.value && confirmPassword.value !== newPassword.value
    ? t("common.password.mismatch")
    : t("common.password.hintLength", {
        min: PASSWORD_MIN_LENGTH,
        max: PASSWORD_MAX_LENGTH,
      }),
);

function syncPasswordValidity() {
  const reason = newPassword.value ? passwordStrength.value.reason : null;
  passwordInputEl.value?.setCustomValidity(
    reason === "too_weak" ||
      reason === "needs_variety" ||
      reason === "whitespace_only" ||
      reason === "invalid_chars"
      ? passwordHint.value
      : "",
  );
  syncConfirmValidity();
}

function syncConfirmValidity() {
  confirmInputEl.value?.setCustomValidity(
    confirmPassword.value && confirmPassword.value !== newPassword.value
      ? t("common.password.mismatch")
      : "",
  );
}

function focusNewPassword() {
  passwordInputEl.value?.focus();
}

async function requestReset() {
  if (busy.value || emailQuotaPaused.value) return;
  busy.value = true;
  errorCode.value = "";
  errorReason.value = "";
  try {
    await authRequest("/forgot-password", {
      method: "POST",
      body: { email: email.value, locale: locale.value },
    });
    emit("refresh-outbox");
    step.value = "reset";
  } catch (error) {
    errorCode.value = error.code || "REQUEST_FAILED";
    errorReason.value = error.reason || "";
    if (error.code === "EMAIL_QUOTA_EXCEEDED") emit("refresh-bootstrap");
  } finally {
    busy.value = false;
  }
}

async function submitReset() {
  if (busy.value || code.value.length !== 6) return;
  syncPasswordValidity();
  if (
    !passwordStrength.value.valid ||
    confirmPassword.value !== newPassword.value
  )
    return;
  busy.value = true;
  errorCode.value = "";
  errorReason.value = "";
  let redirected = false;
  try {
    const result = await authRequest("/reset-password", {
      method: "POST",
      body: {
        email: email.value,
        code: code.value,
        password: newPassword.value,
        challenge: props.flow.challenge,
        returnTo: props.flow.returnTo,
      },
    });
    emit("refresh-outbox");
    redirected = true;
    window.location.replace(result.redirectTo);
  } catch (error) {
    if (error?.code === "ACCOUNT_DISABLED") {
      disabledNotice.value = {
        disabledAt: error.payload?.disabledAt ?? null,
        disabledUntil: error.payload?.disabledUntil ?? null,
        disabledReason: error.payload?.disabledReason || "",
        account: error.payload?.account ?? null,
      };
      errorCode.value = "";
      errorReason.value = "";
    } else {
      errorCode.value = error.code || "OTP_INVALID";
      errorReason.value = error.reason || "";
    }
  } finally {
    if (!redirected) busy.value = false;
  }
}
</script>
