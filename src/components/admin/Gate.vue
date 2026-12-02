<template>
  <slot v-if="state.isAdmin" />
  <main v-else class="grid min-h-dvh place-items-center bg-base-200 p-5">
    <section class="card card-border card-md sm:card-lg w-full max-w-md bg-base-100">
      <div class="card-body gap-3">
        <RouterLink
          to="/"
          class="link link-hover self-start text-xs"
        >
          <i class="ri-arrow-left-line" aria-hidden="true"></i>
          {{ t("admin.home") }}
        </RouterLink>
        <div class="mb-2 flex items-center justify-between gap-3">
          <img
            src="/favicon.webp"
            width="44"
            height="44"
            alt=""
            class="size-11"
          />
          <HeaderPreferences theme-only />
        </div>
        <div>
          <p class="text-sm text-base-content/65">
            {{ t("site.title").split("|", 1)[0].trim() }}
          </p>
          <h1 class="font-serif text-2xl font-bold tracking-tight">
            {{ t("admin.title") }}
          </h1>
        </div>
        <p v-if="state.checking" role="status">
          <span class="loading loading-spinner loading-sm"></span>
          {{ t("auth.checking") }}
        </p>
        <p v-else-if="state.status === 'error'" role="alert">
          {{ t("admin.failed") }}
        </p>
        <p v-else>
          {{
            t(state.authenticated ? "admin.forbidden" : "admin.loginRequired")
          }}
        </p>
        <div class="card-actions mt-1 items-center">
          <button
            v-if="state.status === 'error'"
            type="button"
            class="btn"
            @click="retry"
          >
            {{ t("auth.retry") }}
          </button>
          <LoginButton
            v-else-if="!state.checking && (!state.authenticated || local)"
            :login-action="
              local ? () => login({ fixture: 'admin' }) : undefined
            "
            :label="local ? t('admin.localLogin') : undefined"
          />
          <button
            v-if="!local && !state.checking && state.authenticated && state.status !== 'error'"
            type="button"
            class="btn btn-primary"
            @click="login({ switchAccount: true })"
          >
            <i class="ri-user-shared-line text-base" aria-hidden="true"></i>
            {{ t("auth.switchAccount") }}
          </button>
          <button
            v-if="!local && !state.checking && state.authenticated && state.status !== 'error'"
            type="button"
            class="btn btn-outline border-base-300"
            @click="logout"
          >
            <i class="ri-logout-box-r-line text-base" aria-hidden="true"></i>
            {{ t("auth.logout") }}
          </button>
        </div>
        <div v-if="local && !state.checking" class="mt-2 border-t border-base-300/70 pt-4">
          <div class="mb-2 flex items-center justify-between gap-2">
            <span class="text-xs font-semibold text-base-content/70">{{ t("auth.devSwitcher.title") }}</span>
            <span class="badge badge-soft badge-warning badge-sm">DEV</span>
          </div>
          <DevAccountSwitcher />
        </div>
      </div>
    </section>
  </main>
</template>

<script setup>
import { defineAsyncComponent } from "vue";
import HeaderPreferences from "./HeaderPreferences.vue";
import LoginButton from "@/components/auth/LoginButton.vue";
import { useMoriAuth } from "@/composables/auth/useMoriAuth";
import { useLocale } from "@/i18n";

const { state, login, logout, retry } = useMoriAuth();
const { t } = useLocale();
const local = import.meta.env.DEV;
const DevAccountSwitcher = local ? defineAsyncComponent(() => import("@/components/auth/DevAccountSwitcher.vue")) : null;
</script>
