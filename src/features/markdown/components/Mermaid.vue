<template>
  <section
    ref="viewerRoot"
    data-mermaid-viewer
    :data-mermaid-source="source"
    class="not-prose markdown-block markdown-block-panel"
    :class="isFullscreen ? 'h-full min-h-0' : ''"
    :aria-busy="renderStatus === 'loading'"
  >
    <CodeHeader type="mermaid">
      <template #actions>
        <nav
          class="flex shrink-0 items-center gap-[calc(var(--md-component-gap)*0.5)]"
          :aria-label="translate('markdown.mermaid.tools')"
        >
          <div
            role="tablist"
            :aria-label="translate('markdown.mermaid.switchView')"
            class="tabs tabs-box tabs-xs shrink-0"
          >
            <Tooltip
              as="button"
              trigger-class="block"
              role="tab"
              class="tab markdown-diagram-tab"
              :class="viewMode === 'code' ? 'tab-active' : ''"
              :aria-label="translate('markdown.mermaid.sourceLabel')"
              :aria-pressed="viewMode === 'code'"
              :text="translate('markdown.mermaid.code')"
              @click="viewMode = 'code'"
            >
              <i
                class="ri-code-s-slash-line markdown-toolbar-icon"
                aria-hidden="true"
              ></i>
            </Tooltip>
            <Tooltip
              as="button"
              trigger-class="block"
              role="tab"
              class="tab markdown-diagram-tab"
              :class="viewMode === 'preview' ? 'tab-active' : ''"
              :aria-label="translate('markdown.mermaid.previewLabel')"
              :aria-pressed="viewMode === 'preview'"
              :text="translate('markdown.mermaid.preview')"
              @click="viewMode = 'preview'"
            >
              <i
                class="ri-image-line markdown-toolbar-icon"
                aria-hidden="true"
              ></i>
            </Tooltip>
          </div>
          <Tooltip
            as="aside"
            trigger-class=""
            activation-class="tooltip"
            class="font-mono"
            :class="copied ? 'tooltip-success' : ''"
            :text="
              viewMode === 'preview'
                ? isFullscreen
                  ? translate('markdown.mermaid.exitFullscreen')
                  : translate('markdown.mermaid.fullscreen')
                : copied
                  ? translate('markdown.codeBlock.copied')
                  : translate('markdown.mermaid.copyCode')
            "
          >
            <button
              v-if="viewMode === 'preview'"
              type="button"
              class="btn btn-sm btn-square markdown-control btn-ghost shrink-0"
              :aria-label="
                isFullscreen
                  ? translate('markdown.mermaid.exitFullscreen')
                  : translate('markdown.mermaid.fullscreenLabel')
              "
              :aria-pressed="isFullscreen"
              :disabled="!canFullscreen"
              @click="toggleFullscreen"
            >
              <i
                :class="
                  isFullscreen
                    ? 'ri-fullscreen-exit-line'
                    : 'ri-fullscreen-line'
                "
                aria-hidden="true"
              ></i>
            </button>
            <button
              v-else
              type="button"
              class="btn btn-sm btn-square markdown-control shrink-0"
              :class="copied ? 'btn-success' : 'btn-ghost'"
              :aria-label="
                copied
                  ? translate('markdown.mermaid.copied')
                  : translate('markdown.mermaid.copyLabel')
              "
              @click="copy(source)"
            >
              <i
                :class="copied ? 'ri-check-line' : 'ri-file-copy-line'"
                aria-hidden="true"
              ></i>
            </button>
          </Tooltip>
        </nav>
      </template>
    </CodeHeader>

    <figure
      ref="previewStage"
      data-mermaid-preview
      :data-mermaid-ready="
        viewMode === 'preview' && renderStatus === 'ready' ? '' : undefined
      "
      class="group relative isolate min-w-0 overflow-hidden bg-base-200/50"
      :class="[
        isFullscreen ? 'min-h-0 flex-1' : '',
        !isFullscreen && viewMode === 'preview' ? 'min-h-36 md:min-h-56' : '',
      ]"
    >
      <div
        v-if="viewMode === 'preview' && renderStatus === 'loading'"
        role="status"
        aria-live="polite"
        class="absolute inset-0 flex items-center justify-center gap-3 text-sm text-base-content/70"
      >
        <span
          class="loading loading-spinner loading-sm"
          aria-hidden="true"
        ></span>
        <span>{{ translate("markdown.mermaid.loading") }}</span>
      </div>

      <div
        v-else-if="viewMode === 'preview' && renderStatus === 'error'"
        role="status"
        class="absolute inset-0 flex flex-col items-center justify-center gap-2 px-4 text-center text-sm text-base-content/70"
      >
        <i
          class="ri-error-warning-line text-[length:calc(var(--md-component-icon)*1.5)] text-warning"
          aria-hidden="true"
        ></i>
        <span>{{ translate("markdown.mermaid.invalid") }}</span>
      </div>

      <div
        ref="previewCanvas"
        v-show="viewMode === 'preview' && renderStatus === 'ready'"
        tabindex="0"
        role="img"
        :aria-label="translate('markdown.mermaid.diagramLabel')"
        class="mermaid-canvas absolute inset-0 cursor-grab touch-none overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-base-content/30 active:cursor-grabbing"
        @keydown="handleCanvasKeydown"
        @wheel.prevent="handleCanvasWheel"
        @pointerdown="startPan"
        @pointermove="movePan"
        @pointerup="endPan"
        @pointercancel="endPan"
      >
        <div ref="diagramHost" class="size-full">
          <pre
            ref="diagramElement"
            class="mermaid"
            :aria-hidden="renderStatus === 'ready' ? undefined : 'true'"
          ></pre>
        </div>
      </div>

      <CodeView
        v-show="viewMode === 'code'"
        :code="source"
        language="mermaid"
      />

      <div
        v-show="viewMode === 'preview' && renderStatus === 'ready'"
        class="join join-vertical pointer-events-none absolute end-2 bottom-2 z-10 overflow-hidden rounded-full border border-base-300 bg-base-100 opacity-0 shadow-sm transition-opacity duration-200 group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100"
        :aria-label="translate('markdown.mermaid.zoom')"
      >
        <Tooltip
          placement="left"
          as="button"
          trigger-class="inline-flex"
          type="button"
          class="btn btn-sm btn-square markdown-control btn-ghost join-item"
          :aria-label="translate('markdown.mermaid.zoomInLabel')"
          :text="translate('markdown.mermaid.zoomIn')"
          :disabled="!canZoomIn"
          @pointerdown="startHoldZoom(1, $event)"
          @pointerup="stopHoldZoom()"
          @pointercancel="stopHoldZoom()"
          @pointerleave="stopHoldZoom()"
          @blur="stopHoldZoom()"
          @click="handleZoomButtonClick(1)"
        >
          <i class="ri-add-line" aria-hidden="true"></i>
        </Tooltip>
        <Tooltip
          placement="left"
          as="button"
          trigger-class="inline-flex"
          type="button"
          class="btn btn-sm btn-square markdown-control btn-ghost join-item"
          :aria-label="translate('markdown.mermaid.resetLabel')"
          :text="translate('markdown.mermaid.reset')"
          :disabled="isDefaultView"
          @click="resetView"
        >
          <i class="ri-reset-left-line" aria-hidden="true"></i>
        </Tooltip>
        <Tooltip
          placement="left"
          as="button"
          trigger-class="inline-flex"
          type="button"
          class="btn btn-sm btn-square markdown-control btn-ghost join-item"
          :aria-label="translate('markdown.mermaid.zoomOutLabel')"
          :text="translate('markdown.mermaid.zoomOut')"
          :disabled="!canZoomOut"
          @pointerdown="startHoldZoom(-1, $event)"
          @pointerup="stopHoldZoom()"
          @pointercancel="stopHoldZoom()"
          @pointerleave="stopHoldZoom()"
          @blur="stopHoldZoom()"
          @click="handleZoomButtonClick(-1)"
        >
          <i class="ri-subtract-line" aria-hidden="true"></i>
        </Tooltip>
      </div>
    </figure>
  </section>
</template>

<script setup>
import Tooltip from "@/ui/display/Tooltip.vue";
import { useLocale } from "@/i18n";
import { useClipboard } from "@vueuse/core";
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";
import CodeHeader from "@/features/markdown/components/CodeHeader.vue";
import CodeView from "@/features/markdown/components/CodeView.vue";
import { useMermaidViewport } from "@/features/markdown/composables/useMermaidViewport";
import {
  styleMermaidSvg,
  renderMermaidSource,
} from "@/features/markdown/plugins/markdown-it-mermaid";

const { t: translate } = useLocale();

const props = defineProps({
  source: {
    type: String,
    default: "",
  },
});
const emit = defineEmits(["render-complete"]);

const DESKTOP_TARGET_LABEL_FONT_SIZE = 14;
const viewMode = ref("code");
const viewerRoot = ref(null);
const previewStage = ref(null);
const previewCanvas = ref(null);
const diagramHost = ref(null);
const diagramElement = ref(null);
const isFullscreen = ref(false);
const canFullscreen = ref(false);
const renderStatus = ref("idle");
let renderRequestId = 0;
let requestedWidth = 0;

const { copy, copied } = useClipboard({
  source: computed(() => props.source),
  legacy: true,
});

const diagramType = computed(() => {
  const source = props.source.trimStart();

  if (/^gantt\b/i.test(source)) return "gantt";
  if (/^timeline\b/i.test(source)) return "timeline";
  if (/^journey\b/i.test(source)) return "journey";

  if (/^(?:flowchart|graph)\b/i.test(source)) return "flowchart";
  if (/^stateDiagram(?:-v2)?\b/i.test(source)) return "state";
  if (/^classDiagram\b/i.test(source)) return "class";
  if (/^erDiagram\b/i.test(source)) return "er";
  if (/^requirementDiagram\b/i.test(source)) return "requirement";

  if (/^gitGraph\b/i.test(source)) return "gitGraph";
  if (/^swimlane-beta\b/i.test(source)) return "swimlane";
  if (/^xychart(?:-beta)?\b/i.test(source)) return "xychart";

  return null;
});

const isLeftToRightDiagram = computed(() => {
  const source = props.source;
  const type = diagramType.value;

  // 天然从左向右展开的图表
  if (type === "gantt" || type === "timeline" || type === "journey") {
    return true;
  }

  // flowchart / graph
  if (type === "flowchart") {
    return /^\s*(?:flowchart|graph)\s+LR\b/i.test(source);
  }

  // swimlane
  if (type === "swimlane") {
    return /^\s*swimlane-beta\s+LR\b/i.test(source);
  }

  // GitGraph 默认就是 LR
  if (type === "gitGraph") {
    return !/^\s*gitGraph\s+(?:TB|BT):/i.test(source);
  }

  // XY Chart 的 horizontal 也从左侧开始
  if (type === "xychart") {
    return /^\s*xychart(?:-beta)?\s+horizontal\b/i.test(source);
  }

  // state / class / ER / requirement
  if (
    type === "state" ||
    type === "class" ||
    type === "er" ||
    type === "requirement"
  ) {
    return /(?:^|\n)\s*direction\s+LR\b/i.test(source);
  }

  return false;
});

const isRightToLeftDiagram = computed(() => {
  const source = props.source;
  const type = diagramType.value;

  if (type === "flowchart") {
    return /^\s*(?:flowchart|graph)\s+RL\b/i.test(source);
  }

  if (type === "swimlane") {
    return /^\s*swimlane-beta\s+RL\b/i.test(source);
  }

  if (
    type === "state" ||
    type === "class" ||
    type === "er" ||
    type === "requirement"
  ) {
    return /(?:^|\n)\s*direction\s+RL\b/i.test(source);
  }

  return false;
});

const {
  canZoomIn,
  canZoomOut,
  isDefaultView,
  getDiagramWidth,
  getViewportOffsets,
  syncSvgCanvasSize,
  initializeSvgViewport,
  resetViewport,
  syncResponsiveLayout,
  syncResponsiveLabelScale,
  handleCanvasKeydown,
  handleCanvasWheel,
  startPan,
  movePan,
  endPan,
  startHoldZoom,
  stopHoldZoom,
  handleZoomButtonClick,
  resetView,
} = useMermaidViewport({
  viewerRoot,
  previewStage,
  previewCanvas,
  diagramHost,
  viewMode,
  renderStatus,
  isLeftToRightDiagram,
  isRightToLeftDiagram,
  onReflowWidth: (width) => {
    if (width !== requestedWidth) renderDiagram(width);
  },
});

const resetRenderedDiagram = () => {
  requestedWidth = 0;
  resetViewport();
};

const insertRenderedSvg = (svg) => {
  if (!diagramElement.value) return false;

  const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
  const parsedSvg = parsed.querySelector("svg");
  if (!parsedSvg) return false;

  const wrapper = document.createElement("div");
  wrapper.className = "mermaid-svg-wrapper";
  const diagram = document.importNode(parsedSvg, true);
  const initialWidth = Number.parseFloat(diagram.getAttribute("width"));
  const initialHeight = Number.parseFloat(diagram.getAttribute("height"));
  if (initialWidth > 0 && initialHeight > 0) {
    wrapper.style.width = `${initialWidth}px`;
    wrapper.style.height = `${initialHeight}px`;
  }
  syncSvgCanvasSize(diagram);
  wrapper.appendChild(diagram);
  diagramElement.value.replaceChildren(wrapper);
  styleMermaidSvg(diagram, getComputedStyle(viewerRoot.value));
  return true;
};

const renderDiagram = async (reflowWidth) => {
  const requestId = ++renderRequestId;
  const source = props.source.trim();
  const isReflow = reflowWidth !== undefined;
  if (!isReflow) {
    renderStatus.value = "loading";
    resetRenderedDiagram();
    diagramElement.value?.replaceChildren();
  }

  if (!source) {
    renderStatus.value = "error";
    emit("render-complete", { status: "error" });
    return;
  }

  try {
    const renderId = `mermaid-viewer-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2)}`;
    const fontFamily =
      getComputedStyle(viewerRoot.value)
        .getPropertyValue("--font-mono")
        .trim() || "monospace";
    const fontSize = DESKTOP_TARGET_LABEL_FONT_SIZE;
    if (!isReflow) {
      await document.fonts
        ?.load(`${fontSize}px ${fontFamily}`, source)
        .catch(() => {});
      if (requestId !== renderRequestId || source !== props.source.trim())
        return;
    }

    requestedWidth = reflowWidth ?? getDiagramWidth();
    const { svg } = await renderMermaidSource(renderId, source, {
      fontFamily,
      fontSize,
      maxWidth: requestedWidth || undefined,
      autoDirection: true,
    });
    if (requestId !== renderRequestId || source !== props.source.trim()) return;
    if (isReflow && viewMode.value !== "preview") {
      requestedWidth = 0;
      return;
    }
    if (isReflow && reflowWidth !== getDiagramWidth()) {
      syncResponsiveLayout();
      return;
    }
    const view = isReflow ? getViewportOffsets() : undefined;
    if (!insertRenderedSvg(svg))
      throw new Error(translate("markdown.mermaid.invalidSvg"));

    if (isReflow) {
      initializeSvgViewport(view);
      return;
    }
    renderStatus.value = "ready";
    await nextTick();
    if (requestId !== renderRequestId || source !== props.source.trim()) return;
    initializeSvgViewport();
    emit("render-complete", { status: "ready" });
    syncResponsiveLayout();
  } catch (error) {
    if (requestId !== renderRequestId || source !== props.source.trim()) return;
    console.warn("Mermaid 图表渲染失败", error);
    if (isReflow) return;
    renderStatus.value = "error";
    emit("render-complete", { status: "error" });
  }
};

const syncFullscreenState = () => {
  isFullscreen.value = document.fullscreenElement === viewerRoot.value;
  nextTick(syncResponsiveLabelScale);
};

const toggleFullscreen = async () => {
  if (!canFullscreen.value) return;

  if (document.fullscreenElement === viewerRoot.value) {
    await document.exitFullscreen();
    return;
  }

  await viewerRoot.value.requestFullscreen();
};

onMounted(() => {
  viewMode.value = "preview";
  canFullscreen.value = Boolean(
    viewerRoot.value?.requestFullscreen && document.exitFullscreen,
  );
  syncFullscreenState();
  document.addEventListener("fullscreenchange", syncFullscreenState);
  renderDiagram();
});

watch(
  viewMode,
  (mode) => {
    if (mode !== "preview") return;
    if (renderStatus.value === "idle") renderDiagram();
    else syncResponsiveLayout();
  },
  { flush: "post" },
);
watch(
  () => props.source,
  () => {
    renderRequestId += 1;
    renderStatus.value = "idle";
    resetRenderedDiagram();
    diagramElement.value?.replaceChildren();

    if (viewMode.value === "preview") {
      renderDiagram();
    }
  },
  { flush: "post" },
);

onBeforeUnmount(() => {
  renderRequestId += 1;
  document.removeEventListener("fullscreenchange", syncFullscreenState);
});
</script>

<style scoped>
@reference "@/assets/main.css";

[data-mermaid-viewer] {
  color: var(--reader-text-color, var(--color-base-content));
  --pele-bg: var(--color-base-100);
  --pele-fg: var(--reader-text-color, var(--color-base-content));
  --pele-muted: color-mix(in oklab, var(--pele-fg) 72%, var(--pele-bg));
  --pele-line: color-mix(in oklab, var(--color-primary) 76%, var(--pele-fg));
  --pele-surface: color-mix(in oklab, var(--color-primary) 14%, var(--pele-bg));
  --pele-surface-alt: color-mix(in oklab, var(--pele-fg) 7%, var(--pele-bg));
  --pele-border: color-mix(in oklab, var(--color-primary) 68%, var(--pele-fg));
  --pele-accent: var(--color-primary);
  --pele-critical: var(--color-error);
  --pele-radius: var(--radius-box);
  --pele-series-1: var(--color-primary);
  --pele-series-2: var(--color-secondary);
  --pele-series-3: var(--color-accent);
  --pele-series-4: var(--color-info);
  --pele-series-5: var(--color-success);
  --pele-series-6: var(--color-warning);
  --pele-series-7: var(--color-error);
  --pele-series-8: var(--color-neutral);
}

.markdown-diagram-tab {
  --tab-height: calc(var(--md-component-control) * 0.85);
  --tab-p: var(--md-component-gap);
}

[data-mermaid-viewer]:not(:fullscreen)
  [data-mermaid-preview][data-mermaid-ready] {
  height: var(--mermaid-canvas-height, auto);
}

.mermaid-canvas {
  contain: layout style;
}

pre.mermaid {
  @apply relative m-0 block size-full max-w-full overflow-hidden p-0 font-sans leading-normal tracking-normal;
}

:deep(.mermaid-svg-wrapper) {
  @apply pointer-events-none absolute top-1/2 left-1/2 origin-top-left select-none;
}

pre.mermaid :deep(svg) {
  @apply pointer-events-none m-0 block size-full max-w-none max-h-none overflow-visible select-none;
}

[data-mermaid-viewer]:fullscreen {
  @apply m-0 h-screen w-screen max-w-none overflow-hidden rounded-none border-0 bg-base-100 p-0 shadow-none;
}

[data-mermaid-viewer]:fullscreen [data-mermaid-preview] {
  @apply min-h-0 flex-1;
}
</style>
