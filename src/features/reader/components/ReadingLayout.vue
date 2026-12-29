<template>
  <component
    :is="rootTag"
    ref="layoutElement"
    v-bind="$attrs"
    :class="[
      'w-full min-w-0 max-w-full flex-1',
      scrollWithin && '@container/reader',
      resolvedPageClass,
    ]"
    :style="pageStyle"
    :data-theme="pageTheme || undefined"
  >
    <slot name="before" />

    <ContentGrid>
      <template #mobile-toc="{ compact, expand, toggle, setMenuOpen }">
        <slot
          name="mobile-toc"
          :progress="readingProgress"
          :compact="compact"
          :expand="expand"
          :toggle="toggle"
          :setMenuOpen="setMenuOpen"
        >
          <Toc
            v-if="showToc"
            mobile
            :compact="compact"
            :loading="tocLoading"
            @toggle-compact="toggle"
            @menu-open-change="setMenuOpen"
          >
            <template
              v-if="$slots['toc-footer'] && tocMobileFooter"
              #footer="slotProps"
            >
              <slot name="toc-footer" v-bind="slotProps" />
            </template>
          </Toc>
        </slot>
      </template>
      <template #toc>
        <slot name="toc" :progress="readingProgress">
          <Toc v-if="showToc" :loading="tocLoading">
            <template v-if="$slots['toc-footer']" #footer="slotProps">
              <slot name="toc-footer" v-bind="slotProps" />
            </template>
            <template v-if="$slots['toc-bottom']" #bottom="slotProps">
              <slot name="toc-bottom" v-bind="slotProps" />
            </template>
          </Toc>
        </slot>
      </template>
      <template #default><slot /></template>
      <template #aside><slot name="aside" /></template>
    </ContentGrid>

    <slot name="after" />
    <slot name="floating" />
  </component>

  <dialog
    v-if="$slots['format-setting']"
    ref="formatSettingDialogRef"
    class="modal modal-bottom lg:modal-start"
    @cancel.prevent="requestPlatformCloseFormatSetting"
  >
    <div
      class="modal-box flex h-full w-full max-w-2xl flex-col overflow-hidden p-0 max-lg:mx-auto lg:w-96"
    >
      <slot name="format-setting" />
    </div>
    <form method="dialog" class="modal-backdrop">
      <button
        :aria-label="translate('reader.settings.close')"
        @click.prevent="requestCloseFormatSetting"
      >
        {{ translate("reader.settings.close") }}
      </button>
    </form>
  </dialog>

  <Footer v-if="showFooter" />
</template>

<script setup>
import "@/assets/font/reader-fonts.css";
import { computed, ref, useSlots } from "vue";

import Footer from "@/features/site/components/Footer.vue";
import ContentGrid from "@/features/reader/components/ContentGrid.vue";
import Toc from "@/features/reader/components/Toc.vue";
import { provideReadingLayoutContext } from "@/features/reader/composables/useReadingLayoutContext";
import { useReadingToc } from "@/features/reader/composables/useReadingToc";
import { useModalClose } from "@/core/composables/useModalClose";
import { READER_GRID_CLASS, READER_PAGE_CLASS } from "@/features/reader/layout";
import { useLocale } from "@/i18n";

defineOptions({ inheritAttrs: false });

const props = defineProps({
  rootTag: {
    type: String,
    default: "main",
  },
  showFooter: {
    type: Boolean,
    default: true,
  },
  toc: {
    type: [Boolean, Object],
    default: false,
  },
  aside: {
    type: Boolean,
    default: true,
  },
  pageStyle: {
    type: [String, Array, Object],
    default: undefined,
  },
  pageTheme: {
    type: String,
    default: "",
  },
  classes: {
    type: Object,
    default: () => ({}),
  },
  scrollWithin: {
    type: Boolean,
    default: false,
  },
  stickyTop: {
    type: String,
    default: "2rem",
  },
});

const { t: translate } = useLocale();
const slots = useSlots();
const layoutElement = ref(null);
const scrollContainer = computed(() =>
  props.scrollWithin ? layoutElement.value : null,
);
const formatSettingDialogRef = ref(null);

const closeFormatSettingImmediately = () => {
  if (formatSettingDialogRef.value?.open) {
    formatSettingDialogRef.value.close();
  }
};
const formatSettingModal = useModalClose({
  onClose: closeFormatSettingImmediately,
});

const showToc = computed(() => Boolean(props.toc));
const tocConfig = computed(() =>
  typeof props.toc === "object" && props.toc ? props.toc : {},
);
const tocTitle = computed(() => tocConfig.value.title ?? "阅读进度");
const tocLoading = computed(() => Boolean(tocConfig.value.loading));
const tocMobileFooter = computed(() => tocConfig.value.mobileFooter !== false);
// 始终相对当前 Reader 的正文容器查询，避免多个阅读器或页面切换时全局选择器命中旧节点。
const tocSelector = computed(() => tocConfig.value.selector ?? "h1, h2, h3, h4");
const tocMinLevel = computed(() => tocConfig.value.minLevel ?? 1);
const tocMaxLevel = computed(() => tocConfig.value.maxLevel ?? 4);

const resolvedPageClass = computed(() =>
  props.classes.page !== undefined ? props.classes.page : READER_PAGE_CLASS,
);
const resolvedContainerClass = computed(() =>
  props.classes.container !== undefined ? props.classes.container : "py-6",
);
const resolvedContentClass = computed(() => props.classes.content ?? "");
const resolvedTocClass = computed(() => props.classes.toc ?? "");
const resolvedAsideClass = computed(() => props.classes.aside ?? "");

const showAside = computed(() => props.aside && Boolean(slots.aside));

const resolvedGridClass = computed(() => {
  if (props.classes.grid) return props.classes.grid;

  if (showToc.value && showAside.value) {
    return READER_GRID_CLASS;
  }

  if (showToc.value) {
    if (props.scrollWithin) {
      return "gap-y-8 @min-[48rem]/reader:grid-cols-[12rem_minmax(0,1fr)] @min-[48rem]/reader:gap-x-4";
    }
    return "gap-y-8 xl:grid-cols-[15rem_minmax(0,1fr)] xl:gap-x-8 2xl:grid-cols-[17rem_minmax(0,1fr)]";
  }

  if (showAside.value) {
    return "gap-y-8 xl:grid-cols-[minmax(0,1fr)_20rem] xl:gap-x-8 2xl:grid-cols-[minmax(0,1fr)_22rem]";
  }

  return "";
});

const {
  headings,
  activeHeadingId,
  readingProgress,
  scrollToHeading,
  handleContentReady,
} = useReadingToc({
  scrollContainer,
  showToc,
  tocSelector,
  tocMinLevel,
  tocMaxLevel,
  translate,
});

provideReadingLayoutContext({
  containerClass: resolvedContainerClass,
  gridClass: resolvedGridClass,
  contentClass: resolvedContentClass,
  tocClass: resolvedTocClass,
  asideClass: resolvedAsideClass,
  stickyTop: computed(() => props.stickyTop),
  scrollWithin: computed(() => props.scrollWithin),
  scrollContainer,
  showToc,
  showAside,
  tocTitle,
  headings,
  activeHeadingId,
  readingProgress,
  scrollToHeading,
  onContentReady: handleContentReady,
});

const openFormatSetting = () => {
  const dialog = formatSettingDialogRef.value;
  if (!dialog || dialog.open) return;

  formatSettingModal.activate();
  dialog.showModal();
};

const requestCloseFormatSetting = () => formatSettingModal.requestClose();
const requestPlatformCloseFormatSetting = () =>
  formatSettingModal.requestPlatformClose();

defineExpose({ layoutElement, openFormatSetting });
</script>
