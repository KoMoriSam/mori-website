<template>
  <ToastNotice
    :visible="visible"
    :title="t('common.cookies.title')"
    icon="ri-cookie-line"
    icon-class="text-primary"
    :actions="actions"
  >
    <i18n-t
      keypath="common.cookies.bannerText"
      tag="p"
      class="text-xs leading-relaxed text-base-content/75"
    >
      <template #privacy>
        <RouterLink to="/privacy" class="link link-primary link-hover">
          {{ t("common.legal.privacy") }}
        </RouterLink>
      </template>
      <template #terms>
        <RouterLink to="/terms" class="link link-primary link-hover">
          {{ t("common.legal.terms") }}
        </RouterLink>
      </template>
    </i18n-t>
  </ToastNotice>
</template>

<script setup>
import { computed } from "vue";
import ToastNotice from "@/ui/feedback/ToastNotice.vue";
import { useLocale } from "@/i18n";
import { useAnnouncementStore } from "@/features/announcements/store";
import { useCookieConsentStore } from "@/core/stores/cookie-consent";

const { t } = useLocale();
const consent = useCookieConsentStore();
const announcements = useAnnouncementStore();

const isPrerenderBot =
  !import.meta.env.SSR && /HeadlessChrome|Prerender/i.test(navigator.userAgent);

const visible = computed(
  () =>
    !isPrerenderBot &&
    consent.ready &&
    !consent.hasDecided &&
    !consent.modalOpen &&
    !announcements.overlayMode,
);

const actions = computed(() => [
  {
    key: "customize",
    label: t("common.cookies.customize"),
    variant: "ghost",
    onClick: () => consent.openModal(),
  },
  {
    key: "essential",
    label: t("common.cookies.essentialOnly"),
    onClick: () => consent.acceptEssential(),
  },
  {
    key: "accept",
    label: t("common.cookies.acceptAll"),
    variant: "primary",
    onClick: () => consent.acceptAll(),
  },
]);
</script>
