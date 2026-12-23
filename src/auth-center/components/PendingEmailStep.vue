<template>
  <section class="space-y-4" :aria-label="t('authCenter.pending.emailStep')">
    <p class="text-sm opacity-75">
      {{ t("authCenter.pending.emailBenefits") }}
    </p>
    <p
      v-if="!available && (editing || !verifiedEmail)"
      role="status"
      class="alert alert-info alert-soft"
    >
      {{
        t(
          quotaPaused
            ? "authCenter.errors.emailQuotaExceeded"
            : "authCenter.errors.emailDeliveryUnavailable",
        )
      }}
    </p>
    <template v-if="prefilledEmail && !editing && !sentEmail">
      <AccountList
        :accounts="[
          {
            id: prefilledEmail,
            displayName: prefilledEmail,
            icon: 'ri-mail-line',
          },
        ]"
      >
        <template #status>
          <span
            v-if="verifiedEmail"
            class="badge badge-soft badge-success badge-xs shrink-0"
          >
            {{ t("authCenter.pending.verified") }}
          </span>
        </template>
        <template #actions>
          <button
            v-if="available"
            type="button"
            class="btn btn-ghost btn-sm shrink-0"
            :disabled="busy"
            @click="changeEmail"
          >
            {{ t("authCenter.pending.useAnotherEmail") }}
          </button>
        </template>
      </AccountList>
      <button
        v-if="verifiedEmail"
        type="button"
        class="btn btn-primary w-full"
        @click="choose('verified', verifiedEmail)"
      >
        {{ t("authCenter.pending.useEmail") }}
      </button>
      <button
        v-else-if="available"
        type="button"
        class="btn btn-primary w-full"
        :disabled="busy || cooldown > 0"
        @click="send(prefilledEmail)"
      >
        {{
          cooldown
            ? t("authCenter.register.resendWait", { seconds: cooldown })
            : t("authCenter.forgot.sendCode")
        }}
      </button>
    </template>
    <template v-else>
      <form
        v-if="available && !sentEmail"
        class="space-y-3"
        @submit.prevent="send()"
      >
        <fieldset class="fieldset">
          <legend class="fieldset-legend">
            {{ t("authCenter.complete.email") }}
          </legend>
          <input
            v-model.trim="email"
            type="email"
            class="input w-full"
            autocomplete="email"
            maxlength="254"
            required
            :placeholder="t('authCenter.register.emailPlaceholder')"
            :disabled="busy"
          />
        </fieldset>
        <button
          type="submit"
          class="btn btn-primary w-full"
          :disabled="busy || cooldown > 0"
        >
          {{
            cooldown
              ? t("authCenter.register.resendWait", { seconds: cooldown })
              : t("authCenter.forgot.sendCode")
          }}
        </button>
      </form>

      <form v-if="sentEmail" class="space-y-3" @submit.prevent="verify">
        <p class="text-sm">
          {{ t("authCenter.register.verifySubtitle", { email: sentEmail }) }}
        </p>
        <div class="flex justify-center">
          <OtpInput
            v-model="code"
            autofocus
            :disabled="busy"
            :aria-label="t('authCenter.register.codeLabel')"
            :hint="t('authCenter.register.codeHint')"
            @complete="verify"
          />
        </div>
        <button
          type="submit"
          class="btn btn-primary w-full"
          :disabled="busy || code.length !== 6"
        >
          {{ t("authCenter.register.verifySubmit") }}
        </button>
        <div class="flex flex-wrap justify-between gap-2">
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            :disabled="busy || cooldown > 0 || !available"
            @click="send()"
          >
            {{
              cooldown
                ? t("authCenter.register.resendWait", { seconds: cooldown })
                : t("authCenter.register.resend")
            }}
          </button>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            :disabled="busy"
            @click="changeEmail"
          >
            {{ t("authCenter.register.changeEmail") }}
          </button>
        </div>
      </form>
    </template>

    <button
      type="button"
      class="btn btn-outline border-base-300 w-full"
      :disabled="busy"
      @click="choose('skip')"
    >
      {{ t("authCenter.pending.skipEmail") }}
    </button>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, ref } from "vue";
import AccountList from "@/features/auth/components/AccountList.vue";
import OtpInput from "@/ui/controls/OtpInput.vue";
import { useLocale } from "@/i18n";
import { authRequest } from "../api.js";
import { useAuthAction } from "../composables/useAuthAction.js";

const props = defineProps({
  identity: { type: Object, required: true },
  pendingId: { type: String, required: true },
  available: Boolean,
  quotaPaused: Boolean,
});
const emit = defineEmits(["next", "refresh-outbox", "refresh-bootstrap"]);
const { t, locale } = useLocale();
const { busy, run } = useAuthAction();
const email = ref("");
const sentEmail = ref("");
const editing = ref(false);
const code = ref("");
const cooldown = ref(0);
let timer;
const verifiedEmail = computed(() => props.identity.verifiedEmail);
const prefilledEmail = computed(
  () =>
    verifiedEmail.value ||
    (!props.identity.emailCollision ? props.identity.email : ""),
);

function choose(choice, address = "") {
  emit("next", { choice, address });
}

function startCooldown(seconds = 60) {
  clearInterval(timer);
  cooldown.value = seconds;
  timer = setInterval(() => {
    cooldown.value -= 1;
    if (!cooldown.value) clearInterval(timer);
  }, 1000);
}

function send(address = sentEmail.value || email.value) {
  return run(
    async () => {
      const result = await authRequest("/pending-oauth/email/send", {
        method: "POST",
        body: {
          pendingId: props.pendingId,
          email: address,
          locale: locale.value,
        },
      });
      sentEmail.value = result.email;
      code.value = "";
      startCooldown();
      emit("refresh-outbox");
    },
    (error) => {
      if (error.payload?.retryAfter) startCooldown(error.payload.retryAfter);
      if (error.code === "EMAIL_QUOTA_EXCEEDED") emit("refresh-bootstrap");
    },
  );
}

function verify() {
  if (code.value.length !== 6) return;
  return run(async () => {
    const { verifiedEmail } = await authRequest("/pending-oauth/email/verify", {
      method: "POST",
      body: {
        pendingId: props.pendingId,
        email: sentEmail.value,
        code: code.value,
      },
    });
    emit("refresh-outbox");
    emit("refresh-bootstrap");
    choose("verified", verifiedEmail);
  });
}

function changeEmail() {
  editing.value = true;
  sentEmail.value = "";
  code.value = "";
}

onBeforeUnmount(() => clearInterval(timer));
</script>
