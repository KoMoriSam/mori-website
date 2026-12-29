<template>
  <section
    id="security-password"
    class="space-y-2 sm:space-y-3"
    :aria-label="t('account.security.passwordTitle')"
  >
    <h2
      class="text-base min-h-8 leading-8 font-semibold sm:text-lg sm:min-h-9 sm:leading-9"
    >
      {{ t("account.security.passwordTitle") }}
    </h2>

    <ul class="list rounded-box border border-base-300 bg-base-100">
      <li
        class="list-row items-center max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:justify-between"
      >
        <div class="list-col-grow min-w-40 flex-1">
          <div class="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <span class="text-sm font-semibold">
              {{ t("account.security.passwordSignInLabel") }}
            </span>
            <span
              class="badge badge-soft badge-sm"
              :class="security.hasPassword ? 'badge-success' : 'badge-ghost'"
            >
              {{
                t(
                  security.hasPassword
                    ? "account.security.configured"
                    : "account.security.notConfigured",
                )
              }}
            </span>
          </div>
          <div
            v-if="security.hasPassword && security.passwordUpdatedAt"
            class="mt-0.5 text-xs tabular-nums opacity-65"
          >
            <span class="md:hidden">{{
              t("account.security.passwordUpdatedAt", {
                date: formatDate(security.passwordUpdatedAt, "short"),
              })
            }}</span>
            <span class="hidden md:inline">{{
              t("account.security.passwordUpdatedAt", {
                date: formatDate(security.passwordUpdatedAt, "medium"),
              })
            }}</span>
          </div>
          <div
            v-else-if="passwordPrerequisiteText"
            class="mt-0.5 text-xs opacity-65"
          >
            {{ passwordPrerequisiteText }}
          </div>
        </div>
        <button
          type="button"
          class="btn btn-sm shrink-0 max-sm:ms-auto"
          :class="
            security.hasPassword ? 'btn-outline border-base-300' : 'btn-primary'
          "
          :disabled="busy"
          @click="openModal"
        >
          {{
            t(
              security.hasPassword
                ? "account.security.changePassword"
                : "account.security.setPassword",
            )
          }}
        </button>
      </li>
    </ul>

    <Modal
      :visible="modalOpen"
      :title="
        t(
          security.hasPassword
            ? 'account.security.changePassword'
            : 'account.security.setPassword',
        )
      "
      button-mode="close"
      panel-class="max-w-md"
      @close="closeModal"
    >
      <template #description>
        <form :id="formId" class="space-y-4" @submit.prevent="submit">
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

          <fieldset class="fieldset">
            <legend class="fieldset-legend">
              {{ t("account.security.newPassword") }}
            </legend>
            <label class="input validator w-full">
              <input
                ref="newPasswordInputEl"
                v-model="newPassword"
                :type="showPassword ? 'text' : 'password'"
                class="grow"
                required
                :minlength="PASSWORD_MIN_LENGTH"
                :maxlength="PASSWORD_MAX_LENGTH"
                :placeholder="t('account.security.newPasswordPlaceholder')"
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
                      ? 'account.security.hidePassword'
                      : 'account.security.showPassword',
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
              :password="newPassword"
              :email="security.email || ''"
              :username="user?.username || ''"
              :nickname="user?.nickname || ''"
              :login="user?.login || ''"
            />
          </fieldset>

          <fieldset class="fieldset">
            <legend class="fieldset-legend">
              {{ t("account.security.confirmPassword") }}
            </legend>
            <input
              ref="confirmInputEl"
              v-model="confirmPassword"
              :type="showPassword ? 'text' : 'password'"
              required
              :minlength="PASSWORD_MIN_LENGTH"
              :maxlength="PASSWORD_MAX_LENGTH"
              class="input validator w-full"
              :placeholder="t('account.security.confirmPasswordPlaceholder')"
              autocomplete="new-password"
              :disabled="busy"
              @input="syncConfirmValidity"
            />
            <p class="validator-hint hidden">{{ confirmHint }}</p>
          </fieldset>
        </form>
      </template>

      <template #actions>
        <button type="button" class="btn" :disabled="busy" @click="closeModal">
          {{ t("common.modal.cancel") }}
        </button>
        <button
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
          {{ t("account.save") }}
        </button>
      </template>
    </Modal>
  </section>
</template>

<script setup>
import { computed, nextTick, ref, useId } from "vue";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  evaluatePasswordStrength,
} from "../../../../shared/password.js";
import PasswordStrengthMeter from "@/ui/controls/PasswordStrengthMeter.vue";
import Modal from "@/ui/overlay/Modal.vue";
import { useLocale } from "@/i18n";

const props = defineProps({
  user: { type: Object, default: null },
  security: { type: Object, required: true },
  busy: Boolean,
  onSavePassword: { type: Function, required: true },
});

const emit = defineEmits(["verify-email"]);
const { t, date: formatLocaleDate } = useLocale();
const formId = `account-password-${useId()}`;

const modalOpen = ref(false);
const currentPassword = ref("");
const newPassword = ref("");
const confirmPassword = ref("");
const showPassword = ref(false);
const newPasswordInputEl = ref(null);
const confirmInputEl = ref(null);

const formatDate = (value, dateStyle = "medium") =>
  formatLocaleDate(value, { dateStyle });

const passwordPrerequisiteText = computed(() => {
  if (props.security.hasPassword) return "";
  if (!props.security.email) return t("account.security.passwordNeedsEmail");
  if (!props.security.emailVerifiedAt) {
    return t("account.security.passwordNeedsVerifiedEmail");
  }
  return "";
});

const passwordStrength = computed(() =>
  evaluatePasswordStrength(newPassword.value, {
    email: props.security.email || "",
    username: props.user?.username || "",
    nickname: props.user?.nickname || "",
    login: props.user?.login || "",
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
  confirmPassword.value && confirmPassword.value !== newPassword.value
    ? t("common.password.mismatch")
    : t("common.password.hintLength", {
        min: PASSWORD_MIN_LENGTH,
        max: PASSWORD_MAX_LENGTH,
      }),
);

function syncPasswordValidity() {
  const reason = newPassword.value ? passwordStrength.value.reason : null;
  newPasswordInputEl.value?.setCustomValidity(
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

function openModal() {
  if (!props.security.email || !props.security.emailVerifiedAt) {
    emit("verify-email");
    return;
  }
  currentPassword.value = "";
  newPassword.value = "";
  confirmPassword.value = "";
  showPassword.value = false;
  newPasswordInputEl.value?.setCustomValidity("");
  confirmInputEl.value?.setCustomValidity("");
  modalOpen.value = true;
}

defineExpose({ openModal });

function closeModal() {
  if (!props.busy) modalOpen.value = false;
}

async function submit() {
  syncPasswordValidity();
  if (
    !passwordStrength.value.valid ||
    confirmPassword.value !== newPassword.value
  )
    return;
  const result = await props.onSavePassword({
    currentPassword: currentPassword.value,
    newPassword: newPassword.value,
  });
  if (result?.ok || result?.needsVerifiedEmail) modalOpen.value = false;
  if (result?.needsVerifiedEmail) {
    await nextTick();
    emit("verify-email");
  }
}
</script>
