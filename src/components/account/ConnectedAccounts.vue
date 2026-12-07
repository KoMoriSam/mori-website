<template>
  <section
    v-if="rows.length"
    id="security-connected-accounts"
    class="space-y-3"
    :aria-label="t('account.security.connectedAccountsTitle')"
  >
    <h2 class="text-lg font-semibold min-h-9 leading-9">
      {{ t("account.security.connectedAccountsTitle") }}
    </h2>

    <ul class="list rounded-box border border-base-300 bg-base-100">
      <li
        v-for="row in rows"
        :key="row.provider"
        class="list-row items-center max-sm:flex max-sm:flex-col max-sm:items-start"
      >
        <i :class="row.icon" class="text-2xl" aria-hidden="true"></i>
        <div class="list-col-grow min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-sm font-semibold">{{
              t(`account.security.providers.${row.provider}`)
            }}</span>
            <span
              v-if="row.linked && (!row.storesCredentials || row.authorized)"
              class="badge badge-soft badge-success badge-sm"
            >
              {{ t("account.security.linked") }}
            </span>
            <span
              v-else-if="row.linked"
              class="badge badge-soft badge-warning badge-sm"
            >
              {{ t("account.security.oauthExpired") }}
            </span>
            <span v-else class="badge badge-ghost badge-sm">
              {{ t("account.security.notLinked") }}
            </span>
          </div>
          <div
            v-if="row.linked && row.login"
            class="mt-0.5 truncate text-xs opacity-65"
            :class="{
              'font-mono': row.handlePrefix || row.login.includes('@'),
            }"
          >
            {{ row.handlePrefix }}{{ row.login }}
          </div>
          <div
            v-if="row.linked && unlinkHint"
            class="mt-0.5 text-xs opacity-65"
          >
            {{ t(unlinkHint) }}
          </div>
        </div>

        <div class="flex shrink-0 flex-wrap items-center gap-2">
          <button
            v-if="!row.linked && row.configured"
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="busy"
            @click="linkProvider(row.provider)"
          >
            {{ t("account.security.bindProvider") }}
          </button>
          <template v-else-if="row.linked">
            <button
              v-if="row.storesCredentials && !row.authorized && row.configured"
              type="button"
              class="btn btn-outline border-base-300 btn-sm"
              :disabled="busy"
              @click="linkProvider(row.provider)"
            >
              {{ t("account.security.reauthorize") }}
            </button>
            <button
              type="button"
              class="btn btn-error btn-sm"
              :disabled="busy || Boolean(unlinkHint)"
              @click="unlinkingProvider = row.provider"
            >
              {{ t("account.security.unbindProvider") }}
            </button>
          </template>
        </div>
      </li>
    </ul>

    <Modal
      :visible="Boolean(unlinkingProvider)"
      :title="t('account.security.unbindProvider')"
      :description="
        t('account.security.unbindConfirm', {
          provider: unlinkingProvider
            ? t(`account.security.providers.${unlinkingProvider}`)
            : '',
        })
      "
      button-mode="confirm"
      :button-text="t('account.security.unbindProvider')"
      :cancel-text="t('common.modal.cancel')"
      :on-submit="confirmUnlink"
      @close="unlinkingProvider = null"
    />
  </section>
</template>

<script setup>
import { computed, ref } from "vue";
import { AUTH_PROVIDERS } from "../../../shared/auth-providers.js";
import Modal from "@/components/interaction/overlay/Modal.vue";
import { useMoriAuth } from "@/composables/auth/useMoriAuth";
import { useLocale } from "@/i18n";

const props = defineProps({
  identities: { type: Array, default: () => [] },
  authMethodCount: { type: Number, default: 1 },
  busy: Boolean,
  emailVerified: Boolean,
  onUnlink: { type: Function, required: true },
});

const { t } = useLocale();
const auth = useMoriAuth();
const unlinkingProvider = ref(null);

const rows = computed(() => {
  const map = new Map(props.identities.map((item) => [item.provider, item]));
  return AUTH_PROVIDERS.map((meta) => {
    const state = map.get(meta.id);
    const configured = Boolean(meta.implemented && (state?.configured ?? true));
    const linked = Boolean(state?.linked);
    return {
      provider: meta.id,
      icon: meta.icon,
      handlePrefix: meta.handlePrefix || "",
      storesCredentials: Boolean(
        state?.storesCredentials ?? meta.storesCredentials,
      ),
      configured,
      linked,
      authorized: Boolean(state?.authorized),
      login: state?.login || null,
    };
  }).filter((row) => row.configured || row.linked);
});

function linkProvider(provider) {
  auth.linkProvider(provider, { returnTo: "/account/security" });
}

const unlinkHint = computed(() => {
  if (
    !props.emailVerified &&
    rows.value.filter((row) => row.linked).length === 1
  )
    return "account.errors.unlinkRequiresVerifiedEmail";
  return props.authMethodCount <= 1
    ? "account.security.lastAuthMethodHint"
    : "";
});

async function confirmUnlink() {
  if (!unlinkingProvider.value) return;
  await props.onUnlink(unlinkingProvider.value);
  unlinkingProvider.value = null;
}
</script>
