<template>
  <aside
    v-if="visible"
    role="region"
    :aria-label="t('common.cookies.title')"
    class="fixed inset-x-4 bottom-4 z-nav sm:left-auto sm:right-6 sm:w-full sm:max-w-md"
  >
    <div class="card card-border card-sm border-base-300 bg-base-100/95 shadow-xl backdrop-blur-md">
      <div class="card-body gap-3">
        <div class="flex items-start gap-2.5">
          <i class="ri-cookie-line mt-0.5 shrink-0 text-lg text-primary" aria-hidden="true"></i>
          <div class="min-w-0 flex-1 space-y-1">
            <h2 class="text-sm font-semibold">{{ t("common.cookies.title") }}</h2>
            <p class="text-xs leading-relaxed text-base-content/75">
              {{ t("common.cookies.bannerText") }}
            </p>
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <RouterLink to="/privacy" class="link link-primary link-hover">
                {{ t("common.legal.privacy") }}
              </RouterLink>
              <RouterLink to="/terms" class="link link-primary link-hover">
                {{ t("common.legal.terms") }}
              </RouterLink>
            </div>
          </div>
        </div>
        <div class="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            @click="consent.openModal()"
          >
            {{ t("common.cookies.customize") }}
          </button>
          <button
            type="button"
            class="btn btn-sm"
            @click="consent.acceptEssential()"
          >
            {{ t("common.cookies.essentialOnly") }}
          </button>
          <button
            type="button"
            class="btn btn-primary btn-sm"
            @click="consent.acceptAll()"
          >
            {{ t("common.cookies.acceptAll") }}
          </button>
        </div>
      </div>
    </div>
  </aside>
</template>

<script setup>
import { computed } from "vue";
import { useLocale } from "@/i18n";
import { useAnnouncementStore } from "@/features/announcements/store";
import { useCookieConsentStore } from "@/core/stores/cookie-consent";

const { t } = useLocale();
const consent = useCookieConsentStore();
const announcements = useAnnouncementStore();

const isPrerenderBot =
  !import.meta.env.SSR &&
  /HeadlessChrome|Prerender/i.test(navigator.userAgent);

const visible = computed(
  () =>
    !isPrerenderBot &&
    consent.ready &&
    !consent.hasDecided &&
    !consent.modalOpen &&
    !announcements.overlayMode,
);
</script>
