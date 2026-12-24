<template>
  <div class="space-y-4">
    <ul v-if="pending" class="steps w-full text-sm">
      <li
        v-for="(label, index) in stepLabels"
        :key="label"
        class="step"
        :class="{ 'step-primary': index + 1 <= step }"
        :aria-current="index + 1 === step ? 'step' : undefined"
      >
        {{ t(label) }}
      </li>
    </ul>

    <template v-if="profileSaved">
      <div v-if="needsEmail" role="status" class="alert alert-info alert-soft">
        <i class="ri-mail-check-line text-lg" aria-hidden="true"></i>
        <p>{{ t("authCenter.complete.recommendEmail") }}</p>
      </div>
      <button
        type="button"
        class="btn btn-primary w-full"
        :disabled="busy"
        @click="continueTo(flow.returnTo)"
      >
        {{ t("authCenter.complete.continueToSite") }}
      </button>
      <button
        v-if="needsEmail && bootstrap.emailDeliveryAvailable"
        type="button"
        class="btn btn-outline w-full"
        :disabled="busy"
        @click="continueTo('/account/security?verifyEmail=1')"
      >
        {{ t("authCenter.pending.emailStep") }}
      </button>
    </template>

    <PendingBindExisting
      v-else-if="pending && step === 1"
      :identity="pending"
      :pending-id="flow.pending"
      :accounts="bootstrap.accounts"
      :contact-email="bootstrap.contactEmail"
      @next="step = 2"
    />

    <PendingEmailStep
      v-else-if="pending && step === 2"
      :identity="pending"
      :pending-id="flow.pending"
      :available="bootstrap.emailDeliveryAvailable"
      :quota-paused="bootstrap.emailQuotaPaused"
      @next="selectEmail"
      @refresh-outbox="emit('refresh-outbox')"
      @refresh-bootstrap="emit('refresh-bootstrap')"
    />

    <template v-else-if="pending || (!flow.pending && session)">
      <form class="space-y-4" @submit.prevent="submit">
        <div class="flex justify-center">
          <EditableAvatar
            :src="avatarPreview"
            :name="nickname || username || current.name || current.displayName"
            :can-upload="bootstrap.avatarUploadAvailable"
            :disabled="busy || avatarBusy"
            @upload="pending ? stageAvatar($event) : uploadLegacyAvatar($event)"
            @remove="pending ? clearAvatar() : removeLegacyAvatar()"
            @invalid-file="showError"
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
              :disabled="busy || created"
              @input="syncPasswordValidity"
            />
            <span class="badge badge-ghost badge-xs">{{
              t("authCenter.optional")
            }}</span>
          </label>
        </fieldset>

        <fieldset class="fieldset">
          <legend class="fieldset-legend">
            {{ t("authCenter.complete.username") }}
          </legend>
          <label class="input validator w-full">
            <span class="label">
              <i class="ri-at-line" aria-hidden="true"></i>
            </span>
            <input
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
              :disabled="busy || created"
              @input="syncPasswordValidity"
            />
            <span class="badge badge-soft badge-primary badge-xs">{{
              t("authCenter.required")
            }}</span>
          </label>
          <p class="validator-hint hidden">
            {{ t("authCenter.complete.usernameHint") }}
          </p>
        </fieldset>

        <fieldset
          v-if="pending && emailSelection.address && !created"
          class="fieldset"
        >
          <legend class="fieldset-legend">
            {{ t("authCenter.complete.password") }}
          </legend>
          <label class="input validator w-full">
            <input
              ref="passwordInputEl"
              v-model="password"
              :type="showPassword ? 'text' : 'password'"
              class="grow"
              :minlength="PASSWORD_MIN_LENGTH"
              :maxlength="PASSWORD_MAX_LENGTH"
              :placeholder="t('authCenter.complete.passwordPlaceholder')"
              autocomplete="new-password"
              :disabled="busy"
              @input="syncPasswordValidity"
            />
            <button
              v-if="password"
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
            <span class="badge badge-ghost badge-xs">{{
              t("authCenter.optional")
            }}</span>
          </label>
          <p class="validator-hint hidden">{{ passwordHint }}</p>
          <PasswordStrengthMeter
            v-if="password"
            :password="password"
            :email="emailSelection.address"
            :username="username"
            :nickname="nickname"
            :login="pending.login || ''"
          />
        </fieldset>

        <button
          type="submit"
          class="btn btn-primary w-full"
          :disabled="busy || avatarBusy"
        >
          <span
            v-if="busy"
            class="loading loading-spinner loading-sm"
            aria-hidden="true"
          ></span>
          {{ t("authCenter.complete.saveAndContinue") }}
        </button>

        <i18n-t
          v-if="pending && !created"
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
      <RouterLink
        v-if="!pending"
        :to="loginRoute"
        class="link link-hover block text-center text-sm"
      >
        {{ t("authCenter.login.switchAccount") }}
      </RouterLink>
    </template>

    <template v-else>
      <p class="alert alert-info alert-soft">
        {{
          t(
            flow.pending
              ? "authCenter.errors.pendingExpired"
              : "authCenter.errors.sessionExpired",
          )
        }}
      </p>
      <RouterLink :to="loginRoute" class="btn btn-primary w-full">{{
        t("authCenter.forgot.backToLogin")
      }}</RouterLink>
    </template>

    <template v-if="pending && !profileSaved && !created">
      <div v-if="step === 1" class="pt-1 text-center text-sm opacity-75">
        <RouterLink :to="loginRoute" class="link link-hover">
          <i class="ri-arrow-left-line" aria-hidden="true"></i>
          <span>{{ t("authCenter.forgot.backToLogin") }}</span>
        </RouterLink>
      </div>
      <template v-else>
        <div class="divider"></div>
        <div class="flex items-center justify-between gap-2">
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            :disabled="busy"
            @click="step -= 1"
          >
            <i class="ri-arrow-left-line text-base" aria-hidden="true"></i>
            <span>{{ t("authCenter.pending.prevStep") }}</span>
          </button>
          <RouterLink
            :to="loginRoute"
            class="link link-hover text-sm opacity-75"
          >
            {{ t("authCenter.forgot.backToLogin") }}
          </RouterLink>
        </div>
      </template>
    </template>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  evaluatePasswordStrength,
} from "../../../shared/password.js";
import { USERNAME_INPUT_PATTERN } from "../../../shared/users.js";
import EditableAvatar from "@/features/auth/components/EditableAvatar.vue";
import PasswordStrengthMeter from "@/ui/controls/PasswordStrengthMeter.vue";
import { useLocale } from "@/i18n";
import { authRequest, deleteAuthAvatar, uploadAuthAvatar } from "../api.js";
import PendingBindExisting from "../components/PendingBindExisting.vue";
import PendingEmailStep from "../components/PendingEmailStep.vue";
import { useAuthAction } from "../composables/useAuthAction.js";
import { useAuthAvatar } from "../composables/useAuthAvatar.js";

const props = defineProps({
  bootstrap: { type: Object, required: true },
  flow: { type: Object, required: true },
  legalLinks: {
    type: Object,
    default: () => ({ privacy: "/privacy", terms: "/terms" }),
  },
});
const emit = defineEmits(["refresh-outbox", "refresh-bootstrap"]);
const { t } = useLocale();
const route = useRoute();
const router = useRouter();
const { busy, run, showError } = useAuthAction();
const pending = computed(() => props.bootstrap.pendingOAuth);
const session = computed(() => props.bootstrap.session);
const current = computed(() => pending.value || session.value);
const loginRoute = computed(() => ({
  name: "login",
  query: {
    ...(props.flow.challenge && { challenge: props.flow.challenge }),
    ...(props.flow.returnTo &&
      props.flow.returnTo !== "/" && { return: props.flow.returnTo }),
    switch: "1",
  },
}));
const stepLabels = [
  "authCenter.pending.ownership",
  "authCenter.pending.emailStep",
  "authCenter.register.stepProfile",
];
const step = ref(1);
const emailSelection = ref({ choice: "skip", address: "" });
const profileSaved = ref(
  route.query.saved === "1" && Boolean(session.value?.username),
);
const needsEmail = computed(() =>
  pending.value ? !emailSelection.value.address : !session.value?.emailVerified,
);
const username = ref(current.value?.suggestedUsername || "");
const nickname = ref(current.value?.nickname || "");
const password = ref("");
const showPassword = ref(false);
const passwordInputEl = ref(null);
const created = ref(false);
const avatarFile = ref(null);
const localPreview = ref("");
const clearImportedAvatar = ref(false);

const passwordStrength = computed(() =>
  evaluatePasswordStrength(password.value, {
    email: emailSelection.value.address,
    username: username.value,
    nickname: nickname.value,
    login: pending.value?.login || "",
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
}
const {
  previewUrl: legacyAvatar,
  busy: avatarBusy,
  upload: uploadLegacyAvatar,
  remove: removeLegacyAvatar,
} = useAuthAvatar({
  initialUrl: session.value?.avatarUrl,
  onError: (code, reason) => {
    if (code) showError(code, reason);
  },
});
const avatarPreview = computed(() =>
  pending.value
    ? localPreview.value ||
      (clearImportedAvatar.value ? "" : pending.value.avatarUrl)
    : legacyAvatar.value,
);

function selectEmail(selection) {
  if (emailSelection.value.address !== selection.address) {
    password.value = "";
    showPassword.value = false;
  }
  emailSelection.value = selection;
  step.value = 3;
}

function revokePreview() {
  if (localPreview.value) URL.revokeObjectURL(localPreview.value);
}

function stageAvatar({ blob, name, done }) {
  revokePreview();
  avatarFile.value = { blob, name };
  localPreview.value = URL.createObjectURL(blob);
  done();
}

function clearAvatar() {
  const clear = () => {
    revokePreview();
    localPreview.value = "";
    avatarFile.value = null;
    clearImportedAvatar.value = true;
  };
  if (!created.value) {
    clear();
    return;
  }
  return run(async () => {
    await deleteAuthAvatar();
    clear();
  });
}

async function showSavedProfile() {
  profileSaved.value = true;
  const query = { ...route.query, saved: "1" };
  delete query.pending;
  await router.replace({ query });
}

async function redirectWithSession(returnTo) {
  const { redirectTo } = await authRequest("/session/continue", {
    method: "POST",
    body: { challenge: props.flow.challenge, returnTo },
  });
  window.location.replace(redirectTo);
}

function continueTo(returnTo) {
  return run(() => redirectWithSession(returnTo));
}

function submit() {
  if (
    pending.value &&
    emailSelection.value.address &&
    !created.value &&
    password.value
  ) {
    syncPasswordValidity();
    if (!passwordStrength.value.valid) return;
  }
  return run(
    async () => {
      const { challenge, returnTo } = props.flow;
      if (!pending.value) {
        const { redirectTo } = await authRequest("/complete", {
          method: "POST",
          body: {
            username: username.value,
            nickname: nickname.value,
            challenge,
            returnTo,
            issueGrant: !needsEmail.value,
          },
        });
        if (redirectTo) {
          window.location.replace(redirectTo);
        } else {
          await showSavedProfile();
        }
        return;
      }
      if (!created.value) {
        const { redirectTo } = await authRequest("/pending-oauth/create", {
          method: "POST",
          body: {
            pendingId: props.flow.pending,
            username: username.value,
            nickname: nickname.value,
            emailChoice: emailSelection.value.choice,
            email: emailSelection.value.address,
            ...(emailSelection.value.address && { password: password.value }),
            clearImportedAvatar: clearImportedAvatar.value,
            issueGrant: !avatarFile.value && !needsEmail.value,
          },
        });
        if (redirectTo) {
          window.location.replace(redirectTo);
          return;
        }
        created.value = true;
      }
      if (avatarFile.value) {
        await uploadAuthAvatar(avatarFile.value.blob, avatarFile.value.name);
        avatarFile.value = null;
      }
      if (needsEmail.value) {
        await showSavedProfile();
      } else {
        await redirectWithSession(returnTo);
      }
    },
    (error) => {
      if (!created.value && error.code === "EMAIL_TAKEN") {
        emit("refresh-bootstrap");
        step.value = 2;
      }
    },
  );
}

onBeforeUnmount(revokePreview);
</script>
