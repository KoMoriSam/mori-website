<template>
  <PageShell section-id="markdown-editor">
    <section aria-label="Markdown 编辑器测试" class="min-w-0 space-y-4">
      <!-- 顶部控制条 -->
      <div
        class="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-base-300 pb-3"
      >
        <div
          role="tablist"
          aria-label="编辑器形态"
          class="tabs tabs-box tabs-sm"
        >
          <button
            v-for="item in variantOptions"
            :key="item.value"
            type="button"
            role="tab"
            class="tab"
            :class="{ 'tab-active': variant === item.value }"
            :aria-selected="variant === item.value"
            @click="variant = item.value"
          >
            {{ item.label }}
          </button>
        </div>

        <div role="tablist" aria-label="字号尺寸" class="tabs tabs-box tabs-sm">
          <button
            v-for="item in sizeOptions"
            :key="item.value"
            type="button"
            role="tab"
            class="tab"
            :class="{ 'tab-active': proseSize === item.value }"
            :aria-selected="proseSize === item.value"
            @click="proseSize = item.value"
          >
            {{ item.label }}
          </button>
        </div>

        <div role="tablist" aria-label="渲染排版" class="tabs tabs-box tabs-sm">
          <button
            v-for="item in layoutOptions"
            :key="item.value"
            type="button"
            role="tab"
            class="tab"
            :class="{ 'tab-active': previewLayout === item.value }"
            :aria-selected="previewLayout === item.value"
            @click="previewLayout = item.value"
          >
            {{ item.label }}
          </button>
        </div>

        <select
          v-model="selectedSampleKey"
          aria-label="预填示例"
          class="select select-sm w-48"
        >
          <option value="all-in-one">全格式总览（推荐）</option>
          <option
            v-for="sample in markdownSamples"
            :key="sample.slug"
            :value="sample.slug"
          >
            {{ sample.name }}
          </option>
        </select>

        <div class="flex flex-wrap items-center gap-3 text-sm">
          <label class="inline-flex cursor-pointer items-center gap-1.5">
            <input
              v-model="sideBySide"
              type="checkbox"
              class="toggle toggle-sm"
            />
            并排对照预览
          </label>
          <label class="inline-flex cursor-pointer items-center gap-1.5">
            <input
              v-model="readonly"
              type="checkbox"
              class="toggle toggle-sm"
            />
            只读态
          </label>
          <label class="inline-flex cursor-pointer items-center gap-1.5">
            <input
              v-model="disabled"
              type="checkbox"
              class="toggle toggle-sm"
            />
            禁用
          </label>
          <label class="inline-flex cursor-pointer items-center gap-1.5">
            <input
              v-model="loading"
              type="checkbox"
              class="toggle toggle-sm"
            />
            加载态
          </label>
        </div>

        <div class="ms-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            :disabled="readonly || disabled"
            @click="focusEnd"
          >
            聚焦末尾
          </button>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            @click="resetContent"
          >
            重置示例
          </button>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            :disabled="!content"
            @click="content = ''"
          >
            清空
          </button>
        </div>
      </div>

      <!-- 主工作区：单栏编辑或左右并排实时对照 -->
      <div
        class="grid min-w-0 gap-4"
        :class="sideBySide ? 'lg:grid-cols-2 lg:items-start' : 'grid-cols-1'"
      >
        <div
          class="min-w-0"
          :class="
            variant === 'framed' &&
            'overflow-hidden rounded-box border border-base-300 bg-base-100 focus-within:border-primary'
          "
        >
          <MarkdownEditor
            ref="editorRef"
            v-model="content"
            :variant="variant"
            :disabled="disabled"
            :loading="loading"
            :max-length="50000"
            placeholder="在此输入或编辑 Markdown..."
            aria-label="Markdown 编辑器测试区"
            :layout="editorLayout"
            :render-options="renderOptions"
            @save="recordEvent('save (Ctrl/Cmd+S)')"
            @submit="recordEvent('submit (Ctrl/Cmd+Enter)')"
            @cancel="recordEvent('cancel (Esc)')"
          >
            <template #readonly>
              <Renderer
                :content="content"
                content-id="markdown-editor-playground-readonly"
                mode="reader"
                :layout="previewLayout"
                :prose-size="proseSize"
                :fetch-paragraph-counts="false"
                :manage-route-anchor="false"
                class="max-w-none min-w-0 wrap-break-word"
                dir="auto"
              />
            </template>
          </MarkdownEditor>
        </div>

        <section
          v-if="sideBySide"
          aria-label="Renderer 完整渲染对照"
          class="min-w-0 rounded-box border border-base-300 bg-base-100 p-4"
        >
          <div
            class="mb-3 flex items-center justify-between border-b border-base-300/70 pb-2 text-xs text-base-content/60"
          >
            <span>Renderer 完整渲染对照</span>
            <span class="tabular-nums">{{ content.length }} 字符</span>
          </div>
          <Renderer
            v-if="content.trim()"
            :content="content"
            content-id="markdown-editor-playground-compare"
            mode="reader"
            :layout="previewLayout"
            :prose-size="proseSize"
            :fetch-paragraph-counts="false"
            :manage-route-anchor="false"
            class="max-w-none min-w-0 wrap-break-word"
            dir="auto"
          />
          <p v-else class="py-6 text-center text-sm text-base-content/50">
            暂无内容
          </p>
        </section>
      </div>

      <!-- 底部轻量状态行 -->
      <div
        class="flex flex-wrap items-center justify-between gap-2 text-xs text-base-content/55"
      >
        <span class="tabular-nums">
          {{ lineCount }} 行 · {{ content.length }} 字符
        </span>
        <span v-if="lastEvent">最近触发事件：{{ lastEvent }}</span>
      </div>
    </section>
  </PageShell>
</template>

<script setup>
import { computed, provide, ref, shallowRef, watch } from "vue";
import { useArticleApi } from "@/features/blog/api";
import { createArticleWikiLinkResolver } from "@/features/blog/utils/article-wiki-links";
import MarkdownEditor from "@/features/markdown/components/Editor.vue";
import Renderer from "@/features/markdown/components/Renderer.vue";
import { WIKI_LINK_RESOLVER } from "@/features/markdown/plugins/markdown-it-wikilink";
import allFormatsSample from "../fixtures/markdown-editor-sample.md?raw";
import { MARKDOWN_SAMPLES as markdownSamples } from "../fixtures/markdown-samples";
import PageShell from "./PageShell.vue";

const variantOptions = [
  { value: "boxed", label: "卡片框 (boxed)" },
  { value: "seamless", label: "无框 (seamless)" },
  { value: "framed", label: "评论框 (framed)" },
];

const sizeOptions = [
  { value: "base", label: "常规" },
  { value: "sm", label: "紧凑 (sm)" },
];

const layoutOptions = [
  { value: "standard", label: "标准排版" },
  { value: "reading", label: "阅读排版" },
];

const editorRef = ref(null);
const variant = ref("boxed");
const proseSize = ref("base");
const previewLayout = ref("reading");
const sideBySide = ref(true);
const readonly = ref(false);
const disabled = ref(false);
const loading = ref(false);
const selectedSampleKey = ref("all-in-one");
const content = ref(allFormatsSample.trim());
const lastEvent = ref("");

const lineCount = computed(() =>
  content.value ? content.value.split("\n").length : 0,
);

const editorLayout = computed(() => ({
  readonly: readonly.value,
  compact: proseSize.value === "sm",
  showCount: true,
}));

const renderOptions = computed(() => ({
  mode: "reader",
  layout: previewLayout.value,
  proseSize: proseSize.value,
  contentId: "markdown-editor-playground",
}));

function sampleContentFor(key) {
  if (key === "all-in-one") return allFormatsSample.trim();
  return (
    markdownSamples.find((sample) => sample.slug === key)?.content ??
    allFormatsSample.trim()
  );
}

watch(selectedSampleKey, (key) => {
  content.value = sampleContentFor(key);
});

function resetContent() {
  content.value = sampleContentFor(selectedSampleKey.value);
}

function focusEnd() {
  editorRef.value?.focus({ toEnd: true });
}

function recordEvent(name) {
  const time = new Date().toLocaleTimeString();
  lastEvent.value = `${name} · ${time}`;
}

const { fetchArticleList } = useArticleApi();
const wikiLinkResolver = shallowRef(null);
provide(WIKI_LINK_RESOLVER, wikiLinkResolver);

let loadingWikiLinks = false;
watch(
  () => content.value.includes("[["),
  async (hasWikiLinks) => {
    if (!hasWikiLinks || wikiLinkResolver.value || loadingWikiLinks) return;
    loadingWikiLinks = true;
    try {
      wikiLinkResolver.value = createArticleWikiLinkResolver(
        await fetchArticleList(),
      );
    } catch (error) {
      console.warn("加载 Wikilink 示例文章失败", error);
    } finally {
      loadingWikiLinks = false;
    }
  },
  { immediate: true },
);
</script>
