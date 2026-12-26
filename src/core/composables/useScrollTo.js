import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useEventListener, useResizeObserver } from "@vueuse/core";
import { layoutMotionActive } from "./layout/useLayoutMotion";
import { createScrollIntent } from "../utils/scroll-intent";

export const PAGE_SCROLL_TARGET = Symbol("page-scroll-target");

const SCROLL_IDLE_DELAY_MS = 300;
const EDGE_TOLERANCE = 2;
const LONG_PAGE_SCREENS = 6;
const MINIMUM_SCREENS = 2;
const SHOW_AFTER_PX = 300;
const SCROLL_KEYS = new Set([
  "ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " ",
]);

function scrollTo(top) {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top, behavior: reduced ? "instant" : "smooth" });
}

export function scrollToTop() {
  scrollTo(0);
}

function isPageInput(event) {
  if (event.defaultPrevented || event.target.closest("dialog, [contenteditable]")) {
    return false;
  }
  if (event.type === "keydown") {
    if (!SCROLL_KEYS.has(event.key) || event.altKey || event.metaKey || event.ctrlKey) {
      return false;
    }
    if (event.target.closest("input, textarea, select, button, [role=button]")) {
      return false;
    }
  }
  // 侧栏和弹窗里的输入不能给随后发生的页面定位赋予滚动意图。
  for (let node = event.target; node && node !== document.body; node = node.parentElement) {
    if (node.scrollHeight <= node.clientHeight) continue;
    const overflow = getComputedStyle(node).overflowY;
    if (overflow === "auto" || overflow === "scroll") return false;
  }
  return true;
}

export function useScrollTo({ pageKey, onScrollDelta, onFastScrollEnd }) {
  const target = inject(PAGE_SCROLL_TARGET);
  // 没有自定义目标时使用整页。目标尚未就绪或由独立滚动区管理时隐藏按钮。
  const endMarker = computed(() => target.value?.());
  const viewport = ref(0);
  const contentHeight = ref(0);
  const position = ref(0);
  const endPosition = ref(0);
  const isScrolling = ref(false);
  const intent = createScrollIntent();
  const direction = ref(null);
  const jumpingTo = ref(null);
  let frame = 0;
  let idleTimer;
  let userInput = false;

  const longPage = computed(() => contentHeight.value >= LONG_PAGE_SCREENS * viewport.value);
  const showButton = computed(() =>
    endMarker.value !== null &&
    contentHeight.value > MINIMUM_SCREENS * viewport.value &&
    (longPage.value || position.value > SHOW_AFTER_PX),
  );
  const atEnd = computed(() => position.value >= endPosition.value - EDGE_TOLERANCE);
  const destination = computed(() => {
    if (jumpingTo.value) return jumpingTo.value;
    if (atEnd.value || !longPage.value || direction.value === "up") return "top";
    if (direction.value === "down" || position.value < viewport.value) {
      return endMarker.value ? "end" : "bottom";
    }
    return "top";
  });
  const scrollProgress = computed(() =>
    endPosition.value > 0
      ? Math.min(100, (position.value / endPosition.value) * 100)
      : 0,
  );

  function resetIntent() {
    userInput = false;
    intent.reset();
    direction.value = null;
  }

  function measurePage() {
    const height = window.innerHeight;
    const top = Math.max(0, window.scrollY);
    const pageHeight = document.scrollingElement.scrollHeight;
    const marker = endMarker.value;
    const boundary = marker ?? document.querySelector("[data-site-footer]");
    const rect = boundary?.getClientRects()[0];
    const length = rect ? rect.top + top : pageHeight;
    viewport.value = height;
    contentHeight.value = Math.min(pageHeight, length);
    endPosition.value = Math.max(0, (marker ? contentHeight.value : pageHeight) - height);
  }

  function updateScrollState() {
    frame = 0;
    const previous = position.value;
    const top = Math.max(0, window.scrollY);
    position.value = top;
    if (top === previous) return;
    if (jumpingTo.value || layoutMotionActive.value) return;
    if (userInput) onScrollDelta(top - previous);
    if (top <= EDGE_TOLERANCE || atEnd.value || !longPage.value) {
      resetIntent();
    } else if (userInput) {
      direction.value = intent.sample(previous, top, performance.now(), viewport.value);
    } else {
      resetIntent();
    }
  }

  function scheduleScrollState() {
    if (!frame) frame = window.requestAnimationFrame(updateScrollState);
  }

  function settle() {
    window.clearTimeout(idleTimer);
    if (frame) {
      window.cancelAnimationFrame(frame);
      updateScrollState();
    }
    isScrolling.value = false;
    jumpingTo.value = null;
    userInput = false;
    if (intent.settle() && showButton.value && !atEnd.value) onFastScrollEnd();
  }

  function scheduleSettle() {
    window.clearTimeout(idleTimer);
    idleTimer = window.setTimeout(settle, SCROLL_IDLE_DELAY_MS);
  }

  function handleScroll() {
    isScrolling.value = true;
    scheduleScrollState();
    scheduleSettle();
  }

  function stopSampling() {
    // 按下按钮或拉手时保留已展示的方向，直到点击真正执行跳转。
    userInput = false;
    intent.settle();
  }

  function handleInput(event) {
    if (!isPageInput(event) || layoutMotionActive.value) {
      stopSampling();
      return;
    }
    if (jumpingTo.value) {
      window.scrollTo({ top: window.scrollY, behavior: "instant" });
      jumpingTo.value = null;
    }
    userInput = true;
    scheduleSettle();
  }

  function jump() {
    if (jumpingTo.value) return;
    const goal = destination.value;
    resetIntent();
    measurePage();
    position.value = Math.max(0, window.scrollY);
    jumpingTo.value = goal;
    scrollTo(goal === "top" ? 0 : endPosition.value);
    scheduleSettle();
  }

  function resetPage() {
    resetIntent();
    jumpingTo.value = null;
    isScrolling.value = false;
    window.clearTimeout(idleTimer);
    refreshGeometry();
  }

  function refreshGeometry() {
    measurePage();
    if (!longPage.value || atEnd.value) resetIntent();
    scheduleScrollState();
  }

  onMounted(() => {
    watch([pageKey, endMarker], resetPage, { flush: "post" });
    watch(layoutMotionActive, (active) => {
      if (active) resetIntent();
    });
    const content = computed(() => endMarker.value?.parentElement);
    useResizeObserver([document.body, content], refreshGeometry);
    useEventListener(window, "resize", refreshGeometry, { passive: true });
    useEventListener(window, "scroll", handleScroll, { passive: true });
    useEventListener(document, ["wheel", "touchmove", "keydown"], handleInput, { passive: true });
    useEventListener(document, "pointerdown", stopSampling, { passive: true });
    measurePage();
    updateScrollState();
  });

  onBeforeUnmount(() => {
    window.clearTimeout(idleTimer);
    window.cancelAnimationFrame(frame);
  });

  return { showButton, scrollProgress, isScrolling, destination, jump };
}
