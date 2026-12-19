<template>
  <section
    class="space-y-3.5 sm:space-y-5"
    aria-labelledby="admin-overview-title"
  >
    <header
      class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:items-end sm:gap-4"
    >
      <div class="min-w-0">
        <p
          lang="en"
          class="mb-1.5 hidden text-xs font-semibold tracking-widest text-base-content/60 uppercase sm:block"
        >
          Overview
        </p>
        <h1
          id="admin-overview-title"
          class="font-serif text-2xl font-bold tracking-tight sm:text-3xl"
        >
          {{ t("admin.overview") }}
        </h1>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="btn btn-outline border-base-300"
          :disabled="loading"
          @click="load"
        >
          <i class="ri-refresh-line text-base" aria-hidden="true"></i
          >{{ t("admin.refresh") }}
        </button>
      </div>
    </header>
    <StateNotice :error="error" />
    <div class="grid grid-cols-2 gap-2.5 sm:gap-4 xl:grid-cols-4">
      <MetricCard
        :label="t('admin.totalVisits')"
        :value="analytics?.totals.visits"
        icon="ri-eye-line"
        :change="week?.change.visits"
        :points="spark('visits')"
        featured
      >
        <template v-if="week" #detail
          ><span class="text-base-content/65"
            >{{ t("admin.days", { count: 7 }) }} ·
            {{ number(week.visits) }}</span
          ></template
        >
      </MetricCard>
      <MetricCard
        :label="t('admin.totalReads')"
        :value="analytics?.totals.reads"
        icon="ri-book-open-line"
        :change="week?.change.reads"
        :points="spark('reads')"
      >
        <template v-if="week" #detail
          ><span class="text-base-content/65"
            >{{ t("admin.days", { count: 7 }) }} ·
            {{ number(week.reads) }}</span
          ></template
        >
      </MetricCard>
      <MetricCard
        :label="t('admin.registeredUsers')"
        :value="users?.stats.users"
        icon="ri-group-line"
      >
        <template #detail>
          <div
            class="flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-0.5"
          >
            <span v-if="users" class="inline-flex items-center gap-1.5"
              ><span class="status status-success"></span
              >{{ t("admin.sessions") }} ·
              {{ number(users.stats.activeSessions) }}</span
            >
            <RouterLink class="link link-hover" :to="{ name: 'admin-users' }">
              {{ t("admin.sections.users") }}
              <i class="ri-arrow-right-line" aria-hidden="true"></i
            ></RouterLink>
          </div>
        </template>
      </MetricCard>
      <MetricCard
        :label="t('admin.activeNotices')"
        :value="announcements?.counts.active"
        icon="ri-megaphone-line"
      >
        <template #detail>
          <div
            class="flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-0.5"
          >
            <span v-if="announcements"
              >{{ t("admin.announcementStatus.scheduled") }} ·
              {{ number(announcements.counts.scheduled) }}</span
            >
            <RouterLink class="link link-hover" :to="newAnnouncementRoute">
              {{ t("admin.newAnnouncement") }}
              <i class="ri-arrow-right-line" aria-hidden="true"></i
            ></RouterLink>
          </div>
        </template>
      </MetricCard>
    </div>
    <div v-if="analytics" class="grid gap-3.5 sm:gap-5 xl:grid-cols-12">
      <DailyTrendChart
        v-model="days"
        :rows="analytics.daily.slice(-days)"
        :windows="[7, 30]"
        :height="280"
        class="xl:col-span-8"
      >
        <template #actions>
          <RouterLink
            class="btn btn-ghost btn-square btn-sm"
            :to="{ name: 'admin-analytics' }"
            :aria-label="t('admin.sections.analytics')"
            :title="t('admin.sections.analytics')"
          >
            <i class="ri-arrow-right-up-line text-base" aria-hidden="true"></i>
          </RouterLink>
        </template>
      </DailyTrendChart>
      <ContentShareChart
        :totals="analytics.contentTotals"
        class="xl:col-span-4"
      />
    </div>
    <div
      class="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-base-300/70 pb-2.5 sm:gap-x-4 sm:pb-3"
    >
      <h2 class="font-serif text-base font-semibold">
        {{ t("admin.quickLinks") }}
      </h2>
      <nav class="flex flex-wrap gap-2" :aria-label="t('admin.quickLinks')">
        <RouterLink
          v-for="link in visibleLinks"
          :key="link.label"
          :to="link.to"
          class="btn btn-sm btn-outline border-base-300 bg-base-100"
        >
          <i
            :class="link.icon"
            class="text-sm text-primary"
            aria-hidden="true"
          ></i
          >{{ t(link.label) }}
        </RouterLink>
      </nav>
    </div>
    <div class="grid gap-3.5 sm:gap-5 lg:grid-cols-2">
      <section class="card card-border card-sm sm:card-md min-w-0 bg-base-100">
        <div class="card-body gap-0">
          <div class="mb-3 flex items-center justify-between gap-2">
            <h2 class="card-title font-serif">
              {{ t("admin.recentAnnouncements") }}
            </h2>
            <RouterLink
              :to="{ name: 'admin-announcements' }"
              class="btn btn-ghost btn-square btn-sm"
              :aria-label="t('admin.sections.announcements')"
              ><i
                class="ri-arrow-right-up-line text-base"
                aria-hidden="true"
              ></i
            ></RouterLink>
          </div>
          <ul v-if="recent.length" class="list">
            <li
              v-for="item in recent"
              :key="item.id"
              class="list-row items-center px-0"
            >
              <RouterLink
                :to="{ name: 'admin-announcements', query: { edit: item.id } }"
                class="list-col-grow link link-hover min-w-0 wrap-anywhere text-sm font-medium"
                >{{ item.title }}</RouterLink
              >
              <span
                class="badge badge-soft badge-sm shrink-0"
                :class="statusStyle[item.status]"
                >{{ t("admin.announcementStatus." + item.status) }}</span
              >
            </li>
          </ul>
          <p v-else class="py-8 text-center text-sm text-base-content/65">
            {{ t(loading ? "admin.loading" : "admin.empty") }}
          </p>
        </div>
      </section>
      <section class="card card-border card-sm sm:card-md min-w-0 bg-base-100">
        <div class="card-body gap-0">
          <div class="mb-3 flex items-center justify-between gap-2">
            <h2 class="card-title font-serif">{{ t("admin.topFive") }}</h2>
            <RouterLink
              :to="{ name: 'admin-analytics' }"
              class="btn btn-ghost btn-square btn-sm"
              :aria-label="t('admin.sections.analytics')"
              ><i
                class="ri-arrow-right-up-line text-base"
                aria-hidden="true"
              ></i
            ></RouterLink>
          </div>
          <ReadingRanking :rows="ranking" />
        </div>
      </section>
    </div>
    <section class="card card-border card-sm sm:card-md min-w-0 bg-base-100">
      <div class="card-body gap-0">
        <div class="mb-3 flex items-center justify-between gap-2">
          <h2 class="card-title font-serif">{{ t("admin.recentAudit") }}</h2>
          <RouterLink
            :to="{ name: 'admin-audit' }"
            class="btn btn-ghost btn-square btn-sm"
            :aria-label="t('admin.sections.audit')"
            ><i class="ri-arrow-right-up-line text-base" aria-hidden="true"></i
          ></RouterLink>
        </div>
        <ul v-if="recentAudit.length" class="list">
          <li
            v-for="entry in recentAudit"
            :key="entry.id"
            class="list-row items-center px-0 max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:gap-x-2 max-sm:gap-y-1"
          >
            <span class="badge badge-soft badge-sm shrink-0">{{
              t("admin.auditResources." + entry.resource)
            }}</span>
            <div
              class="list-col-grow flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 max-sm:order-3 max-sm:w-full"
            >
              <span class="badge badge-ghost badge-sm font-mono">{{
                entry.action
              }}</span>
              <span
                v-if="entry.summary"
                class="min-w-0 wrap-anywhere font-medium"
                >{{ entry.summary }}</span
              >
              <span
                v-if="entry.targetId"
                class="font-mono text-xs text-base-content/55 wrap-anywhere"
                >{{ entry.targetId }}</span
              >
            </div>
            <span
              class="text-xs text-base-content/60 tabular-nums max-sm:order-2 max-sm:ms-auto"
              >@{{ entry.actorLogin }} ·
              {{ date(entry.createdAt, dateFormat) }}</span
            >
          </li>
        </ul>
        <p v-else class="py-6 text-center text-sm text-base-content/65">
          {{ t(loading ? "admin.loading" : "admin.empty") }}
        </p>
      </div>
    </section>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import { useLocale } from "@/i18n";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { useAdminRequest } from "@/features/admin/composables/useAdminRequest";
import { useAdminRankings } from "@/features/admin/composables/useAdminRankings";
import StateNotice from "@/features/admin/components/StateNotice.vue";
import MetricCard from "@/features/admin/components/MetricCard.vue";
import ContentShareChart from "@/features/admin/components/ContentShareChart.vue";
import DailyTrendChart from "@/features/admin/components/DailyTrendChart.vue";
import ReadingRanking from "@/features/admin/components/ReadingRanking.vue";
import { newAnnouncementRoute } from "@/features/admin/navigation";

const { t, number, date } = useLocale();
const { can } = useMoriAuth();
const statusStyle = {
  active: "badge-success",
  scheduled: "badge-info",
  expired: "badge-ghost",
};
const dateFormat = {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
};
const statsRequest = useAdminRequest();
const userRequest = useAdminRequest();
const noticeRequest = useAdminRequest();
const auditRequest = useAdminRequest();
const { result: analytics } = statsRequest;
const { result: users } = userRequest;
const { result: announcements } = noticeRequest;
const { result: audit } = auditRequest;
const requests = [statsRequest, userRequest, noticeRequest, auditRequest];
const loading = computed(() => requests.some(({ busy }) => busy.value));
const error = computed(
  () => requests.find(({ error }) => error.value)?.error.value,
);
const days = ref(30);
const { resolve } = useAdminRankings();
const week = computed(() =>
  analytics.value?.periods.find(({ days }) => days === 7),
);
const spark = (key) => analytics.value?.daily.slice(-7).map((row) => row[key]);
const recent = computed(
  () =>
    announcements.value?.items
      .toSorted((a, b) => b.startsAt.localeCompare(a.startsAt))
      .slice(0, 5) ?? [],
);
const recentAudit = computed(() => (audit.value?.logs ?? []).slice(0, 5));
const ranking = computed(() =>
  analytics.value
    ? [
        ...resolve(analytics.value.articles, "articles"),
        ...resolve(analytics.value.novels, "novels"),
      ]
        .sort((a, b) => b.reads - a.reads)
        .slice(0, 5)
    : [],
);
const links = [
  {
    label: "admin.newAnnouncement",
    icon: "ri-add-line",
    to: newAnnouncementRoute,
  },
  {
    label: "admin.sections.comments",
    icon: "ri-chat-3-line",
    to: { name: "admin-comments" },
  },
  {
    label: "admin.sections.games",
    icon: "ri-gamepad-line",
    to: { name: "admin-games" },
  },
  {
    label: "admin.slides",
    icon: "ri-slideshow-3-line",
    to: { name: "admin-site-config", hash: "#slides" },
    capability: "admin.siteConfig",
  },
  {
    label: "admin.editHomeNote",
    icon: "ri-sticky-note-line",
    to: { name: "admin-site-config", hash: "#site" },
    capability: "admin.siteConfig",
  },
  {
    label: "admin.sections.users",
    icon: "ri-user-settings-line",
    to: { name: "admin-users" },
  },
  {
    label: "admin.sections.system",
    icon: "ri-cpu-line",
    to: { name: "admin-system" },
    capability: "admin.system",
  },
];
const visibleLinks = computed(() =>
  links.filter((link) => !link.capability || can(link.capability)),
);
function load() {
  void statsRequest.run("analytics?days=30");
  void userRequest.run("users");
  void noticeRequest.run("announcements");
  void auditRequest.run("audit?page=1");
}
onMounted(load);
</script>
