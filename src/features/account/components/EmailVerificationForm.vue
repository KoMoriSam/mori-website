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
            <span
              class="max-w-full truncate text-sm"
              :class="security.email ? 'font-mono font-medium' : 'opacity-65'"
            >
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

          <div
            v-if="hasDistinctPendingEmail"
            class="mt-1 flex flex-wrap items-center gap-1.5 text-sm"
          >
            <span class="max-w-full truncate text-info font-mono font-medium">
              {{ security.pendingEmail }}
            </span>
            <span class="badge badge-soft badge-info badge-sm">
              {{ t("account.security.pendingEmailBadge") }}
            </span>
            <button
              type="button"
              class="btn btn-ghost btn-xs"
              :disabled="busy"
              @click="onCancelChange"
            >
              {{ t("common.modal.cancel") }}
            </button>
          </div>
        </div>

        <div
          class="flex shrink-0 flex-wrap items-center gap-1.5 sm:gap-2 max-sm:ms-auto"
        >
          <button
            v-if="hasActiveCode"
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="busy"
            @click="modalRef?.openVerify()"
          >
            {{ t("account.security.enterCode") }}
          </button>
          <button
            v-else-if="security.email && !security.emailVerifiedAt"
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="busy || emailDisabled"
            :title="emailDisabledReason"
            @click="requestCurrentVerification"
          >
            <span
              v-if="sendingCurrent"
              class="loading loading-spinner loading-xs"
              aria-hidden="true"
            ></span>
            {{ t("account.security.verifyEmail") }}
          </button>
          <button
            type="button"
            class="btn btn-outline border-base-300 btn-sm"
            :disabled="busy || emailDisabled"
            :title="emailDisabledReason"
            @click="modalRef?.openForm()"
          >
            {{
              t(
                security.email || security.pendingEmail
                  ? "account.security.changeEmail"
                  : "account.security.setEmail",
              )
            }}
          </button>
        </div>
      </li>
    </ul>

    <EmailVerificationModal
      ref="modalRef"
      :security="security"
      :busy="busy"
      :on-send-verify="onSendVerify"
      :on-confirm-verify="onConfirmVerify"
      :on-change-email="onChangeEmail"
    />
  </section>
</template>

<script setup>
import { computed, ref } from "vue";
import EmailVerificationModal from "@/features/account/components/EmailVerificationModal.vue";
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
const modalRef = ref(null);
const sendingCurrent = ref(false);

const emailDisabled = computed(() => !props.security.emailDeliveryAvailable);
const emailDisabledReason = computed(() => {
  if (props.security.emailQuotaPaused)
    return t("account.errors.emailQuotaExceeded");
  if (!props.security.emailDeliveryAvailable)
    return t("account.errors.emailDeliveryUnavailable");
  return undefined;
});

const hasDistinctPendingEmail = computed(() =>
  Boolean(
    props.security.pendingEmail &&
    (!props.security.email ||
      props.security.pendingEmail.toLowerCase() !==
        props.security.email.toLowerCase()),
  ),
);

const hasActiveCode = computed(() =>
  Boolean(
    props.security.pendingEmail ||
    (props.security.email &&
      !props.security.emailVerifiedAt &&
      props.security.pendingVerifyExpiresAt),
  ),
);

async function requestCurrentVerification() {
  if (props.busy || emailDisabled.value) return;
  sendingCurrent.value = true;
  try {
    const result = await props.onSendVerify("current");
    if (result?.ok) {
      if (!result.alreadyVerified) {
        modalRef.value?.openVerifyStep("current", props.security.email, {
          mode: "verify",
          cooldownSeconds: 60,
        });
      }
    } else if (result?.retryAfter) {
      modalRef.value?.openVerifyStep("current", props.security.email, {
        mode: "verify",
        cooldownSeconds: result.retryAfter,
      });
    }
  } finally {
    sendingCurrent.value = false;
  }
}

function openVerificationModal(mode = "verify") {
  modalRef.value?.openVerification(mode);
}

defineExpose({ openVerificationModal });
</script>
