<template>
  <div class="admin-chart min-w-0" :aria-hidden="decorative || undefined">
    <div ref="plot" :style="{ minHeight: height + 'px' }"></div>
    <p
      v-if="failed && !decorative"
      class="py-3 text-sm text-base-content/65"
      role="status"
    >
      {{ t("admin.chartUnavailable") }}
    </p>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useMutationObserver } from "@vueuse/core";
import { useLocale } from "@/i18n";

const props = defineProps({
  options: { type: Function, required: true },
  height: { type: Number, required: true },
  type: { type: String, required: true },
  decorative: Boolean,
});
const plot = ref(null);
const failed = ref(false);
const { t } = useLocale();
let chart;
let disposed = false;
let ready = false;
let updates = Promise.resolve();
const colors = [
  "primary",
  "secondary",
  "info",
  "base-content",
  "base-100",
  "base-200",
  "primary-content",
];

function palette() {
  const style = getComputedStyle(plot.value);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  return Object.fromEntries(
    colors.map((name) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = style.getPropertyValue("--color-" + name).trim();
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      return [
        name,
        "#" +
          [r, g, b].map((part) => part.toString(16).padStart(2, "0")).join(""),
      ];
    }),
  );
}

function chartOptions() {
  const theme = palette();
  const { chart: config, ...options } = props.options(theme);
  return {
    ...options,
    chart: {
      type: props.type,
      height: props.height,
      fontFamily: getComputedStyle(plot.value).fontFamily,
      foreColor: theme["base-content"],
      toolbar: { show: false },
      zoom: { enabled: false },
      animations: { enabled: false },
      ...config,
    },
  };
}
function report(error) {
  if (disposed) return;
  console.error("Unable to render admin chart", error);
  failed.value = true;
}

onMounted(async () => {
  try {
    const { default: ApexCharts } = await import("apexcharts");
    if (disposed) return;
    chart = new ApexCharts(plot.value, chartOptions());
    await chart.render();
    if (!disposed) ready = true;
  } catch (error) {
    report(error);
  }
});
function refresh() {
  if (!ready) return;
  updates = updates
    .then(() => {
      if (!disposed)
        return chart.updateOptions(chartOptions(), false, false, false);
    })
    .catch(report);
}
watch([() => props.options, () => props.height], refresh, { flush: "post" });
// The site's view transition commits data-theme after the preference changes.
useMutationObserver(() => plot.value?.ownerDocument.documentElement, refresh, {
  attributeFilter: ["data-theme"],
});
onBeforeUnmount(() => {
  disposed = true;
  chart?.destroy();
});
</script>

<style scoped>
.admin-chart :deep(.apexcharts-tooltip) {
  border: 1px solid
    color-mix(in oklab, var(--color-base-content) 10%, transparent) !important;
  border-radius: var(--radius-box);
  background: var(--color-base-100) !important;
  color: var(--color-base-content);
  box-shadow: 0 8px 16px
    color-mix(in oklab, var(--color-base-300) 15%, transparent);
}
.admin-chart :deep(.apexcharts-xaxistooltip) {
  display: none;
}
</style>
