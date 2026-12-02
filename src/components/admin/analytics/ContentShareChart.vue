<template>
  <section class="card card-border card-sm sm:card-md min-w-0 bg-base-100">
    <div class="card-body gap-0">
      <h2 class="card-title mb-3 font-serif">{{ t("admin.contentShare") }}</h2>
      <div class="relative mx-auto my-auto w-full max-w-65">
        <ApexChart :options="options" :height="195" type="donut" decorative />
        <div class="pointer-events-none absolute inset-0 grid place-content-center text-center">
          <span class="text-xs text-base-content/65">{{ t("admin.totalReads") }}</span>
          <strong class="text-2xl tabular-nums">{{ number(total) }}</strong>
        </div>
      </div>
      <dl class="mt-2 space-y-2 text-sm">
        <div v-for="(entry, index) in entries" :key="entry.label" class="flex items-center justify-between gap-3">
          <dt class="flex items-center gap-2"><span :class="index === 0 ? 'status-primary' : 'status-info'" class="status"></span>{{ entry.label }}</dt>
          <dd class="tabular-nums">{{ number(entry.count) }} · {{ number(total ? entry.count / total : 0, { style: 'percent', maximumFractionDigits: 1 }) }}</dd>
        </div>
      </dl>
      <slot />
    </div>
  </section>
</template>

<script setup>
import { computed } from "vue";
import { useLocale } from "@/i18n";
import ApexChart from "./ApexChart.vue";
const props = defineProps({ totals: { type: Object, required: true } });
const { t, number } = useLocale();
const entries = computed(() => [
  { label: t("admin.articles"), count: props.totals.article },
  { label: t("admin.novelChapters"), count: props.totals.novel },
]);
const total = computed(() => props.totals.article + props.totals.novel);
const options = computed(() => {
  const data = entries.value;
  return (theme) => ({
    chart: { sparkline: { enabled: true } },
    series: total.value ? data.map(({ count }) => count) : [1],
    labels: total.value ? data.map(({ label }) => label) : [],
    colors: total.value ? [theme.primary, theme.info] : [theme["base-200"]],
    stroke: { show: true, width: 2, colors: [theme["base-100"]] },
    plotOptions: { pie: { expandOnClick: false, donut: { size: "78%" } } },
    states: { hover: { filter: { type: "none" } }, active: { filter: { type: "none" } } },
    legend: { show: false }, dataLabels: { enabled: false }, tooltip: { enabled: false },
  });
});
</script>
