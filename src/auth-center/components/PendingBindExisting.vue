<template>
  <section class="space-y-4" :aria-label="t('authCenter.pending.ownership')">
    <IdentityList :items="[providerIdentity]">
      <template #actions>
        <span class="flex shrink-0 items-center gap-1 text-xs opacity-65">
          <i :class="provider.icon" class="text-base" aria-hidden="true"></i>
          {{ t(`authCenter.providers.${provider.id}`) }}
        </span>
      </template>
    </IdentityList>

    <template v-if="showAccountChoices">
      <div v-if="matchingCard" class="space-y-3">
        <div class="space-y-1">
          <h2 class="text-sm font-semibold">
            {{ t("authCenter.pending.matchingAccount") }}
          </h2>
          <p class="text-sm opacity-75">
            {{
              t(
                matchingSession
                  ? "authCenter.pending.matchingAccountSignedIn"
                  : "authCenter.pending.matchingAccountNeedsVerification",
              )
            }}
          </p>
        </div>
        <IdentityList
          :items="[matchingCard]"
          selectable
          :disabled="busy"
          @select="selectMatchingAccount"
        />
      </div>

      <div
        v-if="matchingCard && otherAccounts.length"
        class="divider"
        role="separator"
      ></div>

      <div class="space-y-3">
        <div
          class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm"
        >
          <h2 v-if="otherAccounts.length" class="opacity-75">
            {{
              t(
                matchingCard
                  ? "authCenter.pending.otherSignedInAccounts"
                  : "authCenter.pending.existingQuestion",
              )
            }}
          </h2>
          <button
            type="button"
            class="link link-primary link-hover ms-auto disabled:opacity-60"
            :class="otherAccounts.length ? 'text-end' : 'w-full text-center'"
            :disabled="busy"
            @click="openPassword()"
          >
            {{ t("authCenter.login.useAnotherAccount") }}
          </button>
        </div>
        <IdentityList
          v-if="otherAccounts.length"
          :items="otherAccounts"
          selectable
          :disabled="busy"
          @select="bind('bind-session', { userId: $event.id })"
        />
      </div>
    </template>

    <div v-else class="space-y-3">
      <div
        class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm"
      >
        <h2 class="opacity-75">
          {{ t("authCenter.pending.existingQuestion") }}
        </h2>
        <button
          v-if="hasAccountChoices"
          type="button"
          class="link link-primary link-hover ms-auto text-end disabled:opacity-60"
          :disabled="busy"
          @click="passwordFormOpen = false"
        >
          {{ t("authCenter.pending.backToAccountChoices") }}
        </button>
      </div>

      <form
        class="space-y-3"
        @submit.prevent="bind('bind-password', { identifier, password })"
      >
        <fieldset class="fieldset">
          <legend class="fieldset-legend">
            {{ t("authCenter.login.identifier") }}
          </legend>
          <input
            ref="identifierInput"
            v-model.trim="identifier"
            type="text"
            class="input w-full"
            required
            :placeholder="t('authCenter.login.identifierPlaceholder')"
            autocomplete="username"
            autocapitalize="none"
            spellcheck="false"
            :disabled="busy"
          />
        </fieldset>
        <fieldset class="fieldset">
          <legend class="fieldset-legend">
            {{ t("authCenter.login.password") }}
          </legend>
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
          {{ t("authCenter.pending.verifyAndBind") }}
        </button>
        <button
          v-if="passkeySupported"
          type="button"
          class="btn btn-outline border-base-300 w-full"
          :disabled="busy"
          @click="bindPasskey"
        >
          <i class="ri-key-2-line text-base" aria-hidden="true"></i>
          {{ t("authCenter.pending.bindPasskey") }}
        </button>
      </form>
    </div>

    <div class="divider"></div>

    <button
      type="button"
      class="btn btn-ghost w-full"
      :disabled="busy"
      @click="emit('next')"
    >
      {{ t("authCenter.pending.createNew") }}
    </button>
  </section>
</template>

<script setup>
import {
  browserSupportsWebAuthn,
  startAuthentication,
} from "@simplewebauthn/browser";
import { computed, nextTick, ref } from "vue";
import {
  findAuthProvider,
  PASSWORD_MAX_LENGTH,
} from "../../../shared/auth-providers.js";
import { useLocale } from "@/i18n";
import { authRequest } from "../api.js";
import { useAuthAction } from "../composables/useAuthAction.js";
import IdentityList from "./IdentityList.vue";

const props = defineProps({
  identity: { type: Object, required: true },
  pendingId: { type: String, required: true },
  accounts: { type: Array, required: true },
});
const emit = defineEmits(["next"]);
const { t } = useLocale();
const { busy, run } = useAuthAction();
const provider = computed(() => findAuthProvider(props.identity.provider));
const providerIdentity = computed(() => ({
  id: provider.value.id,
  avatarUrl: props.identity.avatarUrl,
  displayName: props.identity.name,
  subtitle:
    props.identity.login === props.identity.name ? "" : props.identity.login,
}));
const matchingSession = computed(() => {
  if (!props.identity.emailCollision) return null;
  const email = props.identity.email.toLowerCase();
  return (
    props.accounts.find((account) => account.email?.toLowerCase() === email) ??
    null
  );
});
const matchingCard = computed(() => {
  if (!props.identity.emailCollision) return null;
  const email = props.identity.email;
  return (
    matchingSession.value ?? {
      id: email,
      displayName: email,
      icon: "ri-mail-line",
    }
  );
});
const otherAccounts = computed(() =>
  props.accounts.filter((account) => account.id !== matchingSession.value?.id),
);
const hasAccountChoices = computed(() =>
  Boolean(matchingCard.value || otherAccounts.value.length),
);
const passwordFormOpen = ref(false);
const showAccountChoices = computed(
  () => hasAccountChoices.value && !passwordFormOpen.value,
);
const identifierInput = ref(null);
const identifier = ref("");
const password = ref("");
const showPassword = ref(false);
const passkeySupported = browserSupportsWebAuthn();

async function openPassword(email = "") {
  identifier.value = email;
  password.value = "";
  showPassword.value = false;
  passwordFormOpen.value = true;
  await nextTick();
  identifierInput.value?.focus();
}

function selectMatchingAccount(account) {
  if (matchingSession.value) {
    void bind("bind-session", { userId: account.id });
  } else {
    void openPassword(props.identity.email);
  }
}

function request(action, payload) {
  return authRequest(`/pending-oauth/${action}`, {
    method: "POST",
    body: { pendingId: props.pendingId, ...payload },
  });
}

function bind(action, payload) {
  return run(async () => {
    const result = await request(action, payload);
    window.location.replace(result.redirectTo);
  });
}

function bindPasskey() {
  return run(async () => {
    const { challengeId, options } = await request("bind-passkey/options");
    const response = await startAuthentication({ optionsJSON: options });
    const result = await request("bind-passkey/verify", {
      challengeId,
      response,
    });
    window.location.replace(result.redirectTo);
  });
}
</script>
