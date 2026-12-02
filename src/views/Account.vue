<template>
  <ContentPage :title="t('account.title')" :show-footer="true">
    <section
      v-if="!auth.state.authenticated"
      class="card card-border card-md mx-auto my-8 max-w-md bg-base-100"
    >
      <div class="card-body gap-3">
        <p
          v-if="auth.state.checking"
          role="status"
          class="flex items-center gap-2 text-sm"
        >
          <span
            class="loading loading-spinner loading-sm"
            aria-hidden="true"
          ></span>
          <span>{{ t("auth.checking") }}</span>
        </p>
        <template v-else-if="auth.state.status === 'error'">
          <p role="alert" class="text-sm text-error">
            {{ t("account.errors.failed") }}
          </p>
          <div class="card-actions">
            <button type="button" class="btn" @click="auth.retry">
              {{ t("auth.retry") }}
            </button>
          </div>
        </template>
        <template v-else>
          <p class="text-sm opacity-75">
            {{ t("account.loginRequired") }}
          </p>
          <div class="card-actions">
            <LoginButton />
          </div>
          <template v-if="isDev">
            <div class="divider my-1"></div>
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-semibold opacity-70">
                {{ t("auth.devSwitcher.title") }}
              </span>
              <span class="badge badge-soft badge-warning badge-sm">DEV</span>
            </div>
            <DevAccountSwitcher />
          </template>
        </template>
      </div>
    </section>

    <div v-else class="space-y-6">
      <header
        v-if="headerUser"
        class="flex flex-wrap items-center justify-between gap-4"
      >
        <div class="flex min-w-0 items-center gap-3.5">
          <Avatar
            :src="headerUser.avatarUrl"
            :name="headerUser.displayName"
            size-class="size-12"
            text-class="text-xl"
          />
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="truncate font-serif text-xl font-bold">
                {{ headerUser.displayName }}
              </h2>
              <button
                v-if="headerUser.uid != null"
                type="button"
                class="badge badge-soft badge-sm cursor-pointer gap-1 font-mono tabular-nums"
                :title="t('account.copyUid')"
                :aria-label="t('account.copyUid')"
                @click="copyUid"
              >
                {{ formatUid(headerUser.uid) }}
                <i
                  class="ri-file-copy-line text-xs opacity-65"
                  aria-hidden="true"
                ></i>
              </button>
            </div>
            <p class="mt-0.5 truncate font-mono text-sm opacity-60">
              @{{ headerUser.username || headerUser.login }}
            </p>
          </div>
        </div>

        <RouterLink v-if="auth.state.isAdmin" to="/admin" class="btn btn-sm">
          <i class="ri-settings-3-line text-base" aria-hidden="true"></i>
          {{ t("auth.adminPanel") }}
        </RouterLink>
      </header>

      <div class="divider"></div>

      <nav
        role="tablist"
        class="tabs tabs-border overflow-x-auto lg:hidden"
        :aria-label="t('account.navigation')"
      >
        <RouterLink
          v-for="item in navItems"
          :key="item.name"
          role="tab"
          class="tab shrink-0 gap-1.5"
          :to="{ name: item.name }"
          :active-class="''"
          exact-active-class="tab-active"
        >
          <i :class="item.icon" aria-hidden="true"></i>
          {{ t(item.labelKey) }}
        </RouterLink>
      </nav>

      <div class="flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-8">
        <aside
          class="hidden w-56 shrink-0 lg:sticky lg:top-6 lg:block"
          :aria-label="t('account.navigation')"
        >
          <ul class="menu w-full gap-1 p-0">
            <li v-for="item in navItems" :key="item.name">
              <RouterLink
                :to="{ name: item.name }"
                :active-class="''"
                exact-active-class="menu-active"
              >
                <i :class="item.icon" class="text-base" aria-hidden="true"></i>
                <span>{{ t(item.labelKey) }}</span>
              </RouterLink>
            </li>
          </ul>
        </aside>

        <div class="min-w-0 max-w-3xl flex-1">
          <div
            v-if="loading && !account"
            class="flex justify-center py-12"
            role="status"
          >
            <span
              class="loading loading-spinner loading-md"
              aria-hidden="true"
            ></span>
          </div>

          <div
            v-else-if="error && !account"
            role="alert"
            class="alert alert-error alert-soft sm:alert-horizontal"
          >
            <i class="ri-error-warning-line text-lg" aria-hidden="true"></i>
            <span class="min-w-0 flex-1">{{ error }}</span>
            <button type="button" class="btn btn-sm" @click="load">
              {{ t("auth.retry") }}
            </button>
          </div>

          <template v-else-if="account">
            <Preferences v-if="route.name === 'preferences'" />
            <Privacy
              v-else-if="route.name === 'privacy'"
              :exporting="exporting"
              @export="exportAccountData"
            />
            <Security
              v-else-if="route.name === 'security'"
              :user="account.user"
              :sessions="account.sessions"
              :session-history="account.sessionHistory || []"
              :oauth="account.oauth"
              :busy="busySession"
              :revoking-oauth="revokingOauth"
              :deleting="deleting"
              @revoke="revokeSession"
              @revoke-others="revokeOtherSessions"
              @revoke-oauth="revokeGithubOauth"
              @delete-account="deleteAccount"
            />
            <Profile
              v-else
              :user="account.user"
              :oauth="account.oauth"
              :limits="account.limits"
              :saving-profile="savingProfile"
              :saving-avatar="savingAvatar"
              :syncing-github-profile="syncingGithubProfile"
              :request-github-profile="syncGithubProfile"
              @save-profile="handleSaveProfile"
              @upload-avatar="handleUploadAvatar"
              @reset-avatar="resetAvatar"
              @sync-github-avatar="syncGithubAvatar"
            />
          </template>
        </div>
      </div>
    </div>
  </ContentPage>
</template>

<script setup>
import { computed, defineAsyncComponent, watch } from "vue";
import { useRoute } from "vue-router";
import Preferences from "@/views/account/Preferences.vue";
import Privacy from "@/views/account/Privacy.vue";
import Profile from "@/views/account/Profile.vue";
import Security from "@/views/account/Security.vue";
import Avatar from "@/components/auth/Avatar.vue";
import LoginButton from "@/components/auth/LoginButton.vue";
import ContentPage from "@/components/layout/ContentPage.vue";
import { useAccount } from "@/composables/account/useAccount";
import { useMoriAuth } from "@/composables/auth/useMoriAuth";
import { useToast } from "@/composables/useToast";
import { useLocale } from "@/i18n";
import { formatUid } from "../../shared/users.js";

const isDev = import.meta.env.DEV;
const DevAccountSwitcher = isDev
  ? defineAsyncComponent(
      () => import("@/components/auth/DevAccountSwitcher.vue"),
    )
  : null;

const route = useRoute();
const { t } = useLocale();
const toast = useToast({ soft: true });
const auth = useMoriAuth();
const {
  account,
  loading,
  savingProfile,
  savingAvatar,
  syncingGithubProfile,
  busySession,
  revokingOauth,
  exporting,
  deleting,
  error,
  load,
  saveProfile,
  uploadAvatar,
  resetAvatar,
  syncGithubAvatar,
  syncGithubProfile,
  revokeGithubOauth,
  revokeSession,
  revokeOtherSessions,
  exportAccountData,
  deleteAccount,
} = useAccount();

const navItems = [
  { name: "account", labelKey: "account.nav.profile", icon: "ri-user-3-line" },
  {
    name: "preferences",
    labelKey: "account.nav.preferences",
    icon: "ri-palette-line",
  },
  {
    name: "privacy",
    labelKey: "account.nav.privacy",
    icon: "ri-lock-2-line",
  },
  {
    name: "security",
    labelKey: "account.nav.security",
    icon: "ri-shield-keyhole-line",
  },
];

const headerUser = computed(() => {
  if (account.value?.user) return account.value.user;
  const profile = auth.state.profile;
  if (!profile) return null;
  return {
    displayName: profile.name || profile.login,
    uid: profile.uid,
    username: profile.username,
    login: profile.login,
    avatarUrl: profile.avatarUrl,
  };
});

watch(
  () => [auth.state.authenticated, auth.state.profile?.id],
  ([authenticated, userId]) => {
    if (authenticated && userId) {
      void load();
    } else {
      account.value = null;
    }
  },
  { immediate: true },
);

async function copyUid() {
  const uid = headerUser.value?.uid;
  if (uid == null) return;
  try {
    await navigator.clipboard.writeText(String(uid));
    toast.success(t("account.uidCopied", { uid: formatUid(uid) }));
  } catch {
    toast.error(t("account.errors.failed"));
  }
}

async function handleSaveProfile(payload) {
  await saveProfile(payload);
}

async function handleUploadAvatar({ blob, name, done }) {
  const result = await uploadAvatar(blob, name);
  if (result.ok) done?.();
}
</script>
