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
        <button
          type="button"
          class="btn btn-primary w-full"
          @click="dismissDisabledNotice"
        >
          <i class="ri-user-shared-line text-base" aria-hidden="true"></i>
          <span>{{ t("auth.disabledNotice.useAnotherAccount") }}</span>
        </button>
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
        v-if="autoContinuing"
      class="flex items-center gap-2 py-8 text-sm opacity-75"
      role="status"
    >
      <span
        class="loading loading-spinner loading-sm"
        aria-hidden="true"
      ></span>
      <span>{{ t("authCenter.login.redirecting") }}</span>
    </div>

    <div v-else-if="showAccountChooser" class="space-y-3">
      <p class="text-sm opacity-75">
        {{ t("authCenter.login.chooseSubtitle") }}
      </p>

      <AccountList
        :accounts="accounts"
        selectable
        :disabled="busy"
        :loading-id="switchingUserId"
        @select="selectAccount"
      >
        <template #actions="{ item }">
          <Tooltip :text="t('authCenter.login.removeAccount')">
            <button
              type="button"
              class="btn btn-ghost btn-xs btn-square shrink-0"
              :disabled="busy"
              :title="t('authCenter.login.removeAccount')"
              :aria-label="t('authCenter.login.removeAccount')"
              @click="removeAccount(item)"
            >
              <span
                v-if="removingUserId === item.id"
                class="loading loading-spinner loading-xs"
                aria-hidden="true"
              ></span>
              <i
                v-else
                class="ri-logout-box-r-line text-sm opacity-65"
                aria-hidden="true"
              ></i>
            </button>
          </Tooltip>
        </template>
      </AccountList>

      <button
        type="button"
        class="btn btn-outline border-base-300 w-full"
        :disabled="busy"
        @click="enterSignInForm"
      >
        <i class="ri-user-add-line text-base" aria-hidden="true"></i>
        <span>{{ t("authCenter.login.useAnotherAccount") }}</span>
      </button>

      <button
        v-if="accounts.length >= 2"
        type="button"
        class="btn btn-ghost btn-sm w-full"
        :disabled="busy"
        @click="signOutAll"
      >
        <span
          v-if="signingOutAll"
          class="loading loading-spinner loading-xs"
          aria-hidden="true"
        ></span>
        <span>{{ t("authCenter.login.signOutAll") }}</span>
      </button>
    </div>

    <ThirdPartyProviders
      v-else-if="showingAllProviders"
      mode="all"
      :flow="providerFlow"
      :providers="bootstrap?.providers || []"
      :disabled="busy"
      :back-label="t('authCenter.providers.backToLogin')"
      @back="showingAllProviders = false"
    />

    <template v-else>
      <form class="space-y-3" @submit.prevent="submitPassword">
        <fieldset class="fieldset">
          <legend class="fieldset-legend">
            {{ t("authCenter.login.identifier") }}
          </legend>
          <input
            v-model.trim="identifier"
            type="text"
            class="input w-full"
            required
            :placeholder="t('authCenter.login.identifierPlaceholder')"
            autocomplete="username webauthn"
            autocapitalize="none"
            spellcheck="false"
            :disabled="busy"
          />
        </fieldset>

        <fieldset class="fieldset">
          <div class="flex items-center justify-between gap-2">
            <legend class="fieldset-legend">
              {{ t("authCenter.login.password") }}
            </legend>
            <RouterLink
              :to="{ name: 'forgot-password', query: preservedQuery }"
              class="link link-hover mt-2 text-xs opacity-75"
            >
              {{ t("authCenter.login.forgot") }}
            </RouterLink>
          </div>
          <label class="input w-full">
            <input
              v-model="password"
              :type="showPassword ? 'text' : 'password'"
              class="grow"
              required
              :maxlength="PASSWORD_MAX_LENGTH"
              :placeholder="t('authCenter.login.passwordPlaceholder')"
              autocomplete="current-password"
              :disabled="busy"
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
        </fieldset>

        <button type="submit" class="btn btn-primary w-full" :disabled="busy">
          <span
            v-if="submitting"
            class="loading loading-spinner loading-sm"
            aria-hidden="true"
          ></span>
          <i
            v-else
            class="ri-login-circle-line text-base"
            aria-hidden="true"
          ></i>
          <span>{{ t("authCenter.login.submit") }}</span>
        </button>

        <button
          v-if="passkeySupported"
          type="button"
          class="btn btn-outline border-base-300 w-full"
          :disabled="busy"
          @click="signInWithPasskey"
        >
          <span
            v-if="passkeyBusy"
            class="loading loading-spinner loading-sm"
            aria-hidden="true"
          ></span>
          <i v-else class="ri-key-2-line text-base" aria-hidden="true"></i>
          <span>{{ t("authCenter.login.passkey") }}</span>
        </button>
      </form>

      <ThirdPartyProviders
        :flow="providerFlow"
        :providers="bootstrap?.providers || []"
        :disabled="busy"
        @show-all="showingAllProviders = true"
      />

      <button
        v-if="accounts.length"
        type="button"
        class="btn btn-ghost btn-sm w-full"
        :disabled="busy"
        @click="backToAccountChooser"
      >
        <i class="ri-arrow-left-line text-base" aria-hidden="true"></i>
        <span>{{ t("authCenter.login.backToAccounts") }}</span>
      </button>

      <p class="pt-1 text-center text-sm opacity-80">
        {{ t("authCenter.login.noAccount") }}
        <RouterLink
          :to="{ name: 'register', query: preservedQuery }"
          class="link link-primary link-hover font-medium"
        >
          {{ t("authCenter.login.createAccount") }}
        </RouterLink>
      </p>
    </template>
    </template>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch, watchEffect } from "vue";
import { useRouter } from "vue-router";
import { PASSWORD_MAX_LENGTH } from "../../../shared/password.js";
import AccountDisabledNotice from "@/features/auth/components/AccountDisabledNotice.vue";
import AccountList from "@/features/auth/components/AccountList.vue";
import { buildAccountDisabledMailHref } from "@/core/utils/contact-mail";
import { useLocale } from "@/i18n";
import { authRequest, mapAuthErrorKey } from "../api.js";
import ThirdPartyProviders from "../components/ThirdPartyProviders.vue";
import Tooltip from "@/ui/display/Tooltip.vue";

const props = defineProps({
  bootstrap: { type: Object, default: null },
  flow: { type: Object, required: true },
});
const emit = defineEmits([
  "refresh-bootstrap",
  "clear-disabled-notice",
  "title-change",
]);

const router = useRouter();
const { t, date } = useLocale();

const identifier = ref("");
const password = ref("");
const showPassword = ref(false);
const submitting = ref(false);
const passkeyBusy = ref(false);
const switchingUserId = ref("");
const removingUserId = ref("");
const signingOutAll = ref(false);
const navigating = ref(false);
const autoContinuing = ref(false);
const choosingAnother = ref(false);
const showingAllProviders = ref(false);
const errorCode = ref(props.flow.error || "");
const errorReason = ref("");
const disabledNotice = ref(props.bootstrap?.disabledNotice || null);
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

watch(
  () => props.bootstrap?.disabledNotice,
  (notice) => {
    if (notice) disabledNotice.value = notice;
  },
);

let webAuthnModule = null;
const loadWebAuthn = () => {
  webAuthnModule ??= import("@simplewebauthn/browser");
  return webAuthnModule;
};
const cancelWebAuthnCeremony = () => {
  if (!webAuthnModule) return;
  void webAuthnModule.then((mod) => mod.WebAuthnAbortService.cancelCeremony());
};

const passkeySupported =
  typeof window !== "undefined" &&
  typeof window.PublicKeyCredential === "function";
const existingSession = computed(() => props.bootstrap?.session || null);
const accounts = computed(() => {
  if (Array.isArray(props.bootstrap?.accounts)) {
    return props.bootstrap.accounts;
  }
  return existingSession.value
    ? [{ ...existingSession.value, current: true }]
    : [];
});
const showAccountChooser = computed(
  () => accounts.value.length > 0 && !choosingAnother.value,
);
const busy = computed(
  () =>
    navigating.value ||
    submitting.value ||
    passkeyBusy.value ||
    Boolean(switchingUserId.value) ||
    Boolean(removingUserId.value) ||
    signingOutAll.value,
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

const providerFlow = computed(() =>
  choosingAnother.value && accounts.value.length > 0
    ? { ...props.flow, switchAccount: true }
    : props.flow,
);

watchEffect(() => {
  if (disabledNotice.value) {
    emit("title-change", "auth.disabledNotice.title");
  } else if (showAccountChooser.value && !autoContinuing.value) {
    emit("title-change", "authCenter.login.chooseTitle");
  } else {
    emit("title-change", "");
  }
});

function setDisabledNoticeFromError(error) {
  if (error?.code !== "ACCOUNT_DISABLED") return false;
  disabledNotice.value = {
    disabledAt: error.payload?.disabledAt ?? null,
    disabledUntil: error.payload?.disabledUntil ?? null,
    disabledReason: error.payload?.disabledReason || "",
    account: error.payload?.account ?? null,
  };
  password.value = "";
  errorCode.value = "";
  errorReason.value = "";
  return true;
}

function dismissDisabledNotice() {
  disabledNotice.value = null;
  errorCode.value = "";
  errorReason.value = "";
  emit("clear-disabled-notice");
  if (!showAccountChooser.value) {
    void armConditionalUi();
  }
}

function enterSignInForm() {
  if (busy.value) return;
  choosingAnother.value = true;
  errorCode.value = "";
  errorReason.value = "";
  void armConditionalUi();
}

function backToAccountChooser() {
  if (busy.value) return;
  cancelWebAuthnCeremony();
  choosingAnother.value = false;
  showingAllProviders.value = false;
  errorCode.value = "";
  errorReason.value = "";
}

async function selectAccount(account) {
  if (busy.value || !account) return;
  switchingUserId.value = account.id;
  errorCode.value = "";
  errorReason.value = "";
  cancelWebAuthnCeremony();
  try {
    if (account.current) {
      if (account.needsOnboarding && account.canCompleteOnboarding) {
        await router.replace({ name: "complete", query: preservedQuery.value });
        return;
      }
      const result = await authRequest("/session/continue", {
        method: "POST",
        body: {
          challenge: props.flow.challenge,
          returnTo: props.flow.returnTo,
        },
      });
      navigating.value = true;
      window.location.replace(result.redirectTo);
      return;
    }

    const result = await authRequest("/session/switch", {
      method: "POST",
      body: {
        userId: account.id,
        challenge: props.flow.challenge,
        returnTo: props.flow.returnTo,
      },
    });
    navigating.value = true;
    window.location.replace(result.redirectTo);
  } catch (error) {
    autoContinuing.value = false;
    if (!setDisabledNoticeFromError(error)) {
      errorCode.value = error.code || "REQUEST_FAILED";
      errorReason.value = error.reason || "";
    }
    if (error.code === "LOGIN_REQUIRED" || error.code === "ACCOUNT_DISABLED") {
      emit("refresh-bootstrap");
    }
  } finally {
    if (!navigating.value) switchingUserId.value = "";
  }
}

async function removeAccount(account) {
  if (busy.value || !account) return;
  removingUserId.value = account.id;
  errorCode.value = "";
  errorReason.value = "";
  try {
    await authRequest("/session/remove", {
      method: "POST",
      body: { userId: account.id },
    });
    emit("refresh-bootstrap");
  } catch (error) {
    errorCode.value = error.code || "REQUEST_FAILED";
    errorReason.value = error.reason || "";
  } finally {
    removingUserId.value = "";
  }
}

async function signOutAll() {
  if (busy.value) return;
  signingOutAll.value = true;
  errorCode.value = "";
  errorReason.value = "";
  try {
    await authRequest("/session/logout-all", {
      method: "POST",
      body: {},
    });
    choosingAnother.value = false;
    emit("refresh-bootstrap");
  } catch (error) {
    errorCode.value = error.code || "REQUEST_FAILED";
    errorReason.value = error.reason || "";
  } finally {
    signingOutAll.value = false;
  }
}

async function submitPassword() {
  if (busy.value) return;
  submitting.value = true;
  errorCode.value = "";
  errorReason.value = "";
  cancelWebAuthnCeremony();
  try {
    const result = await authRequest("/login", {
      method: "POST",
      body: {
        identifier: identifier.value,
        password: password.value,
        challenge: props.flow.challenge,
        returnTo: props.flow.returnTo,
      },
    });
    navigating.value = true;
    window.location.replace(result.redirectTo);
  } catch (error) {
    if (!setDisabledNoticeFromError(error)) {
      errorCode.value = error.code || "INVALID_CREDENTIALS";
      errorReason.value = error.reason || "";
    }
  } finally {
    if (!navigating.value) submitting.value = false;
  }
}

async function signInWithPasskey() {
  if (busy.value) return;
  if (!passkeySupported) {
    errorCode.value = "PASSKEY_UNSUPPORTED";
    return;
  }
  passkeyBusy.value = true;
  errorCode.value = "";
  errorReason.value = "";
  cancelWebAuthnCeremony();
  try {
    const [{ startAuthentication }, { challengeId, options }] =
      await Promise.all([
        loadWebAuthn(),
        authRequest("/passkeys/login/options", {
          method: "POST",
          body: { identifier: identifier.value || "" },
        }),
      ]);
    const assertion = await startAuthentication({ optionsJSON: options });
    const result = await authRequest("/passkeys/login/verify", {
      method: "POST",
      body: {
        challengeId,
        response: assertion,
        challenge: props.flow.challenge,
        returnTo: props.flow.returnTo,
      },
    });
    navigating.value = true;
    window.location.replace(result.redirectTo);
  } catch (error) {
    if (error?.name === "NotAllowedError" || error?.name === "AbortError") {
      errorCode.value = "PASSKEY_CANCELLED";
    } else if (!setDisabledNoticeFromError(error)) {
      errorCode.value = error.code || "PASSKEY_VERIFICATION_FAILED";
      errorReason.value = error.reason || "";
    }
  } finally {
    if (!navigating.value) passkeyBusy.value = false;
  }
}

async function armConditionalUi() {
  if (!passkeySupported || showAccountChooser.value || navigating.value) return;
  try {
    if (
      typeof window.PublicKeyCredential?.isConditionalMediationAvailable !==
        "function" ||
      !(await window.PublicKeyCredential.isConditionalMediationAvailable())
    ) {
      return;
    }
    const [{ browserSupportsWebAuthnAutofill, startAuthentication }, { challengeId, options }] =
      await Promise.all([
        loadWebAuthn(),
        authRequest("/passkeys/login/options", {
          method: "POST",
          body: {},
        }),
      ]);
    if (!(await browserSupportsWebAuthnAutofill())) return;
    const assertion = await startAuthentication({
      optionsJSON: options,
      useBrowserAutofill: true,
    });
    if (navigating.value) return;
    passkeyBusy.value = true;
    const result = await authRequest("/passkeys/login/verify", {
      method: "POST",
      body: {
        challengeId,
        response: assertion,
        challenge: props.flow.challenge,
        returnTo: props.flow.returnTo,
      },
    });
    navigating.value = true;
    window.location.replace(result.redirectTo);
  } catch (error) {
    setDisabledNoticeFromError(error);
  } finally {
    if (!navigating.value) passkeyBusy.value = false;
  }
}

onMounted(() => {
  if (disabledNotice.value) return;
  if (
    existingSession.value &&
    accounts.value.length === 1 &&
    !props.flow.switchAccount &&
    !props.flow.error
  ) {
    if (
      existingSession.value.needsOnboarding &&
      existingSession.value.canCompleteOnboarding
    ) {
      void router.replace({ name: "complete", query: preservedQuery.value });
      return;
    }
    if (props.flow.challenge) {
      autoContinuing.value = true;
      void selectAccount(existingSession.value);
      return;
    }
  }
  if (!showAccountChooser.value) {
    void armConditionalUi();
  }
});

onBeforeUnmount(() => {
  emit("title-change", "");
  cancelWebAuthnCeremony();
});
</script>
