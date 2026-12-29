<template>
  <footer data-site-footer>
    <div
      class="footer sm:grid-cols-2 lg:grid-cols-none lg:footer-horizontal bg-base-200 text-base-content p-10"
    >
      <nav v-if="analyticsAvailable">
        <h6 class="footer-title">{{ translate("common.footer.statistics") }}</h6>
        <dl
          aria-live="polite"
          class="w-full flex items-center justify-between gap-6"
        >
          <dt class="inline-flex items-center gap-1">
            <i class="ri-calendar-check-line" aria-hidden="true"></i>
            {{ translate("common.footer.visitsToday") }}
          </dt>
          <dd class="font-mono font-semibold tabular-nums text-base-content">
            {{ formatCount(todayVisits) }}
          </dd>
        </dl>
        <dl
          aria-live="polite"
          class="w-full flex items-center justify-between gap-6"
        >
          <dt class="inline-flex items-center gap-1">
            <i class="ri-global-line" aria-hidden="true"></i>
            {{ translate("common.footer.totalVisits") }}
          </dt>
          <dd class="font-mono font-semibold tabular-nums text-base-content">
            {{ formatCount(totalVisits) }}
          </dd>
        </dl>
        <dl
          aria-live="polite"
          class="w-full flex items-center justify-between gap-6"
        >
          <dt class="inline-flex items-center gap-1">
            <i class="ri-book-open-line" aria-hidden="true"></i>
            {{ translate("common.footer.totalReads") }}
          </dt>
          <dd class="font-mono font-semibold tabular-nums text-base-content">
            {{ formatCount(totalReads) }}
          </dd>
        </dl>
        <small v-if="startedAtLabel" class="mt-1 text-xs text-base-content/50">
          {{ translate("common.footer.trackedSince") }} {{ startedAtLabel }}
        </small>
        <small
          v-else-if="globalStatus === 'error'"
          class="mt-1 text-xs text-base-content/50"
        >
          {{ translate("common.footer.unavailable") }}
        </small>
      </nav>
      <nav>
        <h6 class="footer-title">{{ translate("common.footer.about") }}</h6>
        <router-link class="link link-hover" to="/changelog">
          <i class="ri-history-line" aria-hidden="true"></i>
          {{ translate("changelog.title") }}
        </router-link>
        <a
          class="link link-hover"
          href="https://github.com/KoMoriSam/mori-website"
          target="_blank"
          rel="noopener noreferrer"
        >
          <i class="ri-code-s-slash-line" aria-hidden="true"></i>
          {{ translate("common.footer.source") }}
          <i class="ri-external-link-line" aria-hidden="true"></i>
        </a>
        <a
          id="rss-feed"
          class="link link-hover"
          href="/rss.xml"
          type="application/rss+xml"
        >
          <i class="ri-rss-line" aria-hidden="true"></i>
          {{ translate("home.rss") }}
        </a>
        <small class="mt-1 text-xs text-base-content/50">
          {{ translate("common.footer.oldSiteHint") }}
          <a
            class="link link-primary link-hover"
            href="/archive/home/index.html"
            target="_blank"
          >
            {{ translate("common.footer.oldSiteLink") }}
            <i class="ri-external-link-line" aria-hidden="true"></i>
          </a>
        </small>
      </nav>
      <nav>
        <h6 class="footer-title">{{ translate("common.footer.legal") }}</h6>
        <router-link class="link link-hover" to="/privacy">
          <i class="ri-shield-check-line" aria-hidden="true"></i>
          {{ translate("common.legal.privacy") }}
        </router-link>
        <router-link class="link link-hover" to="/terms">
          <i class="ri-file-text-line" aria-hidden="true"></i>
          {{ translate("common.legal.terms") }}
        </router-link>
        <router-link class="link link-hover" to="/licenses">
          <i class="ri-scales-3-line" aria-hidden="true"></i>
          {{ translate("licenses.title") }}
        </router-link>
        <a
          class="link link-hover"
          href="https://github.com/KoMoriSam/mori-website/blob/main/LICENSE"
          target="_blank"
          rel="noopener noreferrer"
        >
          <i class="ri-certificate-2-line" aria-hidden="true"></i>
          {{ translate("licenses.projectLicense") }}
          <i class="ri-external-link-line" aria-hidden="true"></i>
        </a>
        <button
          type="button"
          class="link link-hover text-left"
          @click="cookieConsent.openModal()"
        >
          <i class="ri-cookie-line" aria-hidden="true"></i>
          {{ translate("common.cookies.footerLink") }}
        </button>
      </nav>
      <nav>
        <h6 class="footer-title">
          {{ translate("common.footer.other") }}
        </h6>
        <a
          class="link link-hover"
          href="https://github.com/KoMoriSam/mori-website/issues"
          target="_blank"
          rel="noopener noreferrer"
        >
          <i class="ri-bug-line" aria-hidden="true"></i>
          {{ translate("common.footer.issues") }}
          <i class="ri-external-link-line" aria-hidden="true"></i>
        </a>
        <a
          class="link link-hover"
          href="https://github.com/KoMoriSam/mori-website/discussions"
          target="_blank"
          rel="noopener noreferrer"
        >
          <i class="ri-discuss-line" aria-hidden="true"></i>
          {{ translate("common.footer.discussions") }}
          <i class="ri-external-link-line" aria-hidden="true"></i>
        </a>
        <a v-if="issueHref" class="link link-hover" :href="issueHref">
          <i class="ri-mail-send-line" aria-hidden="true"></i>
          {{ translate("common.footer.issueEmail") }}
        </a>
        <a v-if="feedbackHref" class="link link-hover" :href="feedbackHref">
          <i class="ri-feedback-line" aria-hidden="true"></i>
          {{ translate("common.footer.feedbackEmail") }}
        </a>
        <a v-if="securityHref" class="link link-hover" :href="securityHref">
          <i class="ri-shield-keyhole-line" aria-hidden="true"></i>
          {{ translate("common.footer.security") }}
        </a>
        <a v-if="contactHref" class="link link-hover" :href="contactHref">
          <i class="ri-mail-line" aria-hidden="true"></i>
          {{ translate("common.footer.contactEmail") }}
        </a>
      </nav>
    </div>
    <div
      class="footer sm:footer-horizontal bg-base-200 text-base-content border-base-300 border-t px-10 py-4"
    >
      <aside class="grid-flow-col items-center">
        <div>
          <img
            v-bind="getImageAttrs('/favicon.webp', '256px')"
            :alt="translate('common.footer.welcome')"
            class="h-8"
          />
        </div>
        <p>
          {{ translate("site.title") }}
          <br />
          {{ siteConfig.config.site.footerCopyright }}
        </p>
      </aside>
      <nav class="md:place-self-center md:justify-self-end">
        <div class="grid grid-flow-col gap-4">
          <a v-for="social in footerSocials" :key="social.id" class="hover:text-primary"
            :href="social.href" :aria-label="social.label">
            <i :class="`ri-${social.id}-fill text-2xl`" aria-hidden="true"></i>
          </a>
        </div>
      </nav>
    </div>
  </footer>
</template>

<script setup>
import { getImageAttrs } from "@/core/media/responsive-images";
import { useLocale } from "@/i18n";
import { formatDate, FULL_DATE_OPTIONS } from "@/i18n/format-date.js";
const { t: translate, locale: uiLocale, number: formatNumber } = useLocale();

import { computed, onMounted, ref } from "vue";
import { useRoute } from "vue-router";
import { storeToRefs } from "pinia";

import { useSiteConfigStore } from "@/core/stores/site-config";
import { useAnalyticsStore } from "@/core/stores/analytics";
import { useCookieConsentStore } from "@/core/stores/cookie-consent";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import {
  buildBugReportMailHref,
  buildSecurityPrivacyMailHref,
  buildSiteContactMailHref,
  buildSiteFeedbackMailHref,
} from "@/core/utils/contact-mail";

const route = useRoute();
const auth = useMoriAuth();
const analyticsStore = useAnalyticsStore();
const cookieConsent = useCookieConsentStore();
const siteConfig = useSiteConfigStore();
const clientOrigin = ref("https://komori.cc");
const clientUserAgent = ref("");
onMounted(() => {
  clientOrigin.value = window.location.origin;
  clientUserAgent.value = navigator.userAgent;
});
const currentPageUrl = computed(() => `${clientOrigin.value}${route.fullPath}`);
const issueHref = computed(() =>
  buildBugReportMailHref({
    recipient: siteConfig.emailAddress("issue"),
    pageUrl: currentPageUrl.value,
    locale: uiLocale.value,
    userAgent: clientUserAgent.value,
    account: auth.state.profile,
    t: translate,
  }),
);
const feedbackHref = computed(() =>
  buildSiteFeedbackMailHref({
    recipient: siteConfig.emailAddress("feedback"),
    pageUrl: currentPageUrl.value,
    locale: uiLocale.value,
    account: auth.state.profile,
    t: translate,
  }),
);
const contactHref = computed(() =>
  buildSiteContactMailHref({
    recipient: siteConfig.emailAddress("contact"),
    pageUrl: currentPageUrl.value,
    account: auth.state.profile,
    t: translate,
  }),
);
const securityHref = computed(() =>
  buildSecurityPrivacyMailHref({
    recipient: siteConfig.emailAddress("security"),
    pageUrl: currentPageUrl.value,
    account: auth.state.profile,
    scope: "security",
    t: translate,
  }),
);
const footerSocials = computed(() => [
  { id: "github", label: "GitHub" }, { id: "bilibili", label: "Bilibili" }, { id: "weibo", label: "Weibo" },
].map((item) => ({ ...item, ...siteConfig.config.socials[item.id] })).filter(({ enabled, href }) => enabled && href));
const {
  analyticsAvailable,
  globalStatus,
  startedAt,
  todayVisits,
  totalReads,
  totalVisits,
} = storeToRefs(analyticsStore);

const numberFormatter = { format: (value) => formatNumber(value) };

const formatCount = (value) => {
  return Number.isFinite(value) ? numberFormatter.format(value) : "—";
};

const startedAtLabel = computed(() => {
  if (!startedAt.value) return "";

  const date = new Date(startedAt.value);
  if (Number.isNaN(date.getTime())) return "";

  return formatDate(date, uiLocale.value, {
    ...FULL_DATE_OPTIONS,
    timeZone: "Asia/Shanghai",
  });
});
</script>
