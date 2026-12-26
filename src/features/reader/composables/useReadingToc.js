import { useEventListener, useResizeObserver } from "@vueuse/core";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";

import { layoutMotionActive } from "@/core/composables/layout/useLayoutMotion";
import { getNavbarScrollOffset } from "@/core/utils/layout/navbar";

const HEADING_MUTATION_DEBOUNCE_MS = 60;
const PENDING_HEADING_START_TIMEOUT_MS = 150;
const PENDING_HEADING_MAX_LOCK_MS = 2000;

function getHeadingId(element) {
  return element.dataset.readerHeadingId || element.id;
}

function createHeadingId(element, index, text) {
  const existingId = getHeadingId(element);
  if (existingId) return existingId;

  const base =
    text
      .toLowerCase()
      .replace(/\s+/g, "-")
      .replace(/[^\p{L}\p{N}\-_]/gu, "") || `heading-${index + 1}`;

  let id = base;
  let suffix = 2;
  while (document.getElementById(id)) {
    id = `${base}-${suffix}`;
    suffix += 1;
  }

  element.id = id;
  return id;
}

function nodeHasMatchingHeading(node, selector) {
  return (
    node instanceof Element &&
    (node.matches(selector) || Boolean(node.querySelector(selector)))
  );
}

function mutationAffectsHeadings(records, selector) {
  return records.some((record) => {
    if (record.type === "attributes") {
      return record.target instanceof Element && record.target.matches(selector);
    }
    if (record.type === "characterData") {
      return Boolean(record.target.parentElement?.closest(selector));
    }
    if (record.type === "childList") {
      if (record.target instanceof Element && record.target.closest(selector)) {
        return true;
      }
      for (const node of record.addedNodes) {
        if (nodeHasMatchingHeading(node, selector)) return true;
      }
      for (const node of record.removedNodes) {
        if (nodeHasMatchingHeading(node, selector)) return true;
      }
    }
    return false;
  });
}

export function useReadingToc({
  scrollContainer,
  showToc,
  tocSelector,
  tocMinLevel,
  tocMaxLevel,
  translate,
}) {
  const contentElement = ref(null);
  const headings = ref([]);
  const activeHeadingId = ref("");
  const readingProgressValue = ref(0);
  const readingProgress = computed(() => readingProgressValue.value);

  let headingElements = [];
  let mutationObserver;
  let updateTimer;
  let pendingHeadingId = "";
  let pendingHeadingScrolled = false;
  let pendingHeadingStartTimer;
  let pendingHeadingTimer;
  let viewportSyncFrame = 0;

  const tocScrollOffset = () =>
    scrollContainer.value?.getBoundingClientRect().top ??
    getNavbarScrollOffset();

  const getHeadingText = (element, index) => {
    const heading = element.cloneNode(true);
    heading
      .querySelectorAll(".comment-trigger, .header-anchor")
      .forEach((trigger) => trigger.remove());

    return (
      heading.textContent?.trim() ||
      translate("reader.settings.heading", { p0: index + 1 })
    );
  };

  const isSameHeadingElements = (nextElements) =>
    nextElements.length === headingElements.length &&
    nextElements.every((element, index) => element === headingElements[index]);

  const isSameHeadings = (nextHeadings) =>
    nextHeadings.length === headings.value.length &&
    nextHeadings.every((heading, index) => {
      const current = headings.value[index];
      return (
        current.id === heading.id &&
        current.text === heading.text &&
        current.level === heading.level
      );
    });

  const resolveActiveHeadingId = (elements) => {
    if (!elements.length) return "";
    if (pendingHeadingId) return pendingHeadingId;

    const container = scrollContainer.value;
    const containerRect = container?.getBoundingClientRect();
    const bandTop = containerRect ? containerRect.top : getNavbarScrollOffset();
    const viewportHeight = containerRect
      ? containerRect.height
      : window.innerHeight;
    const bandBottom = Math.max(
      bandTop + 24,
      (containerRect ? containerRect.top : 0) + viewportHeight * 0.3,
    );

    let firstInBand = null;
    let lastPassed = null;
    let firstVisible = null;

    for (const element of elements) {
      if (!element.getClientRects().length) continue;
      if (!firstVisible) firstVisible = element;

      const rect = element.getBoundingClientRect();
      if (rect.bottom > bandTop && rect.top < bandBottom) {
        firstInBand = element;
        break;
      }
      if (rect.top <= bandTop + 24) {
        lastPassed = element;
      }
    }

    return getHeadingId(
      firstInBand || lastPassed || firstVisible || elements[0],
    );
  };

  const updateActiveHeading = () => {
    if (!showToc.value || layoutMotionActive.value) return;

    const nextId = resolveActiveHeadingId(headingElements);
    if (nextId !== activeHeadingId.value) {
      activeHeadingId.value = nextId;
    }
  };

  const updateReadingProgress = () => {
    const element = contentElement.value;
    if (!element) {
      readingProgressValue.value = 0;
      return;
    }

    const container = scrollContainer.value;
    const rect = element.getBoundingClientRect();
    const viewportHeight = container?.clientHeight ?? window.innerHeight;
    const contentHeight = container?.scrollHeight ?? element.scrollHeight;
    const maxScrollable = Math.max(contentHeight - viewportHeight, 0);

    if (maxScrollable === 0) {
      const isVisible = container
        ? viewportHeight > 0
        : rect.bottom > 0 && rect.top < viewportHeight;
      readingProgressValue.value = isVisible ? 100 : 0;
      return;
    }

    const scrolled = container?.scrollTop ?? -rect.top;
    const progress = Math.round((Math.max(0, scrolled) / maxScrollable) * 100);
    readingProgressValue.value = Math.min(100, Math.max(0, progress));
  };

  const scheduleViewportSync = () => {
    if (viewportSyncFrame) return;

    viewportSyncFrame = window.requestAnimationFrame(() => {
      viewportSyncFrame = 0;
      updateReadingProgress();
      updateActiveHeading();
    });
  };

  const collectHeadings = ({ forceSync = false } = {}) => {
    if (!showToc.value || !contentElement.value) {
      headingElements = [];
      if (headings.value.length) headings.value = [];
      if (activeHeadingId.value) activeHeadingId.value = "";
      scheduleViewportSync();
      return;
    }

    const elements = Array.from(
      contentElement.value.querySelectorAll(tocSelector.value),
    ).filter((element) => {
      if (element.closest("[data-toc-ignore]")) return false;
      const level = Number(element.tagName.slice(1));
      return level >= tocMinLevel.value && level <= tocMaxLevel.value;
    });

    const nextHeadings = elements.map((element, index) => {
      const text = getHeadingText(element, index);

      return {
        id: createHeadingId(element, index, text),
        text,
        level: Number(element.tagName.slice(1)),
      };
    });

    const elementsUnchanged = isSameHeadingElements(elements);
    const headingsUnchanged = isSameHeadings(nextHeadings);
    if (elementsUnchanged && headingsUnchanged) {
      if (forceSync) {
        updateActiveHeading();
        scheduleViewportSync();
      }
      return;
    }

    headingElements = elements;
    if (!headingsUnchanged) {
      headings.value = nextHeadings;
    }
    updateActiveHeading();
    scheduleViewportSync();
  };

  const scheduleCollectHeadings = () => {
    window.clearTimeout(updateTimer);
    updateTimer = window.setTimeout(
      collectHeadings,
      HEADING_MUTATION_DEBOUNCE_MS,
    );
  };

  const clearPendingHeading = () => {
    pendingHeadingId = "";
    pendingHeadingScrolled = false;
    window.clearTimeout(pendingHeadingStartTimer);
    window.clearTimeout(pendingHeadingTimer);
  };

  const scrollToHeading = (id) => {
    const element = contentElement.value?.querySelector(`#${CSS.escape(id)}`);
    if (!element) return;

    clearPendingHeading();
    pendingHeadingId = id;
    activeHeadingId.value = id;
    pendingHeadingStartTimer = window.setTimeout(() => {
      if (!pendingHeadingScrolled) clearPendingHeading();
    }, PENDING_HEADING_START_TIMEOUT_MS);
    pendingHeadingTimer = window.setTimeout(
      clearPendingHeading,
      PENDING_HEADING_MAX_LOCK_MS,
    );

    const container = scrollContainer.value;
    if (container) {
      const mobileTocHeight =
        container.querySelector("[data-reader-mobile-toc]")?.offsetHeight ?? 0;
      container.scrollBy({
        top:
          element.getBoundingClientRect().top -
          tocScrollOffset() -
          (mobileTocHeight ? mobileTocHeight + 8 : 0),
        behavior: "smooth",
      });
    } else {
      element.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    window.history.replaceState(window.history.state, "", `#${id}`);
  };

  const handleScroll = () => {
    if (pendingHeadingId) pendingHeadingScrolled = true;
    scheduleViewportSync();
  };

  const handleScrollEnd = () => {
    if (!pendingHeadingId) return;
    clearPendingHeading();
  };

  const handleContentReady = async (element) => {
    mutationObserver?.disconnect();
    contentElement.value = element || null;

    await nextTick();
    collectHeadings({ forceSync: true });
    scheduleViewportSync();

    if (contentElement.value) {
      mutationObserver = new MutationObserver((records) => {
        if (
          showToc.value &&
          mutationAffectsHeadings(records, tocSelector.value)
        ) {
          scheduleCollectHeadings();
        }
      });
      mutationObserver.observe(contentElement.value, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["id", "data-reader-heading-id"],
      });
    }
  };

  const scrollTarget = computed(
    () => scrollContainer.value || (import.meta.env.SSR ? null : window),
  );
  useEventListener(scrollTarget, "scroll", handleScroll, {
    passive: true,
  });
  useEventListener(scrollTarget, "scrollend", handleScrollEnd);
  useResizeObserver(contentElement, scheduleViewportSync);

  watch(layoutMotionActive, (active) => {
    if (!active) scheduleViewportSync();
  });

  watch(
    () => [
      showToc.value,
      tocSelector.value,
      tocMinLevel.value,
      tocMaxLevel.value,
      scrollContainer.value,
    ],
    () => nextTick(() => collectHeadings({ forceSync: true })),
  );

  onMounted(() => {
    scheduleViewportSync();
    window.addEventListener("resize", scheduleViewportSync);
  });

  onBeforeUnmount(() => {
    mutationObserver?.disconnect();
    window.clearTimeout(updateTimer);
    clearPendingHeading();
    window.removeEventListener("resize", scheduleViewportSync);
    if (viewportSyncFrame) {
      window.cancelAnimationFrame(viewportSyncFrame);
    }
  });

  return {
    headings,
    activeHeadingId,
    readingProgress,
    scrollToHeading,
    handleContentReady,
  };
}
