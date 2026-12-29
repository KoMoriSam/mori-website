<template>
  <div
    class="min-w-0"
    :class="[
      variant === 'boxed' &&
        'overflow-hidden rounded-box border border-base-300 bg-base-100 focus-within:border-primary',
      variant === 'framed' && 'flex flex-col',
      layout.fillHeight && 'flex min-h-0 flex-1 flex-col',
    ]"
    @keydown="handleShortcut"
  >
    <!-- 顶部栏：直接排布格式快捷栏，源码模式与预览统一收纳于尾部省略号菜单 -->
    <div
      class="flex flex-wrap items-center justify-between gap-2"
      :class="[
        variant === 'seamless'
          ? 'border-b border-base-300/70 pb-2'
          : variant === 'framed'
            ? [
                'border-b border-base-300 p-(--md-editor-inset,0.5rem)',
                layout.topBarClass,
              ]
            : 'min-h-10 border-b border-base-300 bg-base-200/45 px-2.5 py-1.5',
        layout.fillHeight && 'shrink-0',
      ]"
    >
      <button
        v-if="!isReadonly && activeMode === 'preview'"
        type="button"
        class="btn btn-ghost btn-xs shrink-0 font-normal"
        @click="togglePreviewAndFocus"
      >
        <i class="ri-arrow-left-s-line" aria-hidden="true"></i>
        {{ t("markdown.editor.exitPreview") }}
      </button>

      <Toolbar
        v-model="monospace"
        :disabled="disabled || loading || isReadonly || activeMode === 'preview'"
        :menu-disabled="disabled || loading || isReadonly"
        :exclude="effectiveExclude"
        :menu-groups="modeMenuGroups"
        class="min-w-0 flex-1 justify-start"
        @format="format"
        @menu-select="handleModeMenuSelect"
      />

      <slot name="toolbar-extra" />

      <span
        v-if="showInlineCount"
        class="shrink-0 text-xs tabular-nums text-base-content/50"
      >
        {{ model.length }} / {{ maxLength }}
      </span>
    </div>

    <!-- 主体区：单格网格叠放阅读层、冷加载占位、实时编辑层与预览层，避免切入/退出时闪现空白 -->
    <div
      class="relative min-w-0"
      :class="[
        variant === 'framed' && 'bg-(--md-editor-surface,transparent)',
        layout.fillHeight && 'flex min-h-0 flex-1 flex-col',
      ]"
    >
      <div
        class="relative min-w-0"
        :class="[
          variant === 'framed' && [
            'flex w-full flex-col overflow-y-auto scrollbar-thin',
            layout.fillHeight
              ? 'min-h-0 flex-1 max-h-none'
              : ['min-h-28', !disabled && !isReadonly && 'resize-y'],
            disabled && 'cursor-not-allowed bg-base-200/45',
          ],
          variant !== 'framed' &&
            layout.fillHeight &&
            'flex min-h-0 flex-1 flex-col',
        ]"
        :style="variant === 'framed' ? maxHeightStyle : undefined"
      >
        <div
          class="grid min-w-0 grid-cols-1"
          :class="
            variant === 'framed' || layout.fillHeight
              ? 'min-h-full flex-1 grid-rows-[minmax(0,1fr)]'
              : ''
          "
        >
          <!-- 只读层：通过 v-show 常驻保活，退出编辑零重建零闪现；冷加载编辑模块期间自动兜底占位 -->
          <div
            v-if="hasReadonlyLayer"
            v-show="showReadonlyLayer"
            class="col-start-1 row-start-1 relative min-w-0"
            :class="[
              contentPaddingClass,
              !isReadonly &&
                'pointer-events-none opacity-70 motion-safe:transition-opacity motion-safe:duration-150',
            ]"
            :aria-busy="!isReadonly || undefined"
          >
            <slot name="readonly">
              <component
                :is="rendererComponent"
                v-if="rendererComponent && model.trim()"
                :content="model"
                :content-id="
                  renderOptions.contentId || 'markdown-editor-preview'
                "
                :mode="renderOptions.mode || 'standard'"
                :layout="renderOptions.layout || 'standard'"
                :custom-markdown="renderOptions.customMarkdown"
                :prose-size="effectiveProseSize"
                :scope-anchors="Boolean(renderOptions.scopeAnchors)"
                :fetch-paragraph-counts="false"
                :manage-route-anchor="false"
                class="max-w-none min-w-0 wrap-break-word"
                dir="auto"
              />
            </slot>
            <span
              v-if="!isReadonly && showSlowLoader"
              class="loading loading-spinner loading-xs pointer-events-none absolute end-1 top-3 text-base-content/45"
              aria-hidden="true"
            ></span>
          </div>

          <!-- 无只读层时的冷加载占位（评论区、后台抽屉等首次加载 CodeMirror 期间保持同边距文本不塌陷） -->
          <div
            v-if="!hasReadonlyLayer && !editorVisible && activeMode !== 'preview'"
            class="col-start-1 row-start-1 relative min-w-0"
            :class="[
              contentPaddingClass,
              variant !== 'framed' &&
                (layout.fillHeight
                  ? 'min-h-0 flex-1 overflow-y-auto scrollbar-thin'
                  : minHeightClass),
              loading && 'invisible',
            ]"
            :style="variant !== 'framed' ? maxHeightStyle : undefined"
            aria-busy="true"
          >
            <div
              class="whitespace-pre-wrap wrap-break-word"
              :class="[
                effectiveProseSize === 'sm'
                  ? 'text-sm leading-relaxed'
                  : 'text-base leading-relaxed',
                model ? 'text-base-content/60' : 'text-base-content/45',
              ]"
              dir="auto"
            >
              {{ model || placeholder }}
            </div>
            <span
              v-if="showSlowLoader"
              class="loading loading-spinner loading-xs pointer-events-none absolute end-2.5 top-2.5 text-base-content/45"
              aria-hidden="true"
            ></span>
          </div>

          <!-- 实时/源码编辑层：同步解析并在 @ready 后立即展示，预览切换期间用 v-show 保留撤销栈与光标 -->
          <div
            v-if="!isReadonly && codeMirrorComponent"
            v-show="activeMode !== 'preview'"
            class="col-start-1 row-start-1 flex min-w-0 flex-col"
            :class="[
              variant === 'framed'
                ? 'min-h-full flex-1'
                : layout.fillHeight
                  ? 'min-h-0 flex-1 overflow-y-auto scrollbar-thin'
                  : minHeightClass,
              !editorVisible && 'pointer-events-none opacity-0',
              fadeEditorIn &&
                'motion-safe:transition-opacity motion-safe:duration-150 motion-safe:ease-out',
              loading && 'invisible',
            ]"
            :style="variant !== 'framed' ? maxHeightStyle : undefined"
          >
            <component
              :is="codeMirrorComponent"
              ref="editorRef"
              v-model="model"
              :mode="activeMode === 'source' ? 'source' : 'live'"
              :monospace="monospace"
              :disabled="disabled || loading"
              :seamless="variant === 'seamless'"
              :prose-size="effectiveProseSize"
              :placeholder="placeholder"
              :aria-label="ariaLabel || t('markdown.editor.liveLabel')"
              :max-length="maxLength"
              :autofocus="layout.autofocus"
              :exclude="effectiveExclude"
              class="h-full flex-1"
              @ready="handleEditorReady"
              @focusin="emit('focusin')"
              @toggle-source="setMode(activeMode === 'source' ? 'live' : 'source')"
            />
          </div>

          <!-- 完整预览层：首次打开后通过 v-show 保活，往返切换撰写与预览零闪现 -->
          <div
            v-if="!isReadonly && previewActivated"
            v-show="activeMode === 'preview'"
            class="col-start-1 row-start-1 min-w-0"
            :class="[
              contentPaddingClass,
              variant !== 'framed' &&
                (layout.fillHeight
                  ? 'min-h-0 flex-1 overflow-y-auto scrollbar-thin'
                  : minHeightClass),
            ]"
            :style="variant !== 'framed' ? maxHeightStyle : undefined"
          >
            <component
              :is="rendererComponent"
              v-if="rendererComponent && model.trim()"
              :content="model"
              :content-id="renderOptions.contentId || 'markdown-editor-preview'"
              :mode="renderOptions.mode || 'standard'"
              :layout="renderOptions.layout || 'standard'"
              :custom-markdown="renderOptions.customMarkdown"
              :prose-size="effectiveProseSize"
              :scope-anchors="Boolean(renderOptions.scopeAnchors)"
              :fetch-paragraph-counts="false"
              :manage-route-anchor="false"
              class="max-w-none min-w-0 wrap-break-word"
              dir="auto"
            />
            <div
              v-else-if="model.trim()"
              class="flex min-h-24 items-center justify-center py-4"
              role="status"
              aria-busy="true"
            >
              <span
                class="loading loading-spinner loading-sm text-base-content/50"
                aria-hidden="true"
              ></span>
            </div>
            <p v-else class="py-4 text-center text-sm text-base-content/55">
              {{ t("markdown.editor.emptyPreview") }}
            </p>
          </div>
        </div>

        <div
          v-if="loading && !isReadonly && activeMode !== 'preview'"
          class="pointer-events-none absolute inset-0 p-3"
          aria-hidden="true"
        >
          <div class="skeleton h-3.5 w-36 max-w-full rounded-sm"></div>
        </div>
      </div>
    </div>

    <!-- 底栏：自定义插槽或字数计数 -->
    <slot name="footer">
      <div
        v-if="showFooterCount"
        class="flex items-center justify-end border-t border-base-300 bg-base-200/45 px-3 py-1.5 text-xs text-base-content/60"
      >
        <span class="tabular-nums">{{ model.length }} / {{ maxLength }}</span>
      </div>
    </slot>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, useSlots, watch } from "vue";
import { useLocale } from "@/i18n";
import { useMarkdownEditorState } from "../composables/useMarkdownEditorState";
import Toolbar from "./Toolbar.vue";

const model = defineModel({ type: String, required: true });

const props = defineProps({
  variant: {
    type: String,
    default: "boxed",
    validator: (value) => ["boxed", "seamless", "framed"].includes(value),
  },
  disabled: Boolean,
  loading: Boolean,
  placeholder: { type: String, default: "" },
  ariaLabel: { type: String, default: "" },
  maxLength: { type: Number, default: 20000 },
  exclude: { type: Array, default: () => [] },
  layout: { type: Object, default: () => ({}) },
  renderOptions: { type: Object, default: () => ({}) },
});

const emit = defineEmits(["save", "submit", "cancel", "focusin"]);
const slots = useSlots();
const { t } = useLocale();
const editorRef = ref(null);
let pendingFocus = null;

const isReadonly = computed(() => Boolean(props.layout.readonly));
const previewDisabled = computed(() => Boolean(props.layout.previewDisabled));
const hasReadonlySlot = computed(() => Boolean(slots.readonly));

const {
  activeMode,
  monospace,
  codeMirrorComponent,
  rendererComponent,
  editorVisible,
  fadeEditorIn,
  previewActivated,
  showSlowLoader,
  hasReadonlyLayer,
  showReadonlyLayer,
  onEditorReady,
  setMode: applyMode,
  togglePreview: applyTogglePreview,
} = useMarkdownEditorState({ isReadonly, previewDisabled, hasReadonlySlot });

const effectiveExclude = computed(() =>
  activeMode.value === "source"
    ? props.exclude
    : [...props.exclude, "monospace"],
);

const modeMenuGroups = computed(() => [
  {
    items: [
      {
        id: "editor:source",
        icon: "ri-code-s-slash-line",
        label: t("markdown.editor.sourceMode"),
        checked: activeMode.value === "source",
      },
      {
        id: "editor:preview",
        icon: "ri-eye-line",
        label: t("markdown.editor.preview"),
        checked: activeMode.value === "preview",
        disabled: previewDisabled.value,
      },
    ],
  },
]);

const effectiveProseSize = computed(
  () =>
    props.renderOptions.proseSize || (props.layout.compact ? "sm" : undefined),
);

const contentPaddingClass = computed(() =>
  props.variant === "seamless" ? "pt-3" : "p-3",
);

const showCount = computed(
  () => props.layout.showCount !== false && props.maxLength > 0,
);
const showInlineCount = computed(
  () => showCount.value && props.variant === "seamless",
);
const showFooterCount = computed(
  () => showCount.value && props.variant === "boxed",
);

const minHeightClass = computed(() => {
  if (props.layout.compact) return "min-h-24";
  if (props.variant === "seamless") return "min-h-40";
  return "min-h-60";
});

const maxHeightStyle = computed(() =>
  props.layout.maxHeight && !props.layout.fillHeight
    ? { maxHeight: props.layout.maxHeight, overflowY: "auto" }
    : undefined,
);

const shortcuts = { b: "bold", i: "italic", k: "link", "`": "code" };

function setMode(nextMode) {
  if (applyMode(nextMode)) {
    void nextTick(() => editorRef.value?.focus());
  }
}

function togglePreviewAndFocus() {
  if (applyTogglePreview()) {
    void nextTick(() => editorRef.value?.focus());
  }
}

function handleModeMenuSelect(id) {
  if (id === "editor:source") {
    setMode(activeMode.value === "source" ? "live" : "source");
  } else if (id === "editor:preview") {
    togglePreviewAndFocus();
  }
}

function format(action) {
  if (
    props.disabled ||
    props.loading ||
    isReadonly.value ||
    activeMode.value === "preview"
  ) {
    return;
  }
  editorRef.value?.applyFormat(action);
}

function handleEditorReady() {
  onEditorReady();
  if (pendingFocus) {
    const options = pendingFocus;
    pendingFocus = null;
    editorRef.value?.focus(options);
  }
}

watch(isReadonly, (readonly) => {
  if (readonly) pendingFocus = null;
});

onBeforeUnmount(() => {
  pendingFocus = null;
});

function focus(options) {
  if (isReadonly.value || props.disabled || props.loading) return;
  if (activeMode.value === "preview") {
    pendingFocus = options ?? {};
    if (applyTogglePreview() && editorRef.value) {
      void nextTick(() => {
        if (!pendingFocus) return;
        const nextOptions = pendingFocus;
        pendingFocus = null;
        editorRef.value?.focus(nextOptions);
      });
    }
    return;
  }
  if (editorRef.value) {
    editorRef.value.focus(options);
  } else {
    pendingFocus = options ?? {};
  }
}

function getSelection() {
  return (
    editorRef.value?.getSelection() ?? {
      start: model.value.length,
      end: model.value.length,
    }
  );
}

function setSelection(start, end = start) {
  editorRef.value?.setSelection(start, end);
}

function handleShortcut(event) {
  if (
    props.disabled ||
    props.loading ||
    isReadonly.value ||
    event.isComposing
  ) {
    return;
  }
  if (
    event.key === "Escape" &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey
  ) {
    if (!document.querySelector("dialog[open]")) {
      emit("cancel", event);
    }
    return;
  }
  if ((!event.ctrlKey && !event.metaKey) || event.altKey) return;
  const key = event.key.toLowerCase();
  if (key === "p" && event.shiftKey) {
    event.preventDefault();
    togglePreviewAndFocus();
  } else if (key === "e" && !event.shiftKey) {
    event.preventDefault();
    setMode(activeMode.value === "source" ? "live" : "source");
  } else if (key === "s" && !event.shiftKey) {
    event.preventDefault();
    emit("save");
  } else if (key === "enter") {
    event.preventDefault();
    emit("submit");
  } else if (
    !event.shiftKey &&
    shortcuts[key] &&
    activeMode.value !== "preview"
  ) {
    event.preventDefault();
    format(shortcuts[key]);
  }
}

defineExpose({
  focus,
  getSelection,
  setSelection,
  format,
  setMode,
  togglePreview: togglePreviewAndFocus,
});
</script>
