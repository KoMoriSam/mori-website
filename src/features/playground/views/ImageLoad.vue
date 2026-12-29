<template>
  <PageShell section-id="image-load">
    <section class="min-w-0 space-y-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="tabs tabs-box tabs-sm" role="tablist" aria-label="测试模式">
          <button
            v-for="item in modes"
            :key="item.id"
            type="button"
            role="tab"
            class="tab"
            :class="{ 'tab-active': mode === item.id }"
            @click="switchMode(item.id)"
          >
            {{ item.label }}
          </button>
        </div>

        <button
          type="button"
          class="btn btn-sm btn-ghost"
          @click="resetDemoState"
        >
          <i class="ri-restart-line text-sm" aria-hidden="true"></i>
          重置演示与冷却
        </button>
      </div>

      <div class="grid gap-5 md:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
        <div class="space-y-2">
          <p class="text-xs font-medium text-base-content/65">
            常规容器（≥ 15rem · 完整裂图与退避倒计时）
          </p>
          <ContentImage
            :key="`standard-${demoRevision}`"
            :src="primarySrc"
            alt="常规容器图片测试"
            sizes="288px"
            layout="fill"
            :retry-options="demoRetryOptions"
            class="h-48 w-full max-w-72 rounded-box border border-base-300"
          />
        </div>

        <div class="space-y-4">
          <div class="flex flex-wrap items-end gap-4">
            <div class="space-y-2">
              <p class="text-xs font-medium text-base-content/65">
                紧凑容器（8~15rem）
              </p>
              <ContentImage
                :key="`compact-${demoRevision}`"
                :src="compactSrc"
                alt="紧凑容器图片测试"
                sizes="128px"
                layout="fill"
                :retry-options="demoRetryOptions"
                class="size-32 rounded-box border border-base-300"
              />
            </div>

            <div class="space-y-2">
              <p class="text-xs font-medium text-base-content/65">
                微型容器（&lt; 8rem）
              </p>
              <ContentImage
                :key="`micro-${demoRevision}`"
                :src="microSrc"
                alt="微型容器图片测试"
                sizes="80px"
                layout="fill"
                :retry-options="demoRetryOptions"
                class="size-20 rounded-box border border-base-300"
              />
            </div>
          </div>

          <div class="space-y-2">
            <p class="text-xs font-medium text-base-content/65">
              自然尺寸零跳动（layout=&quot;intrinsic&quot; · 按原图宽高比锁定；宽矮条图自动单行横排）
            </p>
            <div class="flex flex-wrap items-start gap-4">
              <ContentImage
                :key="`intrinsic-wide-${demoRevision}`"
                :src="intrinsicWideSrc"
                alt="宽图零跳动测试"
                sizes="360px"
                layout="intrinsic"
                style="width: 360px; max-width: 100%"
                :img-attrs="{
                  width: 1280,
                  height: 720,
                  style: 'width: 100%; height: auto;',
                  class: 'rounded-box',
                }"
                :retry-options="demoRetryOptions"
              />
              <ContentImage
                :key="`intrinsic-banner-${demoRevision}`"
                :src="intrinsicBannerSrc"
                alt="宽矮横幅零跳动测试"
                sizes="320px"
                layout="fill"
                fit="contain"
                :retry-options="demoRetryOptions"
                class="h-14 w-80 max-w-full rounded-box border border-base-300"
              />
            </div>
          </div>

          <div class="space-y-2">
            <p class="text-xs font-medium text-base-content/65">
              Markdown 行内小图（layout=&quot;inline&quot;）
            </p>
            <p class="rounded-box border border-base-300 bg-base-200/40 p-3 text-sm leading-7">
              这是一段模拟正文段落，其中嵌有一张行内小图
              <ContentImage
                :key="`inline-${demoRevision}`"
                :src="inlineSrc"
                alt="行内图测试"
                sizes="32px"
                layout="inline"
                placeholder="none"
                :img-attrs="{ class: 'size-6 rounded-sm object-cover' }"
                :retry-options="demoRetryOptions"
              />
              ，加载失败时不会撑乱行高或暴露文件名，点击胶囊可按同源限流策略重试。
            </p>
          </div>
        </div>
      </div>

      <p class="text-xs leading-relaxed text-base-content/60">
        限流规则：单图首败可立即重试 1 次，后续失败依次冷却 3s → 10s → 60s（单轮上限 3 次）；全页全局 15 秒内最多 6 次、两次间隔 ≥ 500ms；冷却与计数持久化至本地存储并跨标签页同步，刷新页面（F5）仍持续生效，达上限锁定期间直接短路不重复请求；离线时直接拦截且不消耗额度。
      </p>
    </section>
  </PageShell>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import ContentImage from "@/ui/display/ContentImage.vue";
import { createImageRetryController } from "@/core/media/image-retry";
import PageShell from "./PageShell.vue";

const DEMO_STORAGE_KEY = "mori:image-retry-playground";
const modes = [
  { id: "success", label: "正常图片" },
  { id: "error", label: "失效裂图（独立地址）" },
  { id: "shared-error", label: "共享同 URL 限流" },
];

const mode = ref("error");
const demoRevision = ref(0);
const demoController = createImageRetryController({
  storageKey: DEMO_STORAGE_KEY,
});
const demoRetryOptions = {
  controller: demoController,
  preserveHydration: false,
};

function handleDemoStorage(event) {
  if (event.key !== null && event.key !== DEMO_STORAGE_KEY) return;
  demoController.syncFromStorage();
}

onMounted(() => {
  window.addEventListener("storage", handleDemoStorage);
});

onBeforeUnmount(() => {
  window.removeEventListener("storage", handleDemoStorage);
});

const VALID_SRC = "/assets/images/avatar/komorisam.webp";
const VALID_WIDE_SRC = "/assets/images/banners/image-converter.webp";
const VALID_BANNER_SRC = "/assets/images/titles/title.webp";
const SHARED_MISSING_SRC = "/assets/images/image-load-test-shared-missing.webp";

const primarySrc = computed(() => {
  if (mode.value === "success") return VALID_SRC;
  if (mode.value === "shared-error") return SHARED_MISSING_SRC;
  return "/assets/images/image-load-test-standard-missing.webp";
});

const compactSrc = computed(() => {
  if (mode.value === "success") return VALID_SRC;
  if (mode.value === "shared-error") return SHARED_MISSING_SRC;
  return "/assets/images/image-load-test-compact-missing.webp";
});

const microSrc = computed(() => {
  if (mode.value === "success") return VALID_SRC;
  if (mode.value === "shared-error") return SHARED_MISSING_SRC;
  return "/assets/images/image-load-test-micro-missing.webp";
});

const inlineSrc = computed(() => {
  if (mode.value === "success") return VALID_SRC;
  if (mode.value === "shared-error") return SHARED_MISSING_SRC;
  return "/assets/images/image-load-test-inline-missing.webp";
});

const intrinsicWideSrc = computed(() => {
  if (mode.value === "success") return VALID_WIDE_SRC;
  if (mode.value === "shared-error") return SHARED_MISSING_SRC;
  return "/assets/images/image-load-test-intrinsic-wide-missing.webp";
});

const intrinsicBannerSrc = computed(() => {
  if (mode.value === "success") return VALID_BANNER_SRC;
  if (mode.value === "shared-error") return SHARED_MISSING_SRC;
  return "/assets/images/image-load-test-intrinsic-banner-missing.webp";
});

function switchMode(nextMode) {
  mode.value = nextMode;
}

function resetDemoState() {
  demoController.clear();
  demoRevision.value += 1;
}
</script>
