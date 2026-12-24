<template>
  <LegalPage
    eyebrow="Privacy Policy"
    title-key="legal.privacy.title"
    content-id="privacy-policy"
    :content="markdown"
    :related-links="relatedLinks"
  >
    <template #actions>
      <button type="button" class="btn" @click="consent.openModal()">
        <i class="ri-cookie-line text-base" aria-hidden="true"></i>
        {{ t("common.cookies.footerLink") }}
      </button>
    </template>
  </LegalPage>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import LegalPage from "@/features/legal/components/LegalPage.vue";
import { buildPrivacyMarkdown } from "@/features/legal/utils/build-legal-markdown";
import { useCookieConsentStore } from "@/core/stores/cookie-consent";
import { useSiteConfigStore } from "@/core/stores/site-config";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import {
  buildSecurityPrivacyMailHref,
  buildSiteContactMailHref,
} from "@/core/utils/contact-mail";
import { useLocale } from "@/i18n";

const { t, locale } = useLocale();
const consent = useCookieConsentStore();
const siteConfig = useSiteConfigStore();
const auth = useMoriAuth();

const pageUrl = ref("https://komori.cc/privacy");
onMounted(() => {
  pageUrl.value = window.location.href;
});

const relatedLinks = computed(() => [
  { to: "/terms", label: t("common.legal.terms"), icon: "ri-file-text-line" },
  {
    to: "/licenses",
    label: t("licenses.title"),
    icon: "ri-scales-3-line",
  },
  ...(auth.state.authenticated
    ? [
        {
          to: "/account/privacy",
          label: t("legal.common.accountPrivacy"),
          icon: "ri-shield-user-line",
        },
      ]
    : []),
]);

const markdown = computed(() => {
  const securityAddress = siteConfig.emailAddress("security");
  const contactAddress = siteConfig.emailAddress("contact");
  return buildPrivacyMarkdown({
    t,
    locale: locale.value,
    contacts: [
      {
        label: t("legal.common.privacyEmail"),
        address: securityAddress,
        href: buildSecurityPrivacyMailHref({
          recipient: securityAddress,
          pageUrl: pageUrl.value,
          account: auth.state.profile,
          scope: "privacy",
          t,
        }),
      },
      {
        label: t("legal.common.generalEmail"),
        address: contactAddress,
        href: buildSiteContactMailHref({
          recipient: contactAddress,
          pageUrl: pageUrl.value,
          account: auth.state.profile,
          t,
        }),
      },
    ],
  });
});
</script>
