<template>
  <section :class="['min-w-0 w-full max-w-full', resolvedContainerClass]">
    <!--
      移动端目录。
      注意：sticky 元素必须直接处在 ReaderBody 的长内容容器中，
      不能再套一个仅有目录自身高度的父级，否则滚动越过父级后 sticky 会失效。
    -->
    <div
      v-if="resolvedShowToc"
      ref="mobileTocBoundaryElement"
      aria-hidden="true"
      class="relative -top-2 h-0"
      :class="mobileTocVisibility"
    ></div>

    <aside
      v-if="resolvedShowToc"
      ref="mobileTocElement"
      data-reader-mobile-toc
      :aria-label="translate('reader.body.contents')"
      :class="[
        'sticky z-sticky [overflow-anchor:none]',
        mobileTocVisibility,
        mobileTocTopClass,
        mobileTocCompact && 'pointer-events-none',
      ]"
      :style="mobileTocStyle"
      @pointerdown="handleMobileTocPointerDown"
      @pointermove="handleMobileTocPointerMove"
      @pointerup="handleMobileTocPointerEnd"
      @pointercancel="resetMobileTocPointer"
      @click.capture="handleMobileTocClickCapture"
    >
      <div class="relative isolate">
        <div
          data-mobile-toc-backdrop
          aria-hidden="true"
          :class="[
            'pointer-events-none absolute -top-2 -bottom-4 -inset-x-(--reader-page-gutter,0px) z-0 bg-gradient-to-b from-base-100 via-base-100/80 to-transparent [contain:strict]',
            mobileTocCompact ? 'opacity-0' : 'opacity-100',
          ]"
        ></div>

        <div class="relative z-10">
          <slot
            name="mobile-toc"
            :compact="mobileTocCompact"
            :expand="expandMobileToc"
            :toggle="toggleMobileToc"
            :set-menu-open="setMobileTocMenuOpen"
          />
        </div>
      </div>
    </aside>

    <div
      v-if="resolvedShowToc"
      aria-hidden="true"
      class="h-4"
      :class="mobileTocVisibility"
    ></div>

    <!-- 主阅读区 -->
    <div
      ref="bodyElement"
      :class="[
        'reader-body-grid grid min-w-0 w-full max-w-full grid-cols-1 items-start',
        !resolvedScrollWithin && 'reader-body-grid--desktop-sticky-nav',
        resolvedGridClass,
      ]"
      :style="{ '--reader-sticky-offset': resolvedStickyTop }"
    >
      <aside
        v-if="resolvedShowToc"
        :class="[
          'sticky top-(--reader-sticky-top) hidden min-w-0 w-full max-w-full self-start',
          resolvedScrollWithin ? '@min-[48rem]/reader:block' : 'xl:block',
          resolvedTocClass,
        ]"
        :style="{
          height: resolvedScrollWithin
            ? `calc(90dvh - ${resolvedStickyTop})`
            : 'var(--reader-rail-height)',
        }"
        :aria-label="translate('reader.body.contents')"
      >
        <slot name="toc" />
      </aside>

      <!-- 真正的 article 语义由 Markdown.vue 提供 -->
      <div
        ref="contentElement"
        :class="[
          'min-w-0 w-full max-w-full',
          resolvedShowAside &&
            'border-b border-base-300 pb-8 xl:border-r xl:border-b-0 xl:pr-8 xl:pb-0',
          resolvedShowToc && (resolvedScrollWithin
            ? '@min-[48rem]/reader:border-l @min-[48rem]/reader:border-base-300 @min-[48rem]/reader:pl-4'
            : 'xl:border-l xl:border-base-300 xl:pl-8'),
          resolvedContentClass,
        ]"
      >
        <slot />
      </div>

      <ScrollableContainer
        v-if="resolvedShowAside"
        :class="[
          'min-w-0 w-full max-w-full lg:sticky lg:top-(--reader-sticky-top) lg:self-start',
          resolvedAsideClass,
        ]"
      >
        <aside
          class="max-h-[unset] lg:max-h-(--reader-rail-height) lg:overflow-y-auto scrollbar-none"
          :aria-label="translate('reader.body.aids')"
        >
          <slot name="aside" />
        </aside>
      </ScrollableContainer>
    </div>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";

import ScrollableContainer from "@/ui/display/ScrollableContainer.vue";
import { useMobileToc } from "@/features/reader/composables/useMobileToc";
import { useReadingLayoutContext } from "@/features/reader/composables/useReadingLayoutContext";
import { useLocale } from "@/i18n";

const { t: translate } = useLocale();
const layoutContext = useReadingLayoutContext();

const props = defineProps({
  containerClass: { type: [String, Array, Object], default: "" },
  gridClass: { type: [String, Array, Object], default: "" },
  contentClass: { type: [String, Array, Object], default: "" },
  tocClass: { type: [String, Array, Object], default: "" },
  asideClass: { type: [String, Array, Object], default: "" },
  stickyTop: { type: String, default: "12rem" },
  showToc: { type: Boolean, default: false },
  scrollContainer: { type: Object, default: null },
  showAside: { type: Boolean, default: false },
});

const emit = defineEmits(["content-ready"]);

const resolvedContainerClass = computed(
  () => layoutContext?.containerClass.value ?? props.containerClass,
);
const resolvedGridClass = computed(
  () => layoutContext?.gridClass.value ?? props.gridClass,
);
const resolvedContentClass = computed(
  () => layoutContext?.contentClass.value ?? props.contentClass,
);
const resolvedTocClass = computed(
  () => layoutContext?.tocClass.value ?? props.tocClass,
);
const resolvedAsideClass = computed(
  () => layoutContext?.asideClass.value ?? props.asideClass,
);
const resolvedStickyTop = computed(
  () => layoutContext?.stickyTop.value ?? props.stickyTop,
);
const resolvedScrollContainer = computed(
  () => layoutContext?.scrollContainer.value ?? props.scrollContainer,
);
const resolvedScrollWithin = computed(
  () =>
    layoutContext?.scrollWithin?.value ?? Boolean(resolvedScrollContainer.value),
);
const resolvedShowToc = computed(
  () => layoutContext?.showToc.value ?? props.showToc,
);
const resolvedShowAside = computed(
  () => layoutContext?.showAside.value ?? props.showAside,
);

const contentElement = ref(null);
const mobileTocBoundaryElement = ref(null);
const mobileTocElement = ref(null);
const bodyElement = ref(null);

const {
  compact: mobileTocCompact,
  visibilityClass: mobileTocVisibility,
  topClass: mobileTocTopClass,
  style: mobileTocStyle,
  expand: expandMobileToc,
  toggle: toggleMobileToc,
  setMenuOpen: setMobileTocMenuOpen,
  handlePointerDown: handleMobileTocPointerDown,
  handlePointerMove: handleMobileTocPointerMove,
  handlePointerEnd: handleMobileTocPointerEnd,
  resetPointer: resetMobileTocPointer,
  handleClickCapture: handleMobileTocClickCapture,
} = useMobileToc({
  boundaryElement: mobileTocBoundaryElement,
  tocElement: mobileTocElement,
  bodyElement,
  scrollContainer: resolvedScrollContainer,
});

onMounted(() => {
  layoutContext?.onContentReady?.(contentElement.value);
  emit("content-ready", contentElement.value);
});
</script>

<style>
.reader-body-grid {
  --reader-sticky-top: var(--reader-sticky-offset);
  --reader-rail-height: calc(100dvh - 2 * var(--reader-sticky-offset));
}

@media (min-width: 64rem) {
  .reader-body-grid--desktop-sticky-nav {
    --reader-sticky-top: calc(var(--navbar-height) + 1.5rem);
    --reader-rail-height: calc(100dvh - var(--navbar-height) - 3rem);
  }
}
</style>
