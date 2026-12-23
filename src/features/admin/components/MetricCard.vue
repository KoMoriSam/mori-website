<template>
  <section :class="featured ? 'border-primary/40' : ''" class="card card-border card-sm min-w-0 bg-base-100">
    <div class="card-body gap-0">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="flex items-center gap-2 sm:block">
            <div :class="featured ? 'bg-primary/12 text-primary' : 'bg-base-200/75'"
              class="flex size-8 shrink-0 items-center justify-center rounded-field sm:mb-2 sm:size-9">
              <i :class="icon" class="text-base sm:text-lg" aria-hidden="true"></i>
            </div>
            <h2 class="stat-title wrap-anywhere font-serif font-semibold text-base-content/75">{{ label }}</h2>
          </div>
          <p class="stat-value mt-1 tracking-tight tabular-nums">{{ value == null ? '—' : number(value) }}</p>
        </div>
        <ApexChart v-if="points.length > 1" class="mt-3 hidden w-1/3 min-w-14 max-w-27 min-[400px]:block" :options="spark" type="area" :height="56" decorative />
      </div>
      <div v-if="change != null || $slots.detail" class="stat-desc mt-auto flex flex-wrap items-center gap-1.5 pt-2 sm:gap-2 sm:pt-3">
        <span
          v-if="change != null"
          class="badge badge-sm tabular-nums"
          :class="trendStyle"
          :title="changeLabel"
          :aria-label="changeLabel"
        >
          <i :class="change > 0 ? 'ri-arrow-up-line' : change < 0 ? 'ri-arrow-down-line' : 'ri-subtract-line'" aria-hidden="true"></i>
          {{ number(Math.abs(change), { style: 'percent', maximumFractionDigits: 1 }) }}
        </span>
        <slot name="detail" />
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed } from "vue";
import { useLocale } from "@/i18n";
import ApexChart from "./ApexChart.vue";

function bucketSeries(points, maxBuckets = 10) {
  if (points.length <= maxBuckets) return points;
  return Array.from({ length: maxBuckets }, (_, index) => {
    const start = Math.floor(points.length * index / maxBuckets);
    const end = Math.floor(points.length * (index + 1) / maxBuckets);
    const bucket = points.slice(start, end);
    return bucket.reduce((sum, value) => sum + value, 0) / bucket.length;
  });
}

const props = defineProps({
  label: String, value: Number, change: Number, icon: String, featured: Boolean,
  points: { type: Array, default: () => [] },
});
const { t, number } = useLocale();
const trendStyle = computed(() => {
  if (!props.change) return "badge-ghost";
  return props.change > 0 ? "badge-soft badge-success" : "badge-soft badge-error";
});
const changeLabel = computed(() => {
  if (props.change == null) return "";
  return `${t("admin.change")} ${number(props.change, { style: "percent", signDisplay: "exceptZero", maximumFractionDigits: 1 })}`;
});
const spark = computed(() => {
  const data = bucketSeries(props.points);
  return (theme) => ({
    chart: { sparkline: { enabled: true }, parentHeightOffset: 0 },
    colors: [theme.primary],
    series: [{ data }],
    stroke: { curve: "monotoneCubic", width: 2 },
    fill: { type: "gradient", gradient: { opacityFrom: 0.38, opacityTo: 0.03 } },
    tooltip: { enabled: false },
    dataLabels: { enabled: false },
  });
});
</script>
