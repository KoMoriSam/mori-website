<template>
  <section
    class="card border border-base-300 bg-base-100 p-6 text-center shadow-lg sm:p-8"
    aria-live="polite"
  >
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
        class="btn btn-primary btn-sm gap-1.5"
        @click="login({ switchAccount: true })"
      >
        <i class="ri-user-shared-line text-base" aria-hidden="true"></i>
        {{ t("auth.switchAccount") }}
      </button>
      <a
        v-if="state.authenticated && !state.checking && contactHref"
        :href="contactHref"
        class="btn btn-sm gap-1.5"
        :class="isDev ? 'btn-primary' : 'btn-outline border-base-300'"
      >
        <i class="ri-mail-line text-base" aria-hidden="true"></i>
        {{ t("common.moduleMaintenance.contactOwner") }}
      </a>
      <button
        v-if="state.authenticated && !state.checking"
        type="button"
        class="btn btn-outline btn-sm border-base-300 gap-1.5"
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
  </section>
</template>
<script setup>
import { computed } from "vue";
import LoginButton from "./LoginButton.vue";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { useLocale } from "@/i18n";
import { useSiteConfigStore } from "@/core/stores/site-config";
const isDev = import.meta.env.DEV;
const { state, login, retry, logout } = useMoriAuth();
const { t } = useLocale();
const siteConfig = useSiteConfigStore();
const contactHref = computed(() => {
  const email = siteConfig.config.socials.email;
  return email?.enabled && email.href ? `mailto:${email.href}` : "";
});
</script>
