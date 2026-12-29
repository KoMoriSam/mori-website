<template>
  <LegalPage
    eyebrow="Terms of Service"
    title-key="legal.terms.title"
    content-id="terms-of-service"
    :content="markdown"
    :related-links="relatedLinks"
  />
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import LegalPage from "@/features/legal/components/LegalPage.vue";
import { buildTermsMarkdown } from "@/features/legal/utils/build-legal-markdown";
import { useSiteConfigStore } from "@/core/stores/site-config";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import {
  buildCopyrightMailHref,
  buildSiteContactMailHref,
  buildSiteFeedbackMailHref,
} from "@/core/utils/contact-mail";
import { useLocale } from "@/i18n";

const { t, locale } = useLocale();
const siteConfig = useSiteConfigStore();
const auth = useMoriAuth();

const pageUrl = ref("https://komori.cc/terms");
onMounted(() => {
  pageUrl.value = window.location.href;
});

const relatedLinks = computed(() => [
  {
    to: "/privacy",
    label: t("common.legal.privacy"),
    icon: "ri-shield-check-line",
  },
  {
    to: "/licenses",
    label: t("licenses.title"),
    icon: "ri-scales-3-line",
  },
  ...(auth.state.authenticated
    ? [
        {
          to: "/account",
          label: t("legal.common.accountSettings"),
          icon: "ri-user-settings-line",
        },
      ]
    : []),
]);

const markdown = computed(() => {
  const contactAddress = siteConfig.emailAddress("contact");
  const feedbackAddress = siteConfig.emailAddress("feedback");
  const copyrightAddress = siteConfig.emailAddress("copyright");
  return buildTermsMarkdown({
    t,
    locale: locale.value,
    contacts: [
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
      {
        label: t("legal.common.feedbackEmail"),
        address: feedbackAddress,
        href: buildSiteFeedbackMailHref({
          recipient: feedbackAddress,
          pageUrl: pageUrl.value,
          locale: locale.value,
          account: auth.state.profile,
          t,
        }),
      },
      {
        label: t("common.contentRights.contactCopyright"),
        address: copyrightAddress,
        href: buildCopyrightMailHref({
          recipient: copyrightAddress,
          url: pageUrl.value,
          t,
        }),
      },
    ],
  });
});
</script>
