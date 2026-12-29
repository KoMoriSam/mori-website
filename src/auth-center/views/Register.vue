<template>
  <div class="space-y-4">
    <ul v-if="step !== 'form'" class="steps steps-horizontal w-full text-xs">
      <li
        v-for="(item, index) in visibleSteps"
        :key="item.id"
        class="step"
        :class="{ 'step-primary': index <= activeStepIndex }"
      >
        {{ t(item.labelKey) }}
      </li>
    </ul>

    <div
      v-if="errorMessage"
      role="alert"
      class="alert alert-error alert-soft text-sm"
    >
      <i class="ri-error-warning-line shrink-0 text-lg" aria-hidden="true"></i>
      <span>{{ errorMessage }}</span>
    </div>

    <ThirdPartyProviders
      v-if="step === 'form' && showingAllProviders"
      mode="all"
      :flow="flow"
      :providers="bootstrap?.providers || []"
      :disabled="busy"
      :back-label="t('authCenter.providers.backToRegister')"
      @back="showingAllProviders = false"
    />

    <template v-else-if="step === 'form'">
      <div
        v-if="emailDisabled"
        role="status"
        class="alert alert-warning alert-soft text-sm"
      >
        <i
          :class="
            emailQuotaPaused ? 'ri-mail-forbid-line' : 'ri-mail-close-line'
          "
          class="shrink-0 text-lg"
          aria-hidden="true"
        ></i>
        <span>{{
          t(
            emailQuotaPaused
              ? "authCenter.register.emailQuotaPaused"
              : "authCenter.register.emailUnavailable",
          )
        }}</span>
      </div>

      <form class="space-y-3" @submit.prevent="submitRegister">
        <fieldset class="fieldset">
          <legend class="fieldset-legend">
            {{ t("authCenter.complete.username") }}
          </legend>
          <label class="input validator w-full">
            <span class="label">
              <i class="ri-at-line" aria-hidden="true"></i>
            </span>
            <input
              ref="usernameInputEl"
              v-model.trim="username"
              type="text"
              class="grow font-mono"
              required
              minlength="3"
              maxlength="32"
              :pattern="USERNAME_INPUT_PATTERN"
              :placeholder="t('authCenter.complete.usernamePlaceholder')"
              autocomplete="username"
              spellcheck="false"
              :disabled="busy || emailDisabled"
              @input="onUsernameInput"
            />
          </label>
          <p class="validator-hint hidden">{{ usernameHint }}</p>
        </fieldset>

        <fieldset class="fieldset">
          <legend class="fieldset-legend">
            {{ t("authCenter.register.email") }}
          </legend>
          <input
            v-model.trim="email"
            type="email"
            class="input validator w-full"
            required
            maxlength="254"
            :placeholder="t('authCenter.register.emailPlaceholder')"
            autocomplete="email"
            :disabled="busy || emailDisabled"
            @input="syncPasswordValidity"
          />
          <p class="validator-hint hidden">
            {{ t("authCenter.register.emailHint") }}
          </p>
        </fieldset>

        <fieldset class="fieldset">
          <legend class="fieldset-legend">
            {{ t("authCenter.register.password") }}
          </legend>
          <label class="input validator w-full">
            <input
              ref="passwordInputEl"
              v-model="password"
              :type="showPassword ? 'text' : 'password'"
              class="grow"
              required
              :minlength="PASSWORD_MIN_LENGTH"
              :maxlength="PASSWORD_MAX_LENGTH"
              :placeholder="t('authCenter.register.passwordPlaceholder')"
              autocomplete="new-password"
              :disabled="busy || emailDisabled"
              @input="syncPasswordValidity"
            />
            <button
              type="button"
              class="btn btn-ghost btn-xs btn-square"
              :disabled="busy || emailDisabled"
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
          <PasswordStrengthMeter
            :password="password"
            :email="email"
            :username="username"
          />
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
            :disabled="busy || emailDisabled"
            @input="syncConfirmValidity"
          />
          <p class="validator-hint hidden">{{ confirmHint }}</p>
        </fieldset>

        <button
          type="submit"
          class="btn btn-primary w-full"
          :disabled="busy || emailDisabled"
        >
          <span
            v-if="busy"
            class="loading loading-spinner loading-sm"
            aria-hidden="true"
          ></span>
          <span>{{ t("authCenter.register.submit") }}</span>
        </button>

        <i18n-t
          keypath="authCenter.legal.agreeRegister"
          tag="p"
          class="text-center text-xs leading-relaxed text-base-content/60"
        >
          <template #terms>
            <a
              :href="legalLinks.terms"
              target="_blank"
              rel="noopener noreferrer"
              class="link link-hover"
            >
              {{ t("common.legal.terms") }}
            </a>
          </template>
          <template #privacy>
            <a
              :href="legalLinks.privacy"
              target="_blank"
              rel="noopener noreferrer"
              class="link link-hover"
            >
              {{ t("common.legal.privacy") }}
            </a>
          </template>
        </i18n-t>
      </form>

      <ThirdPartyProviders
        :flow="flow"
        :providers="bootstrap?.providers || []"
        :disabled="busy"
        @show-all="showingAllProviders = true"
      />

      <p class="pt-1 text-center text-sm opacity-80">
        {{ t("authCenter.register.hasAccount") }}
        <RouterLink
          :to="{ name: 'login', query: preservedQuery }"
          class="link link-primary link-hover font-medium"
        >
          {{ t("authCenter.register.signIn") }}
        </RouterLink>
      </p>
    </template>

    <template v-else-if="step === 'verify'">
      <p class="text-sm opacity-75">
        {{ t("authCenter.register.verifySubtitle", { email }) }}
      </p>

      <form class="space-y-4" @submit.prevent="submitVerify">
        <fieldset class="fieldset items-center">
          <legend class="fieldset-legend w-full">
            {{ t("authCenter.register.codeLabel") }}
          </legend>
          <div class="flex justify-center py-1">
            <OtpInput
              v-model="code"
              autofocus
              :disabled="busy"
              :aria-label="t('authCenter.register.codeLabel')"
              :hint="t('authCenter.register.codeHint')"
              @complete="submitVerify"
            />
          </div>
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
          <span>{{ t("authCenter.register.verifySubmit") }}</span>
        </button>

        <div class="flex items-center justify-between gap-2">
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            :disabled="busy || cooldown > 0 || emailDisabled"
            @click="resendCode"
          >
            {{
              cooldown > 0
                ? t("authCenter.register.resendWait", { seconds: cooldown })
                : t("authCenter.register.resend")
            }}
          </button>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            :disabled="busy"
            @click="backToForm"
          >
            {{ t("authCenter.register.changeEmail") }}
          </button>
        </div>
      </form>
    </template>

    <template v-else>
      <p class="text-sm opacity-75">
        {{ t("authCenter.register.profileSubtitle") }}
      </p>

      <form class="space-y-4" @submit.prevent="submitProfile">
        <div v-if="avatarUploadAvailable" class="flex justify-center">
          <EditableAvatar
            :src="avatarPreviewUrl"
            :name="nickname || username"
            :saving="avatarBusy"
            :disabled="busy || passkeyBusy"
            @upload="onAvatarUpload"
            @remove="onAvatarRemove"
            @invalid-file="onAvatarError"
          />
        </div>

        <fieldset class="fieldset">
          <legend class="fieldset-legend">
            {{ t("authCenter.register.nickname") }}
          </legend>
          <label class="input w-full">
            <input
              v-model.trim="nickname"
              type="text"
              class="grow"
              maxlength="40"
              :placeholder="
                username || t('authCenter.register.nicknamePlaceholder')
              "
              autocomplete="nickname"
              :disabled="busy || avatarBusy"
            />
            <span class="badge badge-ghost badge-xs">{{
              t("authCenter.optional")
            }}</span>
          </label>
        </fieldset>

        <div
          v-if="passkeySupported"
          class="border-base-300 bg-base-200/40 rounded-box flex items-center justify-between gap-3 border p-3"
        >
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 text-sm font-medium">
              <i class="ri-key-2-line text-base" aria-hidden="true"></i>
              <span>{{ t("authCenter.register.passkeyTitle") }}</span>
            </div>
            <p class="mt-0.5 text-xs opacity-70">
              {{ t("authCenter.register.passkeyBrief") }}
            </p>
          </div>
          <span
            v-if="passkeyCreated"
            class="badge badge-soft badge-success badge-sm shrink-0"
          >
            {{ t("authCenter.register.passkeyCreated") }}
          </span>
          <button
            v-else
            type="button"
            class="btn btn-outline border-base-300 btn-sm shrink-0"
            :disabled="busy || passkeyBusy || avatarBusy"
            @click="createPasskey"
          >
            <span
              v-if="passkeyBusy"
              class="loading loading-spinner loading-xs"
              aria-hidden="true"
            ></span>
            <span>{{ t("authCenter.register.passkeyCreate") }}</span>
          </button>
        </div>

        <button
          type="submit"
          class="btn btn-primary w-full"
          :disabled="busy || passkeyBusy || avatarBusy"
        >
          <span
            v-if="busy"
            class="loading loading-spinner loading-sm"
            aria-hidden="true"
          ></span>
          <span>{{ t("authCenter.register.finish") }}</span>
        </button>

        <button
          type="button"
          class="btn btn-ghost w-full"
          :disabled="busy || passkeyBusy || avatarBusy"
          @click="finishSignIn"
        >
          {{ t("authCenter.register.skipProfile") }}
        </button>
      </form>
    </template>
  </div>
</template>

<script setup>
import {
  browserSupportsWebAuthn,
  startRegistration,
} from "@simplewebauthn/browser";
import { computed, onBeforeUnmount, ref } from "vue";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  evaluatePasswordStrength,
} from "../../../shared/password.js";
import {
  USERNAME_INPUT_PATTERN,
  normalizeUsername,
} from "../../../shared/users.js";
import EditableAvatar from "@/features/auth/components/EditableAvatar.vue";
import OtpInput from "@/ui/controls/OtpInput.vue";
import PasswordStrengthMeter from "@/ui/controls/PasswordStrengthMeter.vue";
import { useLocale } from "@/i18n";
import { authRequest, mapAuthErrorKey } from "../api.js";
import ThirdPartyProviders from "../components/ThirdPartyProviders.vue";
import { useAuthAvatar } from "../composables/useAuthAvatar.js";

const props = defineProps({
  bootstrap: { type: Object, default: null },
  flow: { type: Object, required: true },
  legalLinks: {
    type: Object,
    default: () => ({ privacy: "/privacy", terms: "/terms" }),
  },
});
const emit = defineEmits(["refresh-outbox", "refresh-bootstrap"]);

const { t, locale } = useLocale();

const step = ref("form");
const showingAllProviders = ref(false);
const email = ref("");
const password = ref("");
const confirmPassword = ref("");
const nickname = ref("");
const username = ref("");
const code = ref("");
const showPassword = ref(false);
const busy = ref(false);
const passkeyBusy = ref(false);
const passkeyCreated = ref(false);
const errorCode = ref("");
const errorReason = ref("");
const cooldown = ref(0);
let cooldownTimer = null;

const {
  previewUrl: avatarPreviewUrl,
  busy: avatarBusy,
  upload: onAvatarUpload,
  remove: onAvatarRemove,
} = useAuthAvatar({
  onError(code, reason) {
    errorCode.value = code;
    errorReason.value = reason;
  },
});

const passwordInputEl = ref(null);
const confirmInputEl = ref(null);
const usernameInputEl = ref(null);

const passkeySupported = browserSupportsWebAuthn();
const avatarUploadAvailable = computed(() =>
  Boolean(props.bootstrap?.avatarUploadAvailable),
);
const emailQuotaPaused = computed(() =>
  Boolean(props.bootstrap?.emailQuotaPaused),
);
const emailConfigured = computed(() =>
  Boolean(
    props.bootstrap?.emailDeliveryAvailable ||
    props.bootstrap?.emailQuotaPaused,
  ),
);
const emailDisabled = computed(
  () => emailQuotaPaused.value || !emailConfigured.value,
);
const errorMessage = computed(() =>
  errorCode.value ? t(mapAuthErrorKey(errorCode.value, errorReason.value)) : "",
);

const visibleSteps = [
  { id: "form", labelKey: "authCenter.register.stepAccount" },
  { id: "verify", labelKey: "authCenter.register.stepVerify" },
  { id: "profile", labelKey: "authCenter.register.stepProfile" },
];

const activeStepIndex = computed(() =>
  Math.max(
    0,
    visibleSteps.findIndex((item) => item.id === step.value),
  ),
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
  evaluatePasswordStrength(password.value, {
    email: email.value,
    username: username.value,
  }),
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
  confirmPassword.value && confirmPassword.value !== password.value
    ? t("common.password.mismatch")
    : t("common.password.hintLength", {
        min: PASSWORD_MIN_LENGTH,
        max: PASSWORD_MAX_LENGTH,
      }),
);

const usernameIssue = computed(() => {
  const value = username.value.trim();
  if (!value) return "length";
  const check = normalizeUsername(value, {
    isOwner: props.bootstrap?.session?.role === "owner",
  });
  return check.ok ? null : check.reason;
});

const usernameHint = computed(() => {
  if (usernameIssue.value === "length")
    return t("authCenter.complete.usernameLengthHint");
  if (usernameIssue.value === "unavailable")
    return t("authCenter.errors.invalidUsername");
  return t("authCenter.complete.usernameHint");
});

function syncPasswordValidity() {
  const reason = password.value ? passwordStrength.value.reason : null;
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
    confirmPassword.value && confirmPassword.value !== password.value
      ? t("common.password.mismatch")
      : "",
  );
}

function syncUsernameValidity() {
  usernameInputEl.value?.setCustomValidity(
    usernameIssue.value === "unavailable" ? usernameHint.value : "",
  );
}

function onUsernameInput() {
  syncUsernameValidity();
  syncPasswordValidity();
}

function startCooldown(seconds = 60) {
  clearInterval(cooldownTimer);
  cooldown.value = seconds;
  cooldownTimer = window.setInterval(() => {
    cooldown.value = Math.max(0, cooldown.value - 1);
    if (cooldown.value === 0) clearInterval(cooldownTimer);
  }, 1000);
}

function backToForm() {
  code.value = "";
  errorCode.value = "";
  errorReason.value = "";
  step.value = "form";
}

async function submitRegister() {
  if (busy.value || emailDisabled.value) return;
  syncUsernameValidity();
  syncPasswordValidity();
  if (
    usernameIssue.value ||
    !passwordStrength.value.valid ||
    confirmPassword.value !== password.value
  )
    return;
  busy.value = true;
  errorCode.value = "";
  errorReason.value = "";
  try {
    await authRequest("/register", {
      method: "POST",
      body: {
        username: username.value,
        email: email.value,
        password: password.value,
        locale: locale.value,
      },
    });
    emit("refresh-outbox");
    code.value = "";
    step.value = "verify";
    startCooldown(60);
  } catch (error) {
    errorCode.value = error.code || "REQUEST_FAILED";
    errorReason.value = error.reason || "";
    if (error.code === "EMAIL_QUOTA_EXCEEDED") emit("refresh-bootstrap");
    if (error.payload?.retryAfter) startCooldown(error.payload.retryAfter);
  } finally {
    busy.value = false;
  }
}

async function submitVerify() {
  if (busy.value || code.value.length !== 6) return;
  busy.value = true;
  errorCode.value = "";
  errorReason.value = "";
  try {
    await authRequest("/register/verify", {
      method: "POST",
      body: { email: email.value, code: code.value },
    });
    emit("refresh-outbox");
    emit("refresh-bootstrap");
    nickname.value = "";
    step.value = "profile";
  } catch (error) {
    errorCode.value = error.code || "OTP_INVALID";
    errorReason.value = error.reason || "";
  } finally {
    busy.value = false;
  }
}

async function resendCode() {
  if (busy.value || cooldown.value > 0 || emailDisabled.value) return;
  busy.value = true;
  errorCode.value = "";
  errorReason.value = "";
  try {
    await authRequest("/register/resend", {
      method: "POST",
      body: { email: email.value, locale: locale.value },
    });
    emit("refresh-outbox");
    startCooldown(60);
  } catch (error) {
    errorCode.value = error.code || "REQUEST_FAILED";
    errorReason.value = error.reason || "";
    if (error.code === "EMAIL_QUOTA_EXCEEDED") emit("refresh-bootstrap");
    if (error.payload?.retryAfter) startCooldown(error.payload.retryAfter);
  } finally {
    busy.value = false;
  }
}

async function createPasskey() {
  if (busy.value || passkeyBusy.value) return;
  passkeyBusy.value = true;
  errorCode.value = "";
  errorReason.value = "";
  try {
    const { challengeId, options } = await authRequest(
      "/passkeys/register/options",
      {
        method: "POST",
        body: {},
      },
    );
    const attestation = await startRegistration({ optionsJSON: options });
    await authRequest("/passkeys/register/verify", {
      method: "POST",
      body: { challengeId, response: attestation },
    });
    passkeyCreated.value = true;
  } catch (error) {
    if (error?.name === "NotAllowedError" || error?.name === "AbortError") {
      errorCode.value = "PASSKEY_CANCELLED";
    } else {
      errorCode.value = error.code || "PASSKEY_VERIFICATION_FAILED";
      errorReason.value = error.reason || "";
    }
  } finally {
    passkeyBusy.value = false;
  }
}

function onAvatarError(code) {
  errorCode.value = code || "";
  errorReason.value = "";
}

async function submitProfile() {
  if (busy.value || passkeyBusy.value || avatarBusy.value) return;
  busy.value = true;
  errorCode.value = "";
  errorReason.value = "";
  let redirected = false;
  try {
    const result = await authRequest("/complete", {
      method: "POST",
      body: {
        nickname: nickname.value,
        challenge: props.flow.challenge,
        returnTo: props.flow.returnTo,
      },
    });
    redirected = true;
    window.location.replace(result.redirectTo);
  } catch (error) {
    errorCode.value = error.code || "REQUEST_FAILED";
    errorReason.value = error.reason || "";
  } finally {
    if (!redirected) busy.value = false;
  }
}

async function finishSignIn() {
  if (busy.value || passkeyBusy.value || avatarBusy.value) return;
  busy.value = true;
  errorCode.value = "";
  errorReason.value = "";
  let redirected = false;
  try {
    const result = await authRequest("/session/continue", {
      method: "POST",
      body: { challenge: props.flow.challenge, returnTo: props.flow.returnTo },
    });
    redirected = true;
    window.location.replace(result.redirectTo);
  } catch (error) {
    errorCode.value = error.code || "REQUEST_FAILED";
    errorReason.value = error.reason || "";
  } finally {
    if (!redirected) busy.value = false;
  }
}

onBeforeUnmount(() => clearInterval(cooldownTimer));
</script>
