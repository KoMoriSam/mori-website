<template>
  <section
    class="card border border-base-300 bg-base-100 p-6 shadow-lg sm:p-8"
    :class="state.authenticated && state.restriction ? 'text-start' : 'text-center'"
    aria-live="polite"
  >
    <template v-if="state.authenticated && state.restriction">
      <h2 class="mb-4 flex items-center gap-2 font-serif text-xl font-semibold">
        <i class="ri-time-line text-warning" aria-hidden="true"></i>
        <span>{{ t("auth.disabledNotice.title") }}</span>
      </h2>
      <AccountDisabledNotice
        context="session"
        scope="novel"
        :account="state.profile"
        :disabled-at="state.restriction.disabledAt"
        :disabled-until="state.restriction.disabledUntil"
        :reason="state.restriction.disabledReason"
        :show-appeal-hint="!appealHref"
      >
        <template #actions>
          <a
            v-if="appealHref"
            :href="appealHref"
            class="btn btn-primary w-full"
          >
            <i class="ri-mail-line text-base" aria-hidden="true"></i>
            <span>{{ t("auth.disabledNotice.contactAction") }}</span>
          </a>
          <div class="flex flex-wrap gap-2">
            <button
              v-if="!isDev"
              type="button"
              class="btn btn-outline border-base-300 flex-1"
              @click="login({ switchAccount: true })"
            >
              <i class="ri-user-shared-line text-base" aria-hidden="true"></i>
              <span>{{ t("auth.switchAccount") }}</span>
            </button>
            <button
              type="button"
              class="btn btn-ghost flex-1"
              @click="logout"
            >
              <i class="ri-logout-box-r-line text-base" aria-hidden="true"></i>
              <span>{{ t("auth.logout") }}</span>
            </button>
          </div>
        </template>
      </AccountDisabledNotice>
    </template>

    <template v-else>
      <span
        class="mx-auto mb-4 grid size-12 place-items-center rounded-full bg-base-200"
      >
        <i class="ri-lock-2-line text-2xl" aria-hidden="true"></i>
      </span>
      <h2 class="font-serif text-xl font-semibold">
        {{ t(state.authenticated ? "auth.novelForbiddenTitle" : "auth.loginTitle") }}
      </h2>
      <p class="mt-2 text-sm text-base-content/65">
        {{ state.checking ? t("auth.checking") : t(state.authenticated ? "auth.novelForbidden" : "auth.novelGate") }}
      </p>
      <p v-if="state.error" class="mt-2 text-sm text-base-content/65">
        {{ t(`auth.errors.${state.error}`) }}
      </p>
      <div class="mt-5 flex flex-wrap justify-center gap-2">
        <LoginButton v-if="!state.authenticated" :disabled="state.checking" />
        <button
          v-if="state.authenticated && !state.checking && !isDev"
          type="button"
          class="btn btn-primary btn-sm"
          @click="login({ switchAccount: true })"
        >
          <i class="ri-user-shared-line text-base" aria-hidden="true"></i>
          {{ t("auth.switchAccount") }}
        </button>
        <a
          v-if="state.authenticated && !state.checking && contactHref"
          :href="contactHref"
          class="btn btn-sm"
          :class="isDev ? 'btn-primary' : 'btn-outline border-base-300'"
        >
          <i class="ri-mail-line text-base" aria-hidden="true"></i>
          {{ t("common.moduleMaintenance.contactOwner") }}
        </a>
        <button
          v-if="state.authenticated && !state.checking"
          type="button"
          class="btn btn-outline btn-sm border-base-300"
          @click="logout"
        >
          <i class="ri-logout-box-r-line text-base" aria-hidden="true"></i>
          {{ t("auth.logout") }}
        </button>
        <button
          v-if="state.hasSession && !state.checking"
          type="button"
          class="btn btn-ghost btn-sm"
          @click="retry"
        >
          {{ t("auth.retry") }}
        </button>
      </div>
    </template>
  </section>
</template>
<script setup>
import { computed } from "vue";
import AccountDisabledNotice from "./AccountDisabledNotice.vue";
import LoginButton from "./LoginButton.vue";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { useLocale } from "@/i18n";
import { useSiteConfigStore } from "@/core/stores/site-config";
import {
  buildAccountDisabledMailHref,
  buildNovelAccessMailHref,
} from "@/core/utils/contact-mail";
const isDev = import.meta.env.DEV;
const { state, login, retry, logout } = useMoriAuth();
const { t, date } = useLocale();
const siteConfig = useSiteConfigStore();
const contactHref = computed(() =>
  buildNovelAccessMailHref({
    recipient: siteConfig.emailAddress("contact"),
    account: state.profile,
    t,
  }),
);
const appealHref = computed(() =>
  state.restriction
    ? buildAccountDisabledMailHref({
        recipient: siteConfig.emailAddress("feedback"),
        account: state.profile,
        disabledAt: state.restriction.disabledAt,
        disabledUntil: state.restriction.disabledUntil,
        reason: state.restriction.disabledReason,
        t,
        date,
      })
    : "",
);
</script>
