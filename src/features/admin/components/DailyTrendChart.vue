<template>
  <figure class="card card-border card-sm sm:card-md min-w-0 bg-base-100">
    <div class="card-body gap-0">
      <figcaption class="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 class="card-title font-serif">{{ t("admin.daily") }}</h2>
          <div
            class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-base-content/75"
          >
            <span class="inline-flex items-center gap-2"
              ><span class="status status-primary"></span
              >{{ t("admin.visits") }} · {{ number(totals.visits) }}</span
            >
            <span class="inline-flex items-center gap-2"
              ><span class="status status-secondary"></span
              >{{ t("admin.reads") }} · {{ number(totals.reads) }}</span
            >
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <div
            class="tabs tabs-box tabs-sm"
            role="radiogroup"
            :aria-label="t('admin.range')"
          >
            <button
              v-for="window in windows"
              :key="window"
              type="button"
              role="radio"
              class="tab"
              :class="{ 'tab-active font-medium': days === window }"
              :aria-checked="days === window"
              @click="days = window"
            >
              {{ t("admin.days", { count: window }) }}
            </button>
          </div>
          <div
            class="tabs tabs-box tabs-sm shrink-0"
            role="radiogroup"
            :aria-label="t('admin.daily')"
          >
            <button
              v-for="type in ['area', 'bar']"
              :key="type"
              type="button"
              role="radio"
              class="tab"
              :class="{ 'tab-active font-medium': mode === type }"
              :aria-checked="mode === type"
              :title="t('admin.chartType.' + type)"
              :aria-label="t('admin.chartType.' + type)"
              @click="mode = type"
            >
              <i
                :class="
                  type === 'area' ? 'ri-line-chart-line' : 'ri-bar-chart-2-line'
                "
                class="text-base"
                aria-hidden="true"
              ></i>
            </button>
          </div>
          <slot name="actions" />
        </div>
      </figcaption>
      <ApexChart :key="mode" :type="mode" :options="options" :height="height" />
    </div>
  </figure>
</template>

<script setup>
import { computed, ref } from "vue";
import { useLocale } from "@/i18n";
import ApexChart from "./ApexChart.vue";

const props = defineProps({
  rows: { type: Array, required: true },
  windows: { type: Array, required: true },
  height: { type: Number, default: 320 },
});
const days = defineModel({ type: Number, required: true });
const mode = ref("area");
const { t, number, locale } = useLocale();
const keys = ["visits", "reads"];
const totals = computed(() =>
  Object.fromEntries(
    keys.map((key) => [
      key,
      props.rows.reduce((sum, row) => sum + row[key], 0),
    ]),
  ),
);
const compact = (value) =>
  number(value, { notation: "compact", maximumFractionDigits: 1 });
const labels = computed(() =>
  Object.fromEntries(keys.map((key) => [key, t("admin." + key)])),
);
const shortDate = (value) =>
  new Intl.DateTimeFormat(locale.value, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(value));

function createTooltip(row, labels) {
  const box = document.createElement("div");
  box.className = "grid min-w-36 gap-1.5 p-3 text-xs";
  const heading = document.createElement("strong");
  heading.textContent = shortDate(row.date);
  box.append(heading);
  for (const [key, color] of [
    ["visits", "status-primary"],
    ["reads", "status-secondary"],
  ]) {
    const line = document.createElement("div");
    line.className = "flex items-center gap-2";
    const dot = document.createElement("span");
    dot.className = "status " + color;
    line.append(dot, labels[key] + " · " + number(row[key]));
    box.append(line);
  }
  const ratio = document.createElement("div");
  ratio.className = "border-t border-base-300 pt-1.5 text-base-content/70";
  ratio.textContent =
    t("admin.readVisitRatio") +
    " · " +
    (row.visits
      ? number(row.reads / row.visits, {
          style: "percent",
          maximumFractionDigits: 1,
        })
      : "—");
  box.append(ratio);
  return box;
}

const options = computed(() => {
  const rows = props.rows;
  const names = labels.value;
  const ticks = new Set(
    Array.from(
      { length: 6 },
      (_, i) => rows[Math.round(((rows.length - 1) * i) / 5)]?.date,
    ),
  );
  return (theme) => ({
    colors: [theme.primary, theme.secondary],
    series: keys.map((key) => ({
      name: names[key],
      data: rows.map((row) => row[key]),
    })),
    grid: {
      borderColor: theme["base-content"] + "13",
      xaxis: { lines: { show: false } },
      padding: { left: 6, right: 8 },
    },
    dataLabels: { enabled: false },
    legend: { show: false },
    stroke: { curve: "monotoneCubic", width: mode.value === "area" ? 3 : 0 },
    fill:
      mode.value === "area"
        ? {
            type: "gradient",
            gradient: {
              shadeIntensity: 0,
              opacityFrom: 0.45,
              opacityTo: 0.02,
              stops: [0, 100],
            },
          }
        : { type: "solid", opacity: 0.88 },
    plotOptions: {
      bar: {
        columnWidth: "68%",
        borderRadius: 6,
        borderRadiusApplication: "end",
      },
    },
    markers: {
      size: 0,
      hover: { size: 6 },
      strokeColors: theme["base-100"],
      strokeWidth: 2,
    },
    xaxis: {
      categories: rows.map(({ date }) => date),
      axisBorder: { show: false },
      axisTicks: { show: false },
      labels: {
        rotate: 0,
        trim: false,
        formatter: (value) => (ticks.has(value) ? shortDate(value) : ""),
      },
      crosshairs: {
        stroke: { color: theme["base-content"] + "58", width: 1, dashArray: 4 },
      },
    },
    yaxis: { min: 0, tickAmount: 4, labels: { formatter: compact } },
    tooltip: {
      shared: true,
      intersect: false,
      custom: ({ dataPointIndex }) => {
        const row = rows[dataPointIndex];
        return row ? createTooltip(row, names) : "";
      },
    },
  });
});
</script>
