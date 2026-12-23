<template>
  <slot v-if="state.isAdmin && !needsVerifiedEmail" />
  <main
    v-else
    class="relative isolate grid min-h-dvh place-items-center overflow-x-clip bg-base-100 p-4 sm:p-6"
  >
    <AmbientBackdrop />
    <div class="w-full max-w-md space-y-4">
      <section
        class="card card-border card-md sm:card-lg bg-base-100/90 shadow-xl backdrop-blur-md"
      >
        <div class="card-body gap-4">
          <div class="flex items-center justify-between gap-2">
            <RouterLink to="/" class="group flex items-center gap-1">
              <span
                class="btn btn-circle btn-ghost btn-xs group-hover:btn-active"
                aria-hidden="true"
              >
                <i class="ri-arrow-left-line text-sm"></i>
              </span>
              <span class="text-sm opacity-75">{{ t("admin.home") }}</span>
            </RouterLink>

            <div class="flex items-center gap-1">
              <PreferenceMenus />
            </div>
          </div>

          <div class="flex items-center gap-3">
            <img
              src="/favicon.webp"
              width="40"
              height="40"
              alt=""
              class="size-10 shrink-0"
            />
            <div class="min-w-0">
              <p class="truncate text-xs opacity-65">
                {{ t("site.title").split("|", 1)[0].trim() }}
              </p>
              <h1 class="font-serif text-xl font-bold tracking-tight">
                {{ t("admin.title") }}
              </h1>
            </div>
          </div>

          <div
            v-if="
              state.checking ||
              (!local &&
                !state.authenticated &&
                state.status !== 'error' &&
                state.status !== 'disabled')
            "
            role="status"
            class="flex items-center gap-2 py-6 text-sm opacity-75"
          >
            <span
              class="loading loading-spinner loading-sm"
              aria-hidden="true"
            ></span>
            <span>{{ t("auth.checking") }}</span>
          </div>

          <div v-else-if="state.status === 'error'" class="space-y-3">
            <div role="alert" class="alert alert-error alert-soft text-sm">
              <i
                class="ri-error-warning-line shrink-0 text-lg"
                aria-hidden="true"
              ></i>
              <span>{{ t("admin.failed") }}</span>
            </div>
            <button type="button" class="btn w-full" @click="retry">
              {{ t("auth.retry") }}
            </button>
          </div>

          <div v-else-if="state.authenticated && state.restriction">
            <AccountDisabledNotice
              context="session"
              scope="admin"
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
                <button
                  v-if="!local"
                  type="button"
                  class="btn btn-outline border-base-300 w-full"
                  @click="login({ switchAccount: true })"
                >
                  <i class="ri-user-shared-line text-base" aria-hidden="true"></i>
                  <span>{{ t("auth.switchAccount") }}</span>
                </button>
                <button
                  type="button"
                  class="btn btn-ghost w-full"
                  @click="logout"
                >
                  <i
                    class="ri-logout-box-r-line text-base"
                    aria-hidden="true"
                  ></i>
                  <span>{{ t("auth.logout") }}</span>
                </button>
              </template>
            </AccountDisabledNotice>
          </div>

          <div v-else-if="needsVerifiedEmail" class="space-y-3">
            <p class="text-sm">{{ t("admin.emailVerificationRequired") }}</p>
            <RouterLink to="/account/security" class="btn btn-primary w-full">
              {{ t("auth.verifyEmailAction") }}
            </RouterLink>
          </div>

          <div v-else class="space-y-4">
            <p class="text-sm opacity-75">
              {{
                t(
                  state.authenticated
                    ? "admin.forbidden"
                    : "admin.loginRequired",
                )
              }}
            </p>

            <div class="space-y-2">
              <LoginButton
                v-if="local && !state.authenticated"
                class="w-full"
                :login-action="() => login({ fixture: 'admin' })"
                :label="t('admin.localLogin')"
              />
              <template v-if="!local && state.authenticated">
                <button
                  type="button"
                  class="btn btn-primary w-full"
                  @click="login({ switchAccount: true })"
                >
                  <i
                    class="ri-user-shared-line text-base"
                    aria-hidden="true"
                  ></i>
                  <span>{{ t("auth.switchAccount") }}</span>
                </button>
                <button
                  type="button"
                  class="btn btn-outline border-base-300 w-full"
                  @click="logout"
                >
                  <i
                    class="ri-logout-box-r-line text-base"
                    aria-hidden="true"
                  ></i>
                  <span>{{ t("auth.logout") }}</span>
                </button>
              </template>
            </div>
          </div>
        </div>
      </section>

      <details
        v-if="local && !state.checking"
        class="collapse collapse-arrow border-base-300 bg-base-100/90 border backdrop-blur-md"
        open
      >
        <summary
          class="collapse-title flex items-center gap-2 text-xs font-semibold"
        >
          <span class="badge badge-soft badge-warning badge-xs">DEV</span>
          <span>{{ t("auth.devSwitcher.title") }}</span>
        </summary>
        <div class="collapse-content">
          <DevAccountSwitcher />
        </div>
      </details>
    </div>
  </main>
</template>

<script setup>
import { computed, defineAsyncComponent, watch } from "vue";
import { meetsAdminEmailRequirement } from "../../../../shared/email-access.js";
import AccountDisabledNotice from "@/features/auth/components/AccountDisabledNotice.vue";
import AmbientBackdrop from "@/ui/display/AmbientBackdrop.vue";
import PreferenceMenus from "@/ui/controls/PreferenceMenus.vue";
import LoginButton from "@/features/auth/components/LoginButton.vue";
import { useSiteConfigStore } from "@/core/stores/site-config";
import { buildAccountDisabledMailHref } from "@/core/utils/contact-mail";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { useLocale } from "@/i18n";

const { state, login, logout, retry } = useMoriAuth();
const siteConfig = useSiteConfigStore();
const { t, date } = useLocale();
const local = import.meta.env.DEV;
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
const needsVerifiedEmail = computed(
  () => state.isAdmin && !meetsAdminEmailRequirement(state.profile),
);
const DevAccountSwitcher = local
  ? defineAsyncComponent(
      () => import("@/features/auth/components/DevAccountSwitcher.vue"),
    )
  : null;

watch(
  () => [state.checking, state.authenticated, state.status, state.loggingOut],
  ([checking, authenticated, status, loggingOut]) => {
    if (
      !import.meta.env.SSR &&
      !local &&
      !checking &&
      !authenticated &&
      status !== "error" &&
      status !== "disabled" &&
      !loggingOut
    ) {
      login({ replace: true });
    }
  },
  { immediate: true },
);
</script>
