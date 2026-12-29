import {
  computed,
  inject,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  ref,
  toValue,
  watch,
} from "vue";
import { storeToRefs } from "pinia";
import { useRoute, useRouter } from "vue-router";

import ContextMenu from "@/features/reader/components/ContextMenu.vue";
import { useContentReadTracking } from "@/features/reader/composables/useContentReadTracking";
import { prefetchParagraphCommentModal } from "@/features/reader/composables/useParagraphCommentModal";
import { useReaderTextContext } from "@/features/reader/composables/useReaderTextContext";
import { PAGE_SCROLL_TARGET } from "@/core/composables/useScrollTo";
import { useLocale } from "@/i18n";
import { useCommentCountsStore } from "@/features/comments/counts-store";

export const ReaderContextMenu = ContextMenu;

export function buildReaderShareMeta({
  sourceLabel = "",
  title = "",
  publicationInfo = "",
  contentInfo = "",
  engagementItems = [],
  extraExcludes = [],
  path = "",
  detailLineLimit = 3,
} = {}) {
  const filteredEngagement = engagementItems.filter(Boolean);
  const engagementInfo = filteredEngagement.join(" · ");
  const detailLines = [publicationInfo, contentInfo, engagementInfo].filter(
    Boolean,
  );

  return {
    sourceLabel,
    title,
    detail: detailLines.join(" · "),
    detailLines,
    detailLineLimit,
    excludeFromContent: [
      ...extraExcludes,
      publicationInfo,
      contentInfo,
      ...filteredEngagement,
      engagementInfo,
    ].filter(Boolean),
    path,
  };
}

export function useReaderContextMenu({ getRoot, enabled, onSearch } = {}) {
  const route = useRoute();
  const router = useRouter();

  const contextMenuMounted = ref(false);
  const contextMenuOpen = ref(false);
  const textContext = ref({});
  const isEnabled = () => (enabled === undefined ? true : Boolean(toValue(enabled)));

  const openContextMenu = (context) => {
    if (!context) {
      contextMenuOpen.value = false;
      textContext.value = {};
      return;
    }

    contextMenuMounted.value = true;
    textContext.value = context;
    contextMenuOpen.value = true;
  };

  const rawHandlers = useReaderTextContext({
    getRoot: () => (isEnabled() ? getRoot() : null),
    emit: (_eventName, context) =>
      openContextMenu(isEnabled() ? context : null),
  });

  const handleContextMenu = (event) => {
    if (isEnabled()) rawHandlers.handleContextMenu(event);
  };
  const handlePointerDown = (event) => {
    if (isEnabled()) rawHandlers.handlePointerDown(event);
  };
  const handlePointerMove = (event) => {
    if (isEnabled()) rawHandlers.handlePointerMove(event);
  };
  const handlePointerUp = (event) => {
    if (isEnabled()) rawHandlers.handlePointerUp(event);
  };
  const handlePointerCancel = () => {
    rawHandlers.handlePointerCancel();
  };

  onDeactivated(() => {
    handlePointerCancel();
    openContextMenu(null);
  });

  const openContextSearch = (keyword) => {
    if (onSearch?.(keyword) === true) return;

    void router.replace({
      query: {
        ...route.query,
        search: "1",
        q: String(keyword || "").trim() || undefined,
      },
    });
  };

  return {
    contextMenuMounted,
    contextMenuOpen,
    textContext,
    openContextMenu,
    openContextSearch,
    handleContextMenu,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
  };
}

export function useReaderShell({
  readerRef,
  contentType,
  contentId,
  discussionTerm,
  ready,
  loading,
  contextEnabled,
  onContextSearch,
  refreshLabelKey,
  onRefresh,
  backKey = "back",
  backLabelKey,
  onBack,
  showCommentsAction = false,
  commentsDisabled = false,
  onOpenComments,
}) {
  const { t: translate, number: formatNumber } = useLocale();
  const scrollRef = ref(null);
  const endMarker = ref(null);
  const scrollTarget = inject(PAGE_SCROLL_TARGET);
  const getEndMarker = () => (toValue(ready) ? endMarker.value : null);

  function activateScrollTarget() {
    scrollTarget.value = getEndMarker;
  }

  function deactivateScrollTarget() {
    if (scrollTarget.value === getEndMarker) scrollTarget.value = null;
  }

  onActivated(activateScrollTarget);
  onDeactivated(deactivateScrollTarget);
  let cancelParagraphPrefetch = null;

  onMounted(() => {
    activateScrollTarget();
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(
        () => prefetchParagraphCommentModal(),
        { timeout: 2000 },
      );
      cancelParagraphPrefetch = () => window.cancelIdleCallback(id);
    } else {
      const id = window.setTimeout(() => prefetchParagraphCommentModal(), 250);
      cancelParagraphPrefetch = () => window.clearTimeout(id);
    }
  });

  onBeforeUnmount(() => {
    deactivateScrollTarget();
    cancelParagraphPrefetch?.();
    cancelParagraphPrefetch = null;
  });

  const contextMenu = useReaderContextMenu({
    getRoot: () => scrollRef.value,
    enabled: contextEnabled,
    onSearch: onContextSearch,
  });

  const commentCountsStore = useCommentCountsStore();
  const { commentCountsAvailable } = storeToRefs(commentCountsStore);
  const contentComments = computed(() =>
    commentCountsStore.getContentCommentTotal(contentType, toValue(contentId)),
  );
  const contentCommentStatus = computed(() =>
    commentCountsStore.getContentCommentStatus(contentType, toValue(contentId)),
  );

  const {
    analyticsAvailable,
    contentReads,
    contentReadStatus,
  } = useContentReadTracking({
    contentType,
    contentId,
    ready,
  });

  watch(
    () => [toValue(contentId), toValue(discussionTerm ?? contentId)],
    ([id, term]) => {
      if (!id || !term) return;
      void commentCountsStore.loadContentCommentTotals(contentType, [
        { contentId: id, discussionTerm: term },
      ]);
    },
    { immediate: true },
  );

  const formatCount = (value) => formatNumber(Number(value));

  const engagementItems = computed(() =>
    [
      analyticsAvailable.value && Number.isFinite(contentReads.value)
        ? translate(
            "common.counts.reads",
            { count: formatCount(contentReads.value) },
            contentReads.value,
          )
        : "",
      commentCountsAvailable.value && Number.isFinite(contentComments.value)
        ? translate(
            "common.counts.comments",
            { count: formatCount(contentComments.value) },
            contentComments.value,
          )
        : "",
    ].filter(Boolean),
  );

  const fabActions = computed(() => [
    ...(toValue(showCommentsAction) && onOpenComments
      ? [
          {
            key: "comments",
            get label() {
              return translate("comments.title");
            },
            icon: "ri-chat-3-line",
            buttonClass: "btn-accent btn-dash text-accent bg-base-100",
            disabled: Boolean(toValue(commentsDisabled)),
            onClick: onOpenComments,
          },
        ]
      : []),
    {
      key: "settings",
      get label() {
        return translate("reader.format.title");
      },
      icon: "ri-settings-3-line",
      buttonClass: "btn-primary btn-dash text-primary bg-base-100",
      onClick: () => readerRef.value?.openFormatSetting(),
    },
    {
      key: "refresh",
      get label() {
        return translate(refreshLabelKey);
      },
      icon: toValue(loading)
        ? "ri-loader-4-line animate-spin"
        : "ri-refresh-line",
      buttonClass: "btn-success btn-dash text-success bg-base-100",
      onClick: onRefresh,
    },
    {
      key: backKey,
      get label() {
        return translate(backLabelKey);
      },
      icon: "ri-arrow-go-back-line",
      buttonClass: "btn-secondary btn-dash text-secondary bg-base-100",
      onClick: onBack,
    },
  ]);

  return {
    scrollRef,
    endMarker,
    ...contextMenu,
    analyticsAvailable,
    contentReads,
    contentReadStatus,
    commentCountsAvailable,
    contentComments,
    contentCommentStatus,
    formatCount,
    engagementItems,
    fabActions,
  };
}
