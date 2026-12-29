<template>
  <main
    class="relative isolate grid min-h-dvh place-items-center overflow-x-clip bg-base-100 p-4 sm:p-6"
  >
    <AmbientBackdrop />
    <div class="w-full max-w-md space-y-4">
      <section
        class="card card-border card-md sm:card-lg bg-base-100/90 shadow-xl backdrop-blur-md"
      >
        <div class="card-body gap-4">
          <div class="flex items-center justify-between gap-2">
            <a :href="backHref" class="group flex items-center gap-1">
              <span
                class="btn btn-circle btn-ghost btn-xs group-hover:btn-active"
                aria-hidden="true"
              >
                <i class="ri-arrow-left-line text-sm"></i>
              </span>
              <span class="text-sm opacity-75">{{ t(backLabelKey) }}</span>
            </a>

            <div class="flex items-center gap-1">
              <PreferenceMenus />
            </div>
          </div>

          <div class="flex items-center gap-3">
            <img
              :src="'/favicon.webp'"
              width="40"
              height="40"
              alt=""
              class="size-10 shrink-0"
            />
            <div class="min-w-0">
              <p class="truncate text-xs opacity-65">
                {{ t("authCenter.brand") }}
              </p>
              <h1 class="font-serif text-xl font-bold tracking-tight">
                {{ pageTitle }}
              </h1>
            </div>
          </div>

          <div
            v-if="loading"
            class="flex items-center gap-2 py-8 text-sm opacity-75"
            role="status"
          >
            <span
              class="loading loading-spinner loading-sm"
              aria-hidden="true"
            ></span>
            <span>{{ t("authCenter.loading") }}</span>
          </div>

          <RouterView
            v-else
            :bootstrap="bootstrap"
            :flow="flowParams"
            :legal-links="legalLinks"
            @refresh-bootstrap="loadBootstrap({ silent: true })"
            @clear-disabled-notice="clearDisabledNotice"
            @refresh-outbox="loadDevOutbox"
            @title-change="titleKeyOverride = $event || ''"
          />
        </div>
      </section>

      <footer
        class="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-base-content/60"
      >
        <a
          :href="legalLinks.privacy"
          target="_blank"
          rel="noopener noreferrer"
          class="link link-hover"
        >
          {{ t("common.legal.privacy") }}
        </a>
        <span aria-hidden="true">·</span>
        <a
          :href="legalLinks.terms"
          target="_blank"
          rel="noopener noreferrer"
          class="link link-hover"
        >
          {{ t("common.legal.terms") }}
        </a>
      </footer>

      <details
        v-if="isDev"
        class="collapse collapse-arrow border-base-300 bg-base-100/90 border backdrop-blur-md"
        @toggle="onDevToggle"
      >
        <summary
          class="collapse-title flex items-center gap-2 text-xs font-semibold"
        >
          <span class="badge badge-soft badge-warning badge-xs">DEV</span>
          <span>{{ t("authCenter.dev.outboxTitle") }}</span>
        </summary>
        <div class="collapse-content space-y-2 text-xs">
          <div class="flex justify-end">
            <button
              type="button"
              class="btn btn-ghost btn-xs"
              @click="loadDevOutbox"
            >
              <i class="ri-refresh-line" aria-hidden="true"></i>
              {{ t("authCenter.dev.refresh") }}
            </button>
          </div>
          <p v-if="!outbox.length" class="opacity-65">
            {{ t("authCenter.dev.empty") }}
          </p>
          <ul v-else class="list bg-base-200/60 rounded-box">
            <li
              v-for="item in outbox"
              :key="item.id"
              class="list-row items-center"
            >
              <div class="list-col-grow min-w-0">
                <div class="truncate font-mono">{{ item.email }}</div>
                <div class="opacity-65">{{ item.kind }}</div>
              </div>
              <button
                type="button"
                class="btn btn-xs font-mono"
                @click="copyCode(item.code)"
              >
                {{
                  copiedCode === item.code
                    ? t("authCenter.dev.copied")
                    : item.code
                }}
              </button>
              <span v-if="item.used" class="badge badge-ghost badge-xs">
                {{ t("authCenter.dev.used") }}
              </span>
            </li>
          </ul>
        </div>
      </details>
    </div>
  </main>
  <Toast />
</template>

<script setup>
import { computed, onMounted, ref, watch, watchEffect } from "vue";
import { useRoute, useRouter } from "vue-router";
import AmbientBackdrop from "@/ui/display/AmbientBackdrop.vue";
import PreferenceMenus from "@/ui/controls/PreferenceMenus.vue";
import Toast from "@/ui/feedback/Toast.vue";
import { useAuthNotice } from "@/features/auth/composables/useAuthNotice";
import { useGlobalStorage } from "@/core/composables/storage/useGlobalStorage";
import { useLocale } from "@/i18n";
import { normalizeLocale } from "@/i18n/locale.js";
import { siteConfigDefaults } from "@/core/constants/site-config";
import { useThemeStore } from "@/core/stores/theme";
import { SITE_THEME_NAMES } from "@/core/utils/layout/site-theme.js";
import {
  isAuthGuardedPath,
  resolveSafeReturnPath,
} from "../../shared/auth-routes.js";
import { authRequest, DEV_OUTBOX_URL } from "./api.js";

const isDev = import.meta.env.DEV;
const defaultContactEmail = siteConfigDefaults.emails.feedback.enabled
  ? siteConfigDefaults.emails.feedback.address
  : "";

const route = useRoute();
const router = useRouter();
const showAuthNotice = useAuthNotice();
const localeService = useLocale();
const { t, locale, switchLocale } = localeService;
const themeStore = useThemeStore();
const { info } = useGlobalStorage();

const loading = ref(true);
const bootstrap = ref(null);
const outbox = ref([]);
const copiedCode = ref("");
const titleKeyOverride = ref("");

const flowParams = computed(() => ({
  challenge:
    typeof route.query.challenge === "string" ? route.query.challenge : "",
  returnTo: typeof route.query.return === "string" ? route.query.return : "/",
  pending: typeof route.query.pending === "string" ? route.query.pending : "",
  disabled:
    typeof route.query.disabled === "string" ? route.query.disabled : "",
  switchAccount: route.query.switch === "1",
  reauthorize: route.query.reauthorize === "1",
  error: typeof route.query.error === "string" ? route.query.error : "",
}));

const canReturnToGuarded = computed(() => {
  if (loading.value) {
    return flowParams.value.switchAccount && !route.query.auth_error;
  }
  return (
    Boolean(bootstrap.value?.session) &&
    !bootstrap.value.session.needsOnboarding &&
    (flowParams.value.switchAccount || Boolean(bootstrap.value?.pendingOAuth))
  );
});

const siteOrigin = computed(
  () =>
    bootstrap.value?.siteOrigin ||
    (isDev ? window.location.origin : "https://komori.cc"),
);

const legalLinks = computed(() => ({
  privacy: `${siteOrigin.value}/privacy`,
  terms: `${siteOrigin.value}/terms`,
}));

const backHref = computed(
  () =>
    `${siteOrigin.value}${resolveSafeReturnPath(flowParams.value.returnTo, {
      allowGuarded: canReturnToGuarded.value,
    })}`,
);

const backLabelKey = computed(() =>
  isAuthGuardedPath(flowParams.value.returnTo) && !canReturnToGuarded.value
    ? "authCenter.backToHome"
    : "authCenter.backToSite",
);

watch(
  () => route.name,
  () => {
    titleKeyOverride.value = "";
  },
);

const pageTitle = computed(() => {
  if (titleKeyOverride.value) return t(titleKeyOverride.value);
  const titles = {
    login: "authCenter.login.title",
    register: "authCenter.register.title",
    "forgot-password": "authCenter.forgot.title",
    complete: "authCenter.complete.title",
  };
  return t(titles[route.name] || "authCenter.login.title");
});

watchEffect(() => {
  document.documentElement.dataset.theme = themeStore.resolvedTheme;
});

watchEffect(() => {
  document.documentElement.lang = locale.value;
});

watch(
  [pageTitle, locale],
  () => {
    document.title = `${pageTitle.value} · ${t("authCenter.brand")}`;
  },
  { immediate: true },
);

async function initPreferences() {
  await localeService.restoreLocale(info);
  const params = new URLSearchParams(window.location.search);
  const queryLocale = normalizeLocale(params.get("locale"));
  if (queryLocale && queryLocale !== locale.value) {
    await switchLocale(queryLocale, { save: false });
  }
  const queryTheme = params.get("theme");
  if (
    queryTheme &&
    SITE_THEME_NAMES.includes(queryTheme) &&
    queryTheme !== themeStore.resolvedTheme
  ) {
    themeStore.setTheme(queryTheme);
  }
}

async function loadBootstrap({ silent = false } = {}) {
  if (!silent) loading.value = true;
  const disabledParam = flowParams.value.disabled;
  try {
    const params = new URLSearchParams();
    if (flowParams.value.challenge)
      params.set("challenge", flowParams.value.challenge);
    if (flowParams.value.pending)
      params.set("pending", flowParams.value.pending);
    if (disabledParam) params.set("disabled", disabledParam);
    const data = await authRequest(`/bootstrap?${params}`);
    bootstrap.value = {
      ...data,
      contactEmail: data.contactEmail || defaultContactEmail,
    };
    if (disabledParam && route.query.disabled === disabledParam) {
      const { disabled: _consumed, ...rest } = route.query;
      void router.replace({ query: rest, hash: route.hash });
    }
  } catch {
    if (!silent || !bootstrap.value) {
      bootstrap.value = {
        siteOrigin: isDev ? window.location.origin : "https://komori.cc",
        challengeValid: Boolean(flowParams.value.challenge),
        avatarUploadAvailable: false,
        emailDeliveryAvailable: false,
        emailDeliveryMode: "none",
        emailQuotaPaused: false,
        providers: [],
        pendingOAuth: null,
        disabledNotice: null,
        contactEmail: defaultContactEmail,
        session: null,
        accounts: [],
      };
    }
  } finally {
    if (!silent) loading.value = false;
  }
}

function clearDisabledNotice() {
  if (bootstrap.value?.disabledNotice) {
    bootstrap.value = { ...bootstrap.value, disabledNotice: null };
  }
}

async function loadDevOutbox() {
  if (!isDev) return;
  try {
    const response = await fetch(DEV_OUTBOX_URL, { cache: "no-store" });
    if (response.ok) {
      const data = await response.json();
      outbox.value = data.items || [];
    }
  } catch {
    /* Dev helper only. */
  }
}

function onDevToggle(event) {
  if (event.target?.open) void loadDevOutbox();
}

async function copyCode(code) {
  try {
    await navigator.clipboard.writeText(code);
    copiedCode.value = code;
    window.setTimeout(() => {
      if (copiedCode.value === code) copiedCode.value = "";
    }, 1500);
  } catch {
    /* Clipboard optional. */
  }
}

function showReturnNotice() {
  const { auth_error: failure, auth_linked: linked, ...query } = route.query;
  if (typeof failure !== "string" && typeof linked !== "string") return;
  showAuthNotice({ failure, linked });
  void router.replace({ query, hash: route.hash });
}

onMounted(() => {
  void initPreferences()
    .catch((error) =>
      console.error("Auth preferences could not be restored", error),
    )
    .then(showReturnNotice);
  void loadBootstrap();
  if (isDev) void loadDevOutbox();
});
</script>
