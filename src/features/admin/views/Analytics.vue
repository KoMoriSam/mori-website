<template>
  <section
    class="space-y-3.5 sm:space-y-5"
    aria-labelledby="admin-analytics-title"
  >
    <header
      class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:items-end sm:gap-4"
    >
      <div class="min-w-0">
        <p
          lang="en"
          class="mb-1.5 hidden text-xs font-semibold tracking-widest text-base-content/60 uppercase sm:block"
        >
          Traffic &amp; Reading
        </p>
        <h1
          id="admin-analytics-title"
          class="font-serif text-2xl font-bold tracking-tight sm:text-3xl"
        >
          {{ t("admin.sections.analytics") }}
        </h1>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="btn btn-outline border-base-300"
          :disabled="busy"
          @click="load"
        >
          <i class="ri-refresh-line text-base" aria-hidden="true"></i
          >{{ t("admin.refresh") }}
        </button>
      </div>
    </header>
    <StateNotice :error="error" :loading="busy && !result" />
    <template v-if="result">
      <div class="grid grid-cols-2 gap-2.5 sm:gap-4 xl:grid-cols-4">
        <MetricCard v-for="metric in metrics" :key="metric.key" v-bind="metric">
          <template v-if="metric.key === 'today'" #detail
            >{{ t("admin.reads") }} · {{ number(periods[1].reads) }}</template
          >
        </MetricCard>
      </div>
      <DailyTrendChart
        v-model="days"
        :rows="windowRows"
        :windows="adminAnalyticsWindows"
      />
      <div class="grid items-start gap-3.5 sm:gap-5 xl:grid-cols-12">
        <ContentShareChart :totals="result.contentTotals" class="xl:col-span-4">
          <dl class="mt-4 space-y-2 border-t border-base-300/70 pt-4 text-xs">
            <div class="flex justify-between gap-3">
              <dt>{{ t("admin.startedAt") }}</dt>
              <dd>{{ date(result.totals.startedAt) }}</dd>
            </div>
            <div
              v-for="metric in ['visits', 'reads']"
              :key="metric"
              class="flex justify-between gap-3"
            >
              <dt>{{ t("admin.average." + metric) }}</dt>
              <dd class="tabular-nums">
                {{
                  number(
                    windowRows.reduce((total, row) => total + row[metric], 0) /
                      windowRows.length,
                    fraction,
                  )
                }}
              </dd>
            </div>
          </dl>
        </ContentShareChart>
        <section
          class="card card-border card-sm sm:card-md min-w-0 bg-base-100 xl:col-span-8"
        >
          <div class="card-body gap-0">
            <div
              class="mb-3 flex flex-wrap items-center justify-between gap-2 min-h-9"
            >
              <h2 class="card-title font-serif">{{ t("admin.popular") }}</h2>
              <button
                type="button"
                class="btn btn-outline btn-sm border-base-300"
                :disabled="!filtered.length"
                @click="downloadRanking"
              >
                <i class="ri-download-2-line text-sm" aria-hidden="true"></i
                >{{ t("admin.exportRankingCsv") }}
              </button>
            </div>
            <div class="mb-2 space-y-2.5">
              <div class="border-b border-base-300">
                <div
                  class="-mb-px flex max-w-full min-w-0 items-center overflow-x-auto scrollbar-none [&::-webkit-scrollbar]:hidden"
                >
                  <div class="tabs tabs-border tabs-sm flex-nowrap">
                    <button
                      v-for="[kind, label] in rankingTabs"
                      :key="kind"
                      type="button"
                      class="tab shrink-0 whitespace-nowrap"
                      :class="{ 'tab-active font-medium': kind === ranking }"
                      :aria-pressed="kind === ranking"
                      @click="ranking = kind"
                    >
                      {{ t(label) }}
                    </button>
                  </div>
                </div>
              </div>
              <div class="flex flex-wrap items-center justify-between gap-2">
                <label
                  class="inline-flex cursor-pointer items-center gap-1.5 text-xs text-base-content/75"
                >
                  <input
                    v-model="includeZero"
                    type="checkbox"
                    class="checkbox checkbox-sm"
                  />
                  {{ t("admin.showZeroReads") }}
                </label>
                <label class="input input-sm w-full sm:w-56">
                  <i
                    class="ri-search-line text-sm text-base-content/55"
                    aria-hidden="true"
                  ></i>
                  <input
                    v-model.trim="query"
                    class="min-w-0 flex-1"
                    type="search"
                    :aria-label="t('admin.searchContent')"
                    :placeholder="t('admin.searchContent')"
                  />
                </label>
              </div>
            </div>
            <div class="max-h-136 overflow-y-auto pe-1">
              <ReadingRanking
                :rows="filtered"
                :maximum="rankingRows[0]?.reads"
                sortable
              />
            </div>
          </div>
        </section>
      </div>
      <details
        class="collapse collapse-arrow border border-base-300 bg-base-100"
      >
        <summary class="collapse-title font-serif text-lg font-semibold">
          {{ t("admin.dailyTable") }}
        </summary>
        <div class="collapse-content">
          <div class="flex justify-end border-t border-base-300/70 pt-3">
            <button
              type="button"
              class="btn btn-outline btn-sm border-base-300"
              :disabled="!windowRows.length"
              @click="downloadDaily"
            >
              <i class="ri-download-2-line text-sm" aria-hidden="true"></i
              >{{ t("admin.exportCsv") }}
            </button>
          </div>
          <div class="mt-2 max-h-85 overflow-auto">
            <table class="table table-sm tabular-nums">
              <thead>
                <tr>
                  <SortHeader
                    :sort="dailySort"
                    column="date"
                    :label="t('admin.date')"
                  />
                  <SortHeader
                    :sort="dailySort"
                    column="visits"
                    :label="t('admin.visits')"
                    align="end"
                    class="text-end"
                  />
                  <SortHeader
                    :sort="dailySort"
                    column="reads"
                    :label="t('admin.reads')"
                    align="end"
                    class="text-end"
                  />
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in sortedDailyRows" :key="row.date">
                  <th scope="row" class="whitespace-nowrap">{{ row.date }}</th>
                  <td class="whitespace-nowrap text-end">
                    {{ number(row.visits) }}
                  </td>
                  <td class="whitespace-nowrap text-end">
                    {{ number(row.reads) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </details>
    </template>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import { useLocale } from "@/i18n";
import { useAdminRequest } from "@/features/admin/composables/useAdminRequest";
import { useAdminRankings } from "@/features/admin/composables/useAdminRankings";
import { useTableSort } from "@/features/admin/composables/useTableSort";
import { downloadBlob } from "@/core/utils/dom/download";
import { adminAnalyticsWindows } from "../../../../shared/admin.js";
import SortHeader from "@/features/admin/components/SortHeader.vue";
import StateNotice from "@/features/admin/components/StateNotice.vue";
import MetricCard from "@/features/admin/components/MetricCard.vue";
import ContentShareChart from "@/features/admin/components/ContentShareChart.vue";
import DailyTrendChart from "@/features/admin/components/DailyTrendChart.vue";
import ReadingRanking from "@/features/admin/components/ReadingRanking.vue";

const { t, date, number } = useLocale();
const { busy, error, result, run } = useAdminRequest();
const { resolve, byVolume } = useAdminRankings({ withComments: true });
const days = ref(30);
const query = ref("");
const ranking = ref("articles");
const includeZero = ref(false);
const fraction = { maximumFractionDigits: 1 };
const rankingTabs = [
  ["articles", "admin.topArticles"],
  ["novels", "admin.topNovels"],
  ["volumes", "admin.topVolumes"],
];
const periods = computed(() =>
  Object.fromEntries(
    result.value.periods.map((period) => [period.days, period]),
  ),
);
const windowRows = computed(() => result.value.daily.slice(-days.value));
const dailySort = useTableSort({
  defaultKey: "date",
  defaultDir: "desc",
  columns: {
    date: { type: "string", get: (row) => row.date, defaultDir: "desc" },
    visits: { type: "number", get: (row) => row.visits, defaultDir: "desc" },
    reads: { type: "number", get: (row) => row.reads, defaultDir: "desc" },
  },
});
const sortedDailyRows = computed(() => dailySort.sortRows(windowRows.value));
const rankingRows = computed(() => {
  const list =
    ranking.value === "volumes"
      ? byVolume(result.value.novels, { includeZero: includeZero.value })
      : resolve(result.value[ranking.value], ranking.value, {
          includeZero: includeZero.value,
        });
  return list.map((row, index) => ({ ...row, rank: index + 1 }));
});
const filtered = computed(() =>
  rankingRows.value.filter(({ label, id }) => {
    const keyword = query.value.toLowerCase();
    return (
      !keyword ||
      label.toLowerCase().includes(keyword) ||
      id.toLowerCase().includes(keyword)
    );
  }),
);
const metrics = computed(() =>
  [
    ["today", 1, 7, "visits", "ri-pulse-line"],
    ["visits7", 7, 7, "visits", "ri-eye-line"],
    ["visits30", 30, 30, "visits", "ri-line-chart-line"],
    ["reads30", 30, 30, "reads", "ri-book-open-line"],
  ].map(([key, period, points, metric, icon]) => ({
    key,
    icon,
    label: t("admin.metrics." + key),
    value: periods.value[period][metric],
    change: periods.value[period].change[metric],
    points: result.value.daily.slice(-points).map((row) => row[metric]),
    featured: key === "today",
  })),
);

const csvCell = (value) => {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
};
function downloadRanking() {
  if (!filtered.value.length) return;
  const rows = filtered.value.map((row) =>
    [row.rank, row.id, row.label, row.reads, row.comments ?? ""]
      .map(csvCell)
      .join(","),
  );
  const blob = new Blob(
    [["rank,id,title,reads,comments", ...rows].join("\r\n") + "\r\n"],
    { type: "text/csv;charset=utf-8" },
  );
  downloadBlob(
    blob,
    `ranking-${ranking.value}-${new Date().toISOString().slice(0, 10)}.csv`,
  );
}
function downloadDaily() {
  if (!sortedDailyRows.value.length) return;
  const rows = sortedDailyRows.value.map(({ date: day, visits, reads }) =>
    [day, visits, reads].join(","),
  );
  const blob = new Blob(
    [["date,visits,reads", ...rows].join("\r\n") + "\r\n"],
    { type: "text/csv;charset=utf-8" },
  );
  downloadBlob(
    blob,
    `analytics-${windowRows.value[0].date}-to-${windowRows.value.at(-1).date}.csv`,
  );
}

const load = () => run("analytics?days=90");
onMounted(load);
</script>
