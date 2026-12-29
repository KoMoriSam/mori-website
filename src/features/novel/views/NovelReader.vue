<template>
  <ReadingLayout
    ref="readerRef"
    :show-footer="!isMobileReader"
    :toc="!isMobileReader"
    :aside="!isMobileReader"
    :classes="readerLayoutClasses"
    :page-style="readerPageStyle"
    :page-theme="readerPageTheme"
  >
    <template #mobile-toc="{ compact, toggle, setMenuOpen, progress }">
      <ChapterToc
        mobile
        :compact="compact"
        :page-progress="progress"
        @toggle-compact="toggle"
        @menu-open-change="setMenuOpen"
      />
    </template>
    <template #toc="{ progress }">
      <ChapterToc :page-progress="progress">
        <template v-if="showSidebarChapterNav" #bottom>
          <ChapterController variant="sidebar" />
        </template>
      </ChapterToc>
    </template>

    <section
      ref="scrollRef"
      class="min-w-0 w-full max-w-full overflow-x-clip"
      :class="{ 'relative isolate flex h-full min-h-0 flex-col': isMobileReader }"
      @pointerdown.capture="handleReaderPointerDown"
      @pointermove.capture="handleReaderPointerMove"
      @pointerup.capture="handleReaderPointerUp"
      @pointercancel.capture="handleReaderPointerCancel"
      @contextmenu.capture="handleReaderContextMenu"
      :style="
        isMobileReader
          ? {
              '--mobile-reader-content-padding-block': '0.5rem',
              '--mobile-reader-shell-padding-bottom': '0rem',
              color: readerCustomTextColor || undefined,
              backgroundColor: readerCustomBackgroundColor || undefined,
            }
          : undefined
      "
    >
      <LoadingPlaceholder
        v-if="!isMobileReader && !currentChapter"
        kind="novel"
        :page="false"
      />
      <LoadingPlaceholder
        v-if="showMobileInitialSkeleton"
        kind="novel"
        :page="false"
        :chapter="currentChapter"
        :class="currentChapter ? 'absolute inset-0 z-20 bg-base-100' : ''"
        :style="
          currentChapter && readerCustomBackgroundColor
            ? { backgroundColor: readerCustomBackgroundColor }
            : undefined
        "
      />

      <PagedReader
        v-if="currentChapter && isMobileReader && isPagedMobileReader"
        ref="activeMobileReaderRef"
        :content="currentChapterContent"
        :chapter="currentChapter"
        :chapter-stats="chapterStats"
        :header-data="chapterHeaderData"
        :style-configs="styleConfigs"
        :is-loading="isLoadingContent"
        :controls-open="mobileReaderControlsOpen"
        :tap-zones="mobileTapZones"
        :wheel-pagination="mobileWheelPagination"
        @controls-open-change="mobileReaderControlsOpen = $event"
        @reader-action="handleMobileReaderAction"
        @text-context="openContextMenu"
        @controller-state="updateMobileControllerState"
        @open-comments="handleChapterComments"
        @loading-overlay-change="handleMobileLoadingOverlayChange"
      />

      <ScrollReader
        v-else-if="currentChapter && isMobileReader"
        ref="activeMobileReaderRef"
        :content="currentChapterContent"
        :chapter="currentChapter"
        :chapter-stats="chapterStats"
        :header-data="chapterHeaderData"
        :style-configs="styleConfigs"
        :is-loading="isLoadingContent"
        :controls-open="mobileReaderControlsOpen"
        :tap-zones="mobileTapZones"
        :restore-chapter-start="restoreMobileScrollToChapterStart"
        @controller-state="updateMobileControllerState"
        @reader-action="handleMobileReaderAction"
        @text-context="openContextMenu"
        @chapter-start-restored="restoreMobileScrollToChapterStart = false"
        @open-comments="handleChapterComments"
        @loading-overlay-change="handleMobileLoadingOverlayChange"
      />

      <ReaderStatusBar
        v-if="currentChapter && isMobileReader"
        book-title="向远方"
        :volume-title="currentChapter.volumeTitle"
        :chapter-title="getChapterDisplayTitle(currentChapter)"
        :current-page="mobileControllerState.currentPage"
        :total-pages="mobileControllerState.totalPages"
        :reading-progress="mobileControllerState.readingProgress"
      />

      <ReaderControls
        v-if="currentChapter && isMobileReader"
        ref="mobileReaderControlsRef"
        :current-page="mobileControllerState.currentPage"
        :total-pages="mobileControllerState.totalPages"
        :pagination-ready="mobileControllerState.paginationReady"
        :controls-open="mobileReaderControlsOpen"
        :reading-progress="mobileControllerState.readingProgress"
        :page-progress="mobileControllerState.pageProgress"
        :reading-mode="mobileReadingMode"
        @change-page="callMobileReaderAction('goToPage', $event)"
        @change-chapter="callMobileReaderAction('turnChapter', $event)"
        @controls-open-change="mobileReaderControlsOpen = $event"
        @refresh-content="handleRefreshContent"
        @show-reader-hint="callMobileReaderAction('triggerReaderHint')"
      />

      <Transition
        enter-active-class="transition-opacity duration-150"
        enter-from-class="opacity-0"
        leave-active-class="transition-opacity duration-150"
        leave-to-class="opacity-0"
      >
        <div
          v-if="
            currentChapter &&
            isMobileReader &&
            mobileHasRenderedChapter &&
            mobileChapterLoading
          "
          class="fixed inset-0 z-modal grid place-items-center backdrop-blur-[1px]"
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
          :aria-label="translate('novel.reader.loadingLabel')"
          @pointerdown.stop
          @click.stop
        >
          <div class="flex flex-col items-center gap-3">
            <span class="loading loading-spinner loading-lg"></span>
            <span class="text-sm font-medium">{{
              translate("novel.reader.loading")
            }}</span>
          </div>
        </div>
      </Transition>

      <ReaderContextMenu
        v-if="contextMenuMounted"
        v-model="contextMenuOpen"
        :context="textContext"
        :share-meta="textShareMeta"
        @search="openContextSearch"
        @comment="handleChapterComments"
      />

      <Renderer
        layout="reading"
        v-if="currentChapter && !isMobileReader"
        :content="currentChapterContent"
        :is-loading="isLoadingContent"
        :show-loading="false"
        :header-data="chapterHeaderData"
        :style-configs="styleConfigs"
      >
        <template #before>
          <ChapterHeader
            class="not-prose"
            :chapter="currentChapter"
            :stats="chapterStats"
            @open-comments="handleChapterComments"
          />
        </template>

        <template #loading>
          <LoadingPlaceholder
            kind="novel"
            :page="false"
            :show-header="false"
          />
        </template>

        <template #after>
          <span ref="endMarker" class="block h-0" aria-hidden="true"></span>
          <ChapterController
            v-if="!isLoadingContent"
            class="not-prose xl:hidden"
          />
        </template>
      </Renderer>
    </section>

    <template #aside>
      <section
        class="mb-4 flex min-w-0 shrink-0 flex-wrap items-center justify-between gap-2"
      >
        <h2 class="min-w-0 text-2xl font-serif font-bold wrap-break-word">
          {{
            currentMapping === "title"
              ? translate("novel.reader.chapterComments")
              : translate("novel.reader.bookComments")
          }}
        </h2>

        <button
          type="button"
          class="btn btn-info btn-soft btn-xs shrink-0"
          @click="commentToggle"
        >
          {{
            currentMapping === "title"
              ? translate("novel.reader.showBookComments")
              : translate("novel.reader.showChapterComments")
          }}
        </button>
      </section>

      <Thread
        :key="commentKey"
        scroll-mode="sidebar"
        :scope="currentMapping === 'title' ? 'chapter' : 'book'"
        :target="currentMapping === 'title' ? currentChapterUuid : bookTerm"
      />
    </template>

    <template v-if="!isMobileReader" #floating>
      <FloatingActionButton :actions="fabActions" />
    </template>

    <template #format-setting>
      <FormatSetting />
    </template>
  </ReadingLayout>

  <Modal
    :visible="!isMobileReader && chapterCommentsOpen"
    :title="translate('novel.reader.chapterComments')"
    button-mode="close"
    scroll-content="nested"
    panel-class="h-[min(82dvh,46rem)]"
    @close="chapterCommentsOpen = false"
  >
    <template #description>
      <Thread
        v-if="!isMobileReader"
        :key="`chapter-comments-dialog-${commentKey}`"
        scroll-mode="dialog"
        compact-editor
        scope="chapter"
        :target="currentChapterUuid"
      />
    </template>
  </Modal>
</template>

<script setup>
import {
  computed,
  defineAsyncComponent,
  h,
  nextTick,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  ref,
  watch,
} from "vue";
import { storeToRefs } from "pinia";
import { useMediaQuery } from "@vueuse/core";
import { useRoute, useRouter } from "vue-router";

import { bookTerm } from "@/../shared/discussions.js";
import CommentsPlaceholder from "@/features/comments/components/CommentsPlaceholder.vue";
import FloatingActionButton from "@/ui/controls/FloatingActionButton.vue";
import Modal from "@/ui/overlay/Modal.vue";
import Renderer from "@/features/markdown/components/Renderer.vue";
import ChapterController from "@/features/novel/components/ChapterController.vue";
import ChapterHeader from "@/features/novel/components/ChapterHeader.vue";
import ChapterToc from "@/features/novel/components/ChapterToc.vue";
import ReaderControls from "@/features/novel/mobile/ReaderControls.vue";
import ReaderStatusBar from "@/features/novel/mobile/ReaderStatusBar.vue";
import LoadingPlaceholder from "@/features/reader/components/LoadingPlaceholder.vue";

const Thread = defineAsyncComponent({
  loader: () => import("@/features/comments/components/Thread.vue"),
  loadingComponent: {
    setup: (_, { attrs }) => () =>
      h(CommentsPlaceholder, {
        sidebar: attrs["scroll-mode"] === "sidebar",
        compactEditor: attrs["compact-editor"] != null && attrs["compact-editor"] !== false,
      }),
  },
  delay: 0,
});
const PagedReader = defineAsyncComponent(
  () => import("@/features/novel/mobile/PagedReader.vue"),
);
const ScrollReader = defineAsyncComponent(
  () => import("@/features/novel/mobile/ScrollReader.vue"),
);
import FormatSetting from "@/features/reader/components/FormatSetting.vue";
import ReadingLayout from "@/features/reader/components/ReadingLayout.vue";
import { provideMarkdownAvatars } from "@/features/markdown/composables/useMarkdownAvatars";
import { useCommentScope } from "@/features/novel/composables/useCommentScope";
import {
  ReaderContextMenu,
  buildReaderShareMeta,
  useReaderShell,
} from "@/features/reader/composables/useReaderShell";
import { usePosTracker } from "@/core/composables/usePosTracker";
import { scrollToTop } from "@/core/composables/useScrollTo";
import { MOBILE_READING_MODES } from "@/features/reader/presets";
import {
  onMobileReaderVolumeKey,
  setMobileReaderNavbarVisible,
} from "@/features/reader/utils/mobile-reader-events";
import {
  MOBILE_READER_CONTAINER_CLASS,
  MOBILE_READER_CONTENT_CLASS,
  MOBILE_READER_GRID_CLASS,
  MOBILE_READER_PAGE_CLASS,
  READER_GRID_CLASS,
  READER_PAGE_CLASS,
} from "@/features/reader/layout";
import { useLocale } from "@/i18n";
import { FULL_DATE_OPTIONS } from "@/i18n/format-date.js";
import { novelAssetBase } from "@/features/novel/release";
import { useNovelStore } from "@/features/novel/store";
import { useReaderStore } from "@/features/reader/store";
import {
  getChapterContextTitle,
  getChapterDisplayTitle,
} from "@/features/novel/utils/format-label";
import {
  getReaderSurfaceStyle,
  resolveReaderAppearance,
} from "@/features/reader/utils/reader-appearance";

provideMarkdownAvatars(novelAssetBase);

const { t: translate, date: formatLocalizedDate } = useLocale();

const novelStore = useNovelStore();
const {
  currentChapter,
  currentChapterContent,
  currentChapterIndex,
  currentChapterUuid,
  flatChapters,
  isLoadingContent,
} = storeToRefs(novelStore);

const showSidebarChapterNav = computed(
  () =>
    Boolean(currentChapter.value) &&
    currentChapterIndex.value >= 0 &&
    (currentChapterIndex.value > 0 ||
      currentChapterIndex.value + 1 < flatChapters.value.length),
);

const readerStore = useReaderStore();
const {
  styleConfigs,
  mobileReadingMode,
  mobileTapZones,
  mobileWheelPagination,
  mobileVolumePagination,
} = storeToRefs(readerStore);

const router = useRouter();
const route = useRoute();
const isMobileReader = useMediaQuery("(max-width: 1023px)");
const isDesktopReader = computed(() => !isMobileReader.value);

const stopNovelPosTracker = ref(null);
const readerRef = ref(null);
const trackedReaderContext = ref("");
const mobileReaderControlsOpen = ref(false);
const mobileChapterLoading = ref(true);
const mobileHasRenderedChapter = ref(false);
let lastRenderedMobileChapterUuid = "";
const showMobileInitialSkeleton = computed(
  () =>
    isMobileReader.value &&
    (!currentChapter.value || !mobileHasRenderedChapter.value),
);
const handleMobileLoadingOverlayChange = (visible) => {
  mobileChapterLoading.value = Boolean(visible);
  if (!visible && currentChapter.value?.uuid && !isLoadingContent.value) {
    mobileHasRenderedChapter.value = true;
    lastRenderedMobileChapterUuid = String(currentChapter.value.uuid);
  }
};
const activeMobileReaderRef = ref(null);
const mobileReaderControlsRef = ref(null);
const chapterCommentsOpen = ref(false);
const restoreMobileScrollToChapterStart = ref(false);
let mobileControlOpenTimer = 0;
const mobileControllerState = ref({
  currentPage: 1,
  totalPages: 1,
  paginationReady: false,
  readingProgress: 0,
  pageProgress: 0,
});

const trackedChapterId = computed(() =>
  String(currentChapterUuid.value || "").trim(),
);
const trackedChapterReady = computed(() => {
  const chapterId = trackedChapterId.value;
  const permalink = novelStore.getPermalinkByUuid(chapterId);

  return Boolean(
    chapterId &&
    permalink &&
    route.name === "novel-reader" &&
    route.params.volumeSlug === permalink.volumeSlug &&
    route.params.chapterSlug === permalink.chapterSlug &&
    !isLoadingContent.value &&
    currentChapterContent.value.length > 0,
  );
});

const { currentMapping, commentToggle } = useCommentScope();
const commentVersion = ref(0);
const commentTerm = computed(() =>
  currentMapping.value === "title"
    ? getChapterContextTitle(currentChapter.value)
    : bookTerm,
);
const commentKey = computed(
  () => `${currentMapping.value}-${commentTerm.value}-${commentVersion.value}`,
);
const remountComments = () => {
  commentVersion.value += 1;
};

watch(
  () => [currentChapterUuid.value, currentMapping.value],
  () => {
    remountComments();
  },
  { immediate: true },
);

const handleRefreshContent = async () => {
  if (isLoadingContent.value) return;
  await novelStore.refreshChapters();
  await novelStore.loadChapterContent(true);
  remountComments();
};

const {
  scrollRef,
  endMarker,
  contextMenuMounted,
  contextMenuOpen,
  textContext,
  openContextMenu,
  openContextSearch,
  handleContextMenu: handleReaderContextMenu,
  handlePointerCancel: handleReaderPointerCancel,
  handlePointerDown: handleReaderPointerDown,
  handlePointerMove: handleReaderPointerMove,
  handlePointerUp: handleReaderPointerUp,
  analyticsAvailable,
  contentReads: chapterReads,
  formatCount: formatReadCount,
  engagementItems,
  fabActions,
} = useReaderShell({
  readerRef,
  contentType: "novel",
  contentId: trackedChapterId,
  discussionTerm: () => getChapterContextTitle(currentChapter.value),
  ready: trackedChapterReady,
  loading: isLoadingContent,
  contextEnabled: isDesktopReader,
  onContextSearch: (keyword) => {
    if (!isMobileReader.value) return false;
    void openMobileControl("search", keyword);
    return true;
  },
  refreshLabelKey: "novel.reader.refreshContent",
  onRefresh: handleRefreshContent,
  backKey: "cover",
  backLabelKey: "novel.reader.cover",
  onBack: () => {
    scrollToTop();
    router.push({ name: "novel" });
  },
});

const updateMobileControllerState = (state = {}) => {
  mobileControllerState.value = {
    ...mobileControllerState.value,
    ...state,
  };
};

const callMobileReaderAction = (name, ...args) => {
  const action = activeMobileReaderRef.value?.[name];
  if (typeof action === "function") action(...args);
};
const openMobileControl = async (name, keyword = "", mapping = "") => {
  mobileReaderControlsOpen.value = true;
  setMobileReaderNavbarVisible(true);
  await nextTick();

  // 九宫格动作由 pointerup 触发；等同一次合成 click 完成后再显示 modal，
  // 避免刚生成的 backdrop 接收到这次点击并立即把 modal 关闭。
  window.clearTimeout(mobileControlOpenTimer);
  mobileControlOpenTimer = window.setTimeout(() => {
    void mobileReaderControlsRef.value?.openControl({ name, keyword, mapping });
  }, 0);
};
const handleChapterComments = (event) => {
  event?.preventDefault?.();
  currentMapping.value = "title";
  if (!isMobileReader.value) {
    chapterCommentsOpen.value = true;
    return;
  }

  void openMobileControl("comments", "", "title");
};
const handleMobileReaderAction = (action) => {
  if (action === "menu") {
    mobileReaderControlsOpen.value = !mobileReaderControlsOpen.value;
    setMobileReaderNavbarVisible(mobileReaderControlsOpen.value);
    return;
  }
  if (action === "previous-page") callMobileReaderAction("turnPage", -1);
  else if (action === "next-page") callMobileReaderAction("turnPage", 1);
  else if (action === "previous-chapter")
    callMobileReaderAction("turnChapter", -1);
  else if (action === "next-chapter") callMobileReaderAction("turnChapter", 1);
  else if (["toc", "search"].includes(action)) {
    void openMobileControl(action);
  } else if (action === "help") callMobileReaderAction("triggerReaderHint");
};
const handleNativeVolumeKey = (direction) => {
  if (!isMobileReader.value || !mobileVolumePagination.value) return;
  callMobileReaderAction("turnPage", direction);
};
const handleVolumeKeydown = (event) => {
  if (!isMobileReader.value || !mobileVolumePagination.value) return;
  if (["VolumeDown", "AudioVolumeDown"].includes(event.key)) {
    event.preventDefault();
    callMobileReaderAction("turnPage", 1);
  } else if (["VolumeUp", "AudioVolumeUp"].includes(event.key)) {
    event.preventDefault();
    callMobileReaderAction("turnPage", -1);
  }
};

const isPagedMobileReader = computed(
  () => mobileReadingMode.value === MOBILE_READING_MODES.PAGED,
);
watch(
  mobileReadingMode,
  (mode, previousMode) => {
    restoreMobileScrollToChapterStart.value = Boolean(
      isMobileReader.value &&
      previousMode === MOBILE_READING_MODES.PAGED &&
      mode === MOBILE_READING_MODES.SCROLL &&
      mobileControllerState.value.paginationReady &&
      mobileControllerState.value.currentPage === 1,
    );
  },
  { flush: "sync" },
);

const readerAppearance = computed(() =>
  resolveReaderAppearance(styleConfigs.value),
);
const readerPageTheme = computed(() =>
  isMobileReader.value ? readerAppearance.value.semanticTheme : "",
);
const readerCustomTextColor = computed(() =>
  isMobileReader.value ? readerAppearance.value.textColor : "",
);
const readerCustomBackgroundColor = computed(() =>
  isMobileReader.value ? readerAppearance.value.backgroundColor : "",
);
const readerPageStyle = computed(() =>
  isMobileReader.value
    ? getReaderSurfaceStyle(styleConfigs.value, { includeThemeVars: true })
    : undefined,
);
const readerLayoutClasses = computed(() => ({
  page: isMobileReader.value ? MOBILE_READER_PAGE_CLASS : READER_PAGE_CLASS,
  container: isMobileReader.value ? MOBILE_READER_CONTAINER_CLASS : "py-6",
  grid: isMobileReader.value ? MOBILE_READER_GRID_CLASS : READER_GRID_CLASS,
  content: isMobileReader.value ? MOBILE_READER_CONTENT_CLASS : "",
  aside:
    "lg:[&>aside]:flex lg:[&>aside]:flex-col xl:[&>aside]:h-(--reader-rail-height) xl:[&>aside]:max-h-none xl:[&>aside]:overflow-hidden",
}));

const disposeNovelPosTracker = () => {
  if (typeof stopNovelPosTracker.value === "function") {
    stopNovelPosTracker.value();
  }

  stopNovelPosTracker.value = null;
  trackedReaderContext.value = "";
};

const setupNovelPosTracker = () => {
  if (import.meta.env.SSR) return;

  const chapterId = String(currentChapterUuid.value || "");
  const permalink = novelStore.getPermalinkByUuid(chapterId);
  const routeMatchesContent = Boolean(
    route.name === "novel-reader" &&
    permalink &&
    route.params.volumeSlug === permalink.volumeSlug &&
    route.params.chapterSlug === permalink.chapterSlug,
  );
  const shouldTrack =
    routeMatchesContent &&
    !isLoadingContent.value &&
    currentChapterContent.value.length > 0 &&
    !isMobileReader.value &&
    Boolean(chapterId);

  if (!shouldTrack) {
    disposeNovelPosTracker();
    return;
  }

  const readerContext = chapterId;
  if (
    trackedReaderContext.value === readerContext &&
    stopNovelPosTracker.value
  ) {
    return;
  }

  disposeNovelPosTracker();
  stopNovelPosTracker.value = usePosTracker(
    router,
    () => novelStore.updateTitle(route),
    {
      getContextId: () => String(currentChapterUuid.value || ""),
      isActive: () => router.currentRoute.value.name === "novel-reader",
      posSelector:
        ".markdown-reading h1[id], .markdown-reading h2[id], .markdown-reading h3[id], .markdown-reading h4[id], .markdown-reading h5[id], .markdown-reading h6[id], .markdown-reading p[id]",
    },
  );
  trackedReaderContext.value = readerContext;
};

watch(
  () => [
    route.fullPath,
    currentChapterUuid.value,
    isLoadingContent.value,
    currentChapterContent.value,
    isMobileReader.value,
  ],
  setupNovelPosTracker,
  { immediate: true, flush: "post" },
);

onActivated(() => {
  setupNovelPosTracker();
  if (
    isMobileReader.value &&
    currentChapterUuid.value &&
    String(currentChapterUuid.value) === lastRenderedMobileChapterUuid &&
    !isLoadingContent.value &&
    !mobileChapterLoading.value
  ) {
    mobileHasRenderedChapter.value = true;
  }
});
onDeactivated(() => {
  disposeNovelPosTracker();
  mobileHasRenderedChapter.value = false;
});
let stopVolumeKeyListener;
onMounted(() => {
  window.addEventListener("keydown", handleVolumeKeydown);
  stopVolumeKeyListener = onMobileReaderVolumeKey(handleNativeVolumeKey);
});
onBeforeUnmount(() => {
  window.clearTimeout(mobileControlOpenTimer);
  disposeNovelPosTracker();
  window.removeEventListener("keydown", handleVolumeKeydown);
  stopVolumeKeyListener?.();
});

const chapterHeaderData = computed(() => ({
  title: currentChapter.value?.title || "",
  uuid: currentChapterUuid.value,
  page: 1,
  sourceType: "novel",
  commentScope: "chapter",
  commentTerm: getChapterContextTitle(currentChapter.value),
  meta: currentChapter.value?.volumeTitle,
}));

const chapterStats = computed(() => {
  const stats = [
    {
      icon: "ri-time-line",
      text: currentChapter.value?.uploadDate
        ? translate("blog.article.publishDate", {
            p0: formatLocalizedDate(currentChapter.value.uploadDate, {
              ...FULL_DATE_OPTIONS,
              hour: "2-digit",
              minute: "2-digit",
            }),
          })
        : "",
    },
  ];

  if (currentChapter.value?.modifiedDate) {
    stats.push({
      icon: "ri-file-edit-line",
      get text() {
        return translate("common.badges.revised");
      },
    });
  }

  stats.push({
    icon: "ri-file-text-line",
    get text() {
      return translate(
        "common.counts.aboutCharacters",
        { count: currentChapter.value?.length || 0 },
        currentChapter.value?.length || 0,
      );
    },
  });

  if (analyticsAvailable.value && Number.isFinite(chapterReads.value)) {
    stats.push({
      icon: "ri-eye-line",
      get text() {
        return translate(
          "common.counts.reads",
          { count: formatReadCount(chapterReads.value) },
          chapterReads.value,
        );
      },
    });
  }

  return stats;
});

const textShareMeta = computed(() => {
  const publicationInfo =
    chapterStats.value.find(({ icon }) => icon === "ri-time-line")?.text || "";
  const contentItems = chapterStats.value
    .filter(({ icon }) =>
      ["ri-file-edit-line", "ri-file-text-line"].includes(icon),
    )
    .map(({ text }) => text)
    .filter(Boolean);
  const contentInfo = contentItems.join(" · ");
  const sourceLabel = ["《向远方》", currentChapter.value?.volumeTitle]
    .filter(Boolean)
    .join(" · ");
  const meta = buildReaderShareMeta({
    sourceLabel,
    title: currentChapter.value?.title || "",
    publicationInfo,
    contentInfo,
    engagementItems: engagementItems.value,
    extraExcludes: [currentChapter.value?.volumeTitle, ...contentItems],
    path: route.path,
  });

  return {
    ...meta,
    excludeFromContent: [
      ...meta.excludeFromContent,
      meta.detailLines.join(" "),
    ].filter(Boolean),
  };
});
</script>
