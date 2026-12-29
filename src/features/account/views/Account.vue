<template>
  <ContentPage
    :title="t('account.title')"
    :show-footer="true"
    actions-first
    hide-mobile-footer
  >
    <template #actions>
      <div
        v-if="headerUser"
        class="flex w-full min-w-0 items-center gap-2.5 md:w-auto md:flex-row-reverse md:gap-3.5"
      >
        <EditableAvatar
          :src="headerUser.avatarUrl"
          :name="headerUser.displayName"
          size-class="size-12 md:size-18"
          text-class="text-base md:text-xl"
          :saving="savingAvatar"
          :disabled="(loading && !account) || isRestricted"
          @upload="handleUploadAvatar"
          @remove="resetAvatar"
          @invalid-file="handleAvatarInvalidFile"
        />
        <div class="min-w-0 flex-1 text-start md:flex-initial md:text-end">
          <div
            class="flex items-center justify-start gap-1.5 md:flex-row-reverse"
          >
            <h2
              class="truncate font-serif text-base leading-snug font-bold md:text-xl md:font-black"
            >
              {{ headerUser.displayName }}
            </h2>
            <Tooltip
              v-if="headerUser.uid != null"
              :text="t('account.copyUid')"
              placement="bottom"
            >
              <button
                type="button"
                class="badge badge-xs md:badge-sm shrink-0 cursor-pointer font-mono hover:badge-soft"
                :title="t('account.copyUid')"
                :aria-label="t('account.copyUid')"
                @click="copyUid"
              >
                {{ formatUid(headerUser.uid) }}
              </button>
            </Tooltip>
          </div>
          <p
            v-if="headerUser.username || headerUser.login || headerUser.email"
            class="truncate font-mono text-xs opacity-60 md:mt-0.5 md:text-base"
          >
            {{
              headerUser.username || headerUser.login
                ? `@${headerUser.username || headerUser.login}`
                : headerUser.email
            }}
          </p>
          <p
            v-if="headerUser.email && (headerUser.username || headerUser.login)"
            class="mt-0.5 hidden truncate text-xs opacity-60 md:block"
          >
            {{ headerUser.email }}
          </p>
        </div>
      </div>
    </template>
    <template #meta>
      <span
        v-if="account?.user?.createdAt"
        class="inline-flex items-center gap-1 whitespace-nowrap md:gap-1.5"
      >
        <i class="ri-calendar-line" aria-hidden="true"></i>
        {{ t("account.profile.registered") }}
        <time
          :datetime="new Date(account.user.createdAt).toISOString()"
          class="tabular-nums"
        >
          <span class="md:hidden">{{
            formatDate(account.user.createdAt, { dateStyle: "short" })
          }}</span>
          <span class="hidden md:inline">{{
            formatDate(account.user.createdAt, { dateStyle: "medium" })
          }}</span>
        </time>
      </span>
      <span
        v-if="account?.user?.lastLoginAt"
        class="inline-flex items-center gap-1 whitespace-nowrap md:gap-1.5"
      >
        <i class="ri-login-circle-line" aria-hidden="true"></i>
        {{ t("account.profile.lastLogin") }}
        <time
          :datetime="new Date(account.user.lastLoginAt).toISOString()"
          class="tabular-nums"
        >
          <span class="md:hidden">{{
            formatDate(account.user.lastLoginAt, { dateStyle: "short" })
          }}</span>
          <span class="hidden md:inline">{{
            formatDate(account.user.lastLoginAt, { dateStyle: "medium" })
          }}</span>
        </time>
      </span>
      <RouterLink
        v-if="account?.sessions"
        :to="{ name: 'security' }"
        class="inline-flex items-center gap-1 whitespace-nowrap transition-colors hover:text-base-content md:gap-1.5"
      >
        <i class="ri-device-line" aria-hidden="true"></i>
        {{
          t(
            "account.profile.activeDevicesCount",
            { count: account.sessions.length },
            account.sessions.length,
          )
        }}
      </RouterLink>
    </template>
    <div
      v-if="!auth.state.authenticated"
      class="flex min-h-[55dvh] items-center justify-center py-12"
    >
      <div
        v-if="auth.state.status === 'error'"
        role="alert"
        class="alert alert-error alert-soft max-w-md sm:alert-horizontal"
      >
        <i class="ri-error-warning-line text-lg" aria-hidden="true"></i>
        <span class="min-w-0 flex-1">{{ t("account.errors.failed") }}</span>
        <button type="button" class="btn btn-sm" @click="auth.retry">
          {{ t("auth.retry") }}
        </button>
      </div>
      <div
        v-else
        role="status"
        class="flex items-center gap-2 text-sm opacity-75"
      >
        <span
          class="loading loading-spinner loading-md"
          aria-hidden="true"
        ></span>
        <span>{{ t("auth.checking") }}</span>
      </div>
    </div>

    <template v-else>
      <div
        class="flex flex-col gap-4 max-md:border-t max-md:border-base-300/70 max-md:pt-3 lg:flex-row lg:items-start lg:gap-8 lg:pb-0"
        :class="
          hasMobileFloatingAlert
            ? 'pb-[calc(9.5rem+env(safe-area-inset-bottom))]'
            : 'pb-[calc(3.5rem+env(safe-area-inset-bottom))]'
        "
      >
        <aside
          class="hidden w-56 shrink-0 lg:sticky lg:top-[calc(var(--navbar-height)+1rem)] lg:block"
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
            <li>
              <RouterLink
                v-if="auth.state.isAdmin"
                to="/admin"
                target="_blank"
                rel="noopener noreferrer"
              >
                <i class="ri-settings-3-line text-base" aria-hidden="true"></i>
                {{ t("auth.adminPanel") }}
                <i
                  class="ri-external-link-line opacity-60 self-right"
                  aria-hidden="true"
                ></i>
              </RouterLink>
            </li>
          </ul>
        </aside>

        <div class="min-w-0 max-w-full flex-1">
          <div
            v-if="loading && !account"
            class="flex min-h-[55dvh] items-center justify-center py-12"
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
            <div
              v-if="restriction"
              class="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-float shadow-[0_-4px_12px_rgba(0,0,0,0.06)] lg:static lg:mb-6 lg:shadow-none"
            >
              <AccountDisabledNotice
                class="max-lg:max-h-[40dvh] max-lg:overflow-y-auto max-lg:rounded-none max-lg:border-x-0 max-lg:border-b-0"
                compact
                context="session"
                scope="account"
                :disabled-at="restriction.disabledAt"
                :disabled-until="restriction.disabledUntil"
                :reason="restriction.disabledReason"
              >
                <template v-if="appealHref" #actions>
                  <a :href="appealHref" class="btn btn-xs lg:btn-sm">
                    <i
                      class="ri-mail-line text-sm lg:text-base"
                      aria-hidden="true"
                    ></i>
                    {{ t("auth.disabledNotice.contactAction") }}
                  </a>
                </template>
              </AccountDisabledNotice>
            </div>

            <SecurityNotices
              v-else
              :groups="securityNotices"
              :security="accountSecurity"
              :busy="busySecurity"
              @action="handleSecurityNotice"
            />

            <Preferences v-if="route.name === 'preferences'" />
            <Privacy
              v-else-if="route.name === 'privacy'"
              :exporting="exporting"
              @export="exportAccountData"
            />
            <Security
              v-else-if="route.name === 'security'"
              ref="securityView"
              :user="account.user"
              :security="accountSecurity"
              :passkeys="account.passkeys || []"
              :identities="account.identities || []"
              :sessions="account.sessions"
              :session-history="account.sessionHistory || []"
              :busy="busySession"
              :busy-security="busySecurity"
              :deleting="deleting"
              :restricted="isRestricted"
              :on-save-password="savePassword"
              :on-change-email="changeEmail"
              :on-cancel-email-change="cancelPendingEmail"
              :on-send-email-verify="sendEmailVerification"
              :on-confirm-email-verify="confirmEmailVerification"
              :on-register-passkey="registerPasskey"
              :on-rename-passkey="renamePasskey"
              :on-delete-passkey="deletePasskey"
              :on-unlink-identity="unlinkIdentity"
              @revoke="revokeSession"
              @revoke-others="revokeOtherSessions"
              @delete-account="deleteAccount"
            />
            <Profile
              v-else
              :user="account.user"
              :security="accountSecurity"
              :security-notice-level="securityNotices[0]?.level"
              :passkeys="account.passkeys || []"
              :identities="account.identities || []"
              :limits="account.limits"
              :saving-profile="savingProfile"
              :restricted="isRestricted"
              @save-profile="handleSaveProfile"
            />
          </template>
        </div>
      </div>

      <nav
        class="dock dock-sm z-float bg-base-100/95 shadow-sm backdrop-blur-md lg:hidden"
        :aria-label="t('account.navigation')"
      >
        <RouterLink
          v-for="item in navItems"
          :key="item.name"
          class="min-w-0"
          :to="{ name: item.name }"
          :active-class="''"
          exact-active-class="dock-active"
        >
          <i
            :class="item.icon"
            class="text-lg leading-none"
            aria-hidden="true"
          ></i>
          <span class="dock-label max-w-full truncate">{{
            t(item.labelKey)
          }}</span>
        </RouterLink>
        <RouterLink
          v-if="auth.state.isAdmin"
          to="/admin"
          target="_blank"
          rel="noopener noreferrer"
          class="min-w-0"
        >
          <i
            class="ri-settings-3-line text-lg leading-none"
            aria-hidden="true"
          ></i>
          <span class="dock-label max-w-full truncate"
            >{{ t("auth.adminPanel") }}
            <i class="ri-external-link-line opacity-60" aria-hidden="true"></i
          ></span>
        </RouterLink>
      </nav>
    </template>
  </ContentPage>
</template>

<script setup>
import { computed, nextTick, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import Preferences from "@/features/account/views/Preferences.vue";
import Privacy from "@/features/account/views/Privacy.vue";
import Profile from "@/features/account/views/Profile.vue";
import Security from "@/features/account/views/Security.vue";
import SecurityNotices from "@/features/account/components/SecurityNotices.vue";
import AccountDisabledNotice from "@/features/auth/components/AccountDisabledNotice.vue";
import EditableAvatar from "@/features/auth/components/EditableAvatar.vue";
import ContentPage from "@/features/site/components/ContentPage.vue";
import { useAccount } from "@/features/account/composables/useAccount";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { useSiteConfigStore } from "@/core/stores/site-config";
import { useToast } from "@/core/composables/useToast";
import { useLocale } from "@/i18n";
import { buildAccountDisabledMailHref } from "@/core/utils/contact-mail";
import { accountSecurityNotices } from "@/features/account/utils/security-notices.js";
import { meetsAdminEmailRequirement } from "../../../../shared/email-access.js";
import { formatUid } from "../../../../shared/users.js";
import Tooltip from "@/ui/display/Tooltip.vue";

const route = useRoute();
const router = useRouter();
const securityView = ref(null);
const { t, date: formatDate } = useLocale();
const toast = useToast({ soft: true });
const auth = useMoriAuth();
const siteConfig = useSiteConfigStore();
const restriction = computed(() =>
  auth.state.authenticated ? auth.state.restriction : null,
);
const isRestricted = computed(() => Boolean(restriction.value));
const appealHref = computed(() => {
  if (!restriction.value) return "";
  return buildAccountDisabledMailHref({
    recipient: siteConfig.emailAddress("feedback"),
    account: account.value?.user || auth.state.profile,
    disabledAt: restriction.value.disabledAt,
    disabledUntil: restriction.value.disabledUntil,
    reason: restriction.value.disabledReason,
    t,
    date: formatDate,
  });
});
const {
  account,
  loading,
  savingProfile,
  savingAvatar,
  busySession,
  busySecurity,
  exporting,
  deleting,
  error,
  load,
  saveProfile,
  savePassword,
  changeEmail,
  cancelPendingEmail,
  sendEmailVerification,
  confirmEmailVerification,
  registerPasskey,
  renamePasskey,
  deletePasskey,
  unlinkIdentity,
  uploadAvatar,
  resetAvatar,
  revokeSession,
  revokeOtherSessions,
  exportAccountData,
  deleteAccount,
} = useAccount();

const accountSecurity = computed(() => ({
  hasPassword: Boolean(account.value?.security?.hasPassword),
  passwordUpdatedAt: account.value?.security?.passwordUpdatedAt ?? null,
  email: account.value?.security?.email ?? account.value?.user?.email ?? null,
  emailVerifiedAt:
    account.value?.security?.emailVerifiedAt ??
    account.value?.user?.emailVerifiedAt ??
    null,
  pendingEmail: account.value?.security?.pendingEmail ?? null,
  pendingEmailExpiresAt: account.value?.security?.pendingEmailExpiresAt ?? null,
  pendingVerifyExpiresAt:
    account.value?.security?.pendingVerifyExpiresAt ?? null,
  emailDeliveryMode: account.value?.security?.emailDeliveryMode ?? "none",
  emailDeliveryAvailable: Boolean(
    account.value?.security?.emailDeliveryAvailable,
  ),
  emailQuotaPaused: Boolean(account.value?.security?.emailQuotaPaused),
  emailPausedUntil: account.value?.security?.emailPausedUntil ?? null,
  authMethodCount: account.value?.security?.authMethodCount ?? 1,
}));

const securityNotices = computed(() => {
  if (!account.value) return [];
  const { email, emailVerifiedAt, emailDeliveryMode } = accountSecurity.value;
  const adminEmailRequired =
    auth.state.isAdmin &&
    !meetsAdminEmailRequirement({
      emailVerified: Boolean(email && emailVerifiedAt),
      isPrimaryOwner: auth.state.profile?.isPrimaryOwner,
      emailDeliveryMode,
    });
  return accountSecurityNotices({
    security: accountSecurity.value,
    passkeys: account.value.passkeys,
    identities: account.value.identities,
    adminEmailRequired,
  });
});
const hasMobileFloatingAlert = computed(() =>
  Boolean(account.value && (restriction.value || securityNotices.value.length)),
);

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
  () => [
    auth.state.checking,
    auth.state.authenticated,
    auth.state.status,
    auth.state.loggingOut,
  ],
  ([checking, authenticated, status, loggingOut]) => {
    if (
      !import.meta.env.SSR &&
      !checking &&
      !authenticated &&
      status !== "error" &&
      status !== "disabled" &&
      !loggingOut
    ) {
      auth.login({ replace: true });
    }
  },
  { immediate: true },
);

watch(
  () => [auth.state.authenticated, auth.state.profile?.id, isRestricted.value],
  ([authenticated, userId]) => {
    if (authenticated && userId) {
      void load();
    } else {
      account.value = null;
    }
  },
  { immediate: true },
);

async function handleSecurityNotice(action) {
  if (action === "email") return openEmailVerification();
  if (action === "passkey") return registerPasskey();
  if (route.name !== "security") {
    await router.push({ name: "security" });
    await nextTick();
  }
  securityView.value?.openPasswordForm();
}

function openEmailVerification() {
  if (route.name === "security") {
    securityView.value.openEmailVerification();
  } else {
    void router.push({ name: "security", query: { verifyEmail: "1" } });
  }
}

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

function handleAvatarInvalidFile(code) {
  const key =
    code === "MEDIA_TOO_LARGE"
      ? "account.errors.mediaTooLarge"
      : "account.errors.mediaUnsupportedType";
  toast.error(t(key), { duration: 4000 });
}
</script>
