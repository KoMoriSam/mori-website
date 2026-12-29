<template>
  <PageShell section-id="loading">
    <div class="space-y-8">
      <!-- 1. Basic LoadingIndicator & spinners -->
      <section class="space-y-4">
        <div>
          <h2 class="font-serif text-lg font-semibold">基础加载指示器</h2>
          <p class="text-xs text-base-content/65">
            支持常驻冻结或 3 秒自动结束，核对按钮内加载态与 LoadingIndicator 样式。
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            class="btn btn-sm"
            :class="frozenLoading ? 'btn-primary' : 'btn-outline border-base-300'"
            @click="toggleFrozenLoading"
          >
            <span
              v-if="frozenLoading"
              class="loading loading-spinner loading-xs"
              aria-hidden="true"
            ></span>
            {{ frozenLoading ? "取消常驻冻结" : "常驻冻结加载中" }}
          </button>
          <button
            type="button"
            class="btn btn-sm btn-soft"
            :disabled="timedLoading"
            @click="triggerTimedLoading"
          >
            <span
              v-if="timedLoading"
              class="loading loading-spinner loading-xs"
              aria-hidden="true"
            ></span>
            {{ timedLoading ? "计时加载中…" : "定时演示（3 秒）" }}
          </button>
        </div>

        <div
          class="flex min-h-28 items-center justify-center rounded-box border border-base-300 bg-base-100 p-6"
        >
          <LoadingIndicator v-if="loadingActive" size="my-4" />
          <p v-else class="text-sm text-base-content/50">
            点击上方按钮冻结或触发 LoadingIndicator
          </p>
        </div>

        <div
          class="flex flex-wrap items-center gap-6 rounded-box border border-base-300 bg-base-200/30 px-4 py-3 text-xs text-base-content/70"
        >
          <span
            v-for="size in spinnerSizes"
            :key="size"
            class="inline-flex items-center gap-2 font-mono"
          >
            <span
              class="loading loading-spinner"
              :class="`loading-${size}`"
              aria-hidden="true"
            ></span>
            loading-{{ size }}
          </span>
        </div>
      </section>

      <!-- 2. Reader LoadingPlaceholder -->
      <section class="space-y-4 border-t border-base-300/70 pt-6">
        <div>
          <h2 class="font-serif text-lg font-semibold">
            阅读器骨架屏（LoadingPlaceholder）
          </h2>
          <p class="text-xs text-base-content/65">
            模拟博客文章与小说章节加载时的三栏骨架与正文占位，可切换静止预览或脉冲动画。
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-3">
          <div role="tablist" class="tabs tabs-box tabs-sm">
            <button
              type="button"
              role="tab"
              class="tab"
              :class="{ 'tab-active': placeholder.kind === 'article' }"
              @click="placeholder.kind = 'article'"
            >
              博客文章
            </button>
            <button
              type="button"
              role="tab"
              class="tab"
              :class="{ 'tab-active': placeholder.kind === 'novel' }"
              @click="placeholder.kind = 'novel'"
            >
              小说章节
            </button>
          </div>
          <label class="flex items-center gap-2 text-sm">
            <input
              v-model="placeholder.page"
              type="checkbox"
              class="checkbox checkbox-sm"
            />
            整页三栏（含目录与评论骨架）
          </label>
          <label class="flex items-center gap-2 text-sm">
            <input
              v-model="placeholder.showHeader"
              type="checkbox"
              class="checkbox checkbox-sm"
            />
            显示头部
          </label>
          <label class="flex items-center gap-2 text-sm">
            <input
              v-model="placeholder.withTitle"
              type="checkbox"
              class="checkbox checkbox-sm"
            />
            填充已知标题
          </label>
          <label class="flex items-center gap-2 text-sm">
            <input
              v-model="placeholder.preview"
              type="checkbox"
              class="checkbox checkbox-sm"
            />
            静止模式（停用动画）
          </label>
        </div>

        <div
          class="max-h-144 overflow-y-auto rounded-box border border-base-300 bg-base-100 p-4"
        >
          <LoadingPlaceholder
            :kind="placeholder.kind"
            :page="placeholder.page"
            :show-header="placeholder.showHeader"
            :preview="placeholder.preview"
            :article="placeholder.withTitle ? sampleArticle : null"
            :chapter="placeholder.withTitle ? sampleChapter : null"
          />
        </div>
      </section>

      <!-- 3. Admin StateNotice & 4. Mobile chapter switch overlay -->
      <div class="grid gap-6 border-t border-base-300/70 pt-6 lg:grid-cols-2">
        <section class="space-y-4">
          <div>
            <h2 class="font-serif text-lg font-semibold">
              后台列表状态提示（StateNotice）
            </h2>
            <p class="text-xs text-base-content/65">
              切换管理后台各列表页共用的加载中、报错与空数据状态。
            </p>
          </div>

          <div role="tablist" class="tabs tabs-box tabs-sm">
            <button
              v-for="item in stateNoticeModes"
              :key="item.id"
              type="button"
              role="tab"
              class="tab"
              :class="{ 'tab-active': stateNoticeMode === item.id }"
              @click="stateNoticeMode = item.id"
            >
              {{ item.label }}
            </button>
          </div>

          <div
            class="min-h-36 rounded-box border border-base-300 bg-base-100 p-4"
          >
            <StateNotice
              :loading="stateNoticeMode === 'loading'"
              :error="
                stateNoticeMode === 'error'
                  ? '模拟接口失败：无法读取管理数据（HTTP 503）。'
                  : ''
              "
              :empty="stateNoticeMode === 'empty'"
            />
          </div>
        </section>

        <section class="space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="font-serif text-lg font-semibold">
                移动端换章加载遮罩
              </h2>
              <p class="text-xs text-base-content/65">
                模拟小说移动端切章时的半透明毛玻璃阻塞遮罩（对齐 NovelReader 样式）。
              </p>
            </div>
            <button
              type="button"
              class="btn btn-sm"
              :class="
                chapterOverlayVisible
                  ? 'btn-primary'
                  : 'btn-outline border-base-300'
              "
              @click="chapterOverlayVisible = !chapterOverlayVisible"
            >
              {{ chapterOverlayVisible ? "隐藏遮罩" : "显示遮罩" }}
            </button>
          </div>

          <div
            class="relative isolate h-64 overflow-hidden rounded-box border border-base-300 bg-base-100 p-5"
          >
            <article class="space-y-3 text-sm leading-relaxed text-base-content/80">
              <h3 class="font-serif text-lg font-bold text-base-content">
                第十二章 · 雾港来信
              </h3>
              <p>
                潮声从防波堤外漫过石阶，灯塔每隔七秒在窗纸上划出一道淡金色的弧线。桌上的怀表已经停在十一点一刻，信封角落的火漆还留着淡淡松脂气味。
              </p>
              <p>
                用于在开启换章遮罩时检查半透明背景、毛玻璃模糊度与居中加载文案的可读性对比。
              </p>
            </article>

            <Transition
              enter-active-class="transition-opacity duration-150"
              enter-from-class="opacity-0"
              leave-active-class="transition-opacity duration-150"
              leave-to-class="opacity-0"
            >
              <div
                v-if="chapterOverlayVisible"
                class="absolute inset-0 z-10 grid place-items-center backdrop-blur-[1px]"
                style="
                  color: var(
                    --reader-loading-overlay-content,
                    color-mix(in oklab, var(--color-base-content) 70%, transparent)
                  );
                  background-color: var(
                    --reader-loading-overlay-color,
                    color-mix(in oklab, var(--color-base-100) 80%, transparent)
                  );
                "
                role="status"
                aria-live="assertive"
                :aria-label="t('novel.reader.loadingLabel')"
              >
                <div class="flex flex-col items-center gap-3">
                  <span class="loading loading-spinner loading-lg"></span>
                  <span class="text-sm font-medium">{{
                    t("novel.reader.loading")
                  }}</span>
                </div>
              </div>
            </Transition>
          </div>
        </section>
      </div>
    </div>
  </PageShell>
</template>

<script setup>
import { computed, onBeforeUnmount, reactive, ref } from "vue";
import { useToast } from "@/core/composables/useToast";
import { useLocale } from "@/i18n";
import LoadingIndicator from "@/ui/feedback/LoadingIndicator.vue";
import LoadingPlaceholder from "@/features/reader/components/LoadingPlaceholder.vue";
import StateNotice from "@/features/admin/components/StateNotice.vue";
import PageShell from "./PageShell.vue";

const { t } = useLocale();
const toast = useToast({
  position: "center-top",
  duration: 2000,
  closable: false,
});

const frozenLoading = ref(true);
const timedLoading = ref(false);
const loadingActive = computed(() => frozenLoading.value || timedLoading.value);
const spinnerSizes = ["xs", "sm", "md", "lg"];
let loadingTimer = 0;

function toggleFrozenLoading() {
  window.clearTimeout(loadingTimer);
  timedLoading.value = false;
  frozenLoading.value = !frozenLoading.value;
}

function triggerTimedLoading() {
  frozenLoading.value = false;
  timedLoading.value = true;
  window.clearTimeout(loadingTimer);
  loadingTimer = window.setTimeout(() => {
    timedLoading.value = false;
    toast.success("加载完成！");
  }, 3000);
}

const placeholder = reactive({
  kind: "article",
  page: false,
  showHeader: true,
  withTitle: true,
  preview: false,
});
const sampleArticle = {
  title: "在边缘节点上构建低延迟静态与动态混合站点",
};
const sampleChapter = {
  volumeTitle: "第一卷 · 雾港行旅",
  title: "第十二章 · 雾港来信",
};

const stateNoticeModes = [
  { id: "loading", label: "加载中" },
  { id: "error", label: "加载失败" },
  { id: "empty", label: "空数据" },
];
const stateNoticeMode = ref("loading");
const chapterOverlayVisible = ref(true);

onBeforeUnmount(() => {
  window.clearTimeout(loadingTimer);
});
</script>
