<template>
  <PageShell section-id="to-top">
    <div class="tabs tabs-box tabs-sm" role="tablist" aria-label="页面长度">
      <button
        v-for="option in lengths"
        :key="option.screens"
        type="button"
        role="tab"
        class="tab"
        :class="{ 'tab-active': screens === option.screens }"
        :aria-selected="screens === option.screens"
        @click="screens = option.screens"
      >
        {{ option.label }}
      </button>
    </div>
    <p class="mt-4 text-sm text-base-content/70">
      {{ lengths.find((option) => option.screens === screens).hint }}
    </p>
    <section
      v-for="index in screens - 1"
      :key="index"
      class="flex min-h-screen items-center border-b border-base-300 text-base-content/60"
    >
      第 {{ index + 1 }} 屏
    </section>
  </PageShell>
</template>

<script setup>
import { ref } from "vue";
import PageShell from "./PageShell.vue";

const lengths = [
  { screens: 1, label: "短页", hint: "短页隐藏跳转按钮。" },
  { screens: 3, label: "中等页面", hint: "向下滚过 300 像素后显示「至顶部」。" },
  {
    screens: 12,
    label: "长页",
    hint: "首屏可直接到底。慢读超过一屏后可回顶，快速下滑停稳后可直接到底。",
  },
];
const screens = ref(12);
</script>
