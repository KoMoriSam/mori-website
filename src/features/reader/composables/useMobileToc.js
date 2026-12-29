import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useEventListener, useResizeObserver } from "@vueuse/core";

import { layoutMotionActive } from "@/core/composables/layout/useLayoutMotion";
import { stickyNavbarVisible } from "@/core/composables/layout/useScrollHideNavbar";
import { useMobileTocTransition } from "@/features/reader/composables/useMobileTocTransition";

const COLLAPSE_SCROLL_THRESHOLD = 24;
const EXPAND_SCROLL_THRESHOLD = 36;
const BOUNDARY_HYSTERESIS = 16;
const AUTO_TRANSITION_LOCK_MS = 500;
const POST_MOTION_LOCK_MS = 150;
const SWIPE_DISTANCE_THRESHOLD = 36;
const SWIPE_CLICK_SUPPRESS_MS = 500;

export function useMobileToc({
  boundaryElement,
  tocElement,
  bodyElement,
  scrollContainer,
}) {
  const compact = ref(false);
  const menuOpen = ref(false);
  const reservedHeight = ref(0);

  const visibilityClass = computed(() =>
    scrollContainer.value ? "@min-[48rem]/reader:hidden" : "xl:hidden",
  );
  const navbarOffset = computed(
    () => !scrollContainer.value && stickyNavbarVisible.value,
  );
  const topClass = computed(() => {
    if (navbarOffset.value) {
      return compact.value
        ? "top-(--navbar-height)"
        : "top-[calc(var(--navbar-height)+0.5rem)]";
    }
    if (scrollContainer.value) {
      return compact.value ? "top-0" : "top-2";
    }
    return compact.value
      ? "top-0 lg:top-(--navbar-height)"
      : "top-2 lg:top-[calc(var(--navbar-height)+0.5rem)]";
  });
  const style = computed(() =>
    compact.value && reservedHeight.value > 0
      ? { minHeight: `${reservedHeight.value}px` }
      : undefined,
  );

  useMobileTocTransition(tocElement, bodyElement, compact, navbarOffset);

  let boundaryFrame = 0;
  let clickSuppressionTimer;
  let lastScrollY = 0;
  let scrollDirection = 0;
  let scrollDistance = 0;
  let scrollPending = false;
  let boundaryReached = false;
  let transitionPending = false;
  let autoTransitionLockedUntil = 0;
  let suppressNextClick = false;

  const pointerStart = {
    id: null,
    x: 0,
    y: 0,
    active: false,
  };

  const getScrollMetrics = () => {
    const container = scrollContainer.value;
    if (container) {
      const maxScroll = Math.max(
        0,
        container.scrollHeight - container.clientHeight,
      );
      return {
        scrollY: Math.min(maxScroll, Math.max(0, container.scrollTop)),
        maxScroll,
      };
    }
    const maxScroll = Math.max(
      0,
      document.documentElement.scrollHeight - window.innerHeight,
    );
    return {
      scrollY: Math.min(maxScroll, Math.max(0, window.scrollY)),
      maxScroll,
    };
  };

  const getExpandedHeight = () => {
    if (!compact.value) {
      const measured = tocElement.value?.offsetHeight || 0;
      if (measured > 0) reservedHeight.value = measured;
    }
    return reservedHeight.value;
  };

  const getPastBoundary = () => {
    const boundary = boundaryElement.value;
    if (!boundary?.getClientRects().length) return null;
    const top =
      scrollContainer.value?.getBoundingClientRect().top ??
      (window.innerWidth >= 1024
        ? document.querySelector("header.navbar")?.getBoundingClientRect()
            .height || 0
        : 0);
    return top - boundary.getBoundingClientRect().top;
  };

  const resetPointer = () => {
    pointerStart.id = null;
    pointerStart.active = false;
  };

  const resetScrollDirection = () => {
    scrollDirection = 0;
    scrollDistance = 0;
  };

  const suppressSyntheticClick = () => {
    window.clearTimeout(clickSuppressionTimer);
    suppressNextClick = true;
    clickSuppressionTimer = window.setTimeout(() => {
      suppressNextClick = false;
    }, SWIPE_CLICK_SUPPRESS_MS);
  };

  const handleClickCapture = (event) => {
    if (!suppressNextClick) return;

    window.clearTimeout(clickSuppressionTimer);
    suppressNextClick = false;
    event.preventDefault();
    event.stopPropagation();
  };

  const setCompact = (value) => {
    const past = getPastBoundary();
    const expandedHeight = getExpandedHeight();
    const threshold = compact.value
      ? Math.max(0, expandedHeight - BOUNDARY_HYSTERESIS)
      : expandedHeight;
    const nextCompact = Boolean(value) && past !== null && past >= threshold;
    if (nextCompact === compact.value) return;

    if (nextCompact && expandedHeight > 0) {
      reservedHeight.value = expandedHeight;
    }

    compact.value = nextCompact;
    if (nextCompact) menuOpen.value = false;

    if (!import.meta.env.SSR) {
      transitionPending = true;
      autoTransitionLockedUntil =
        window.performance.now() + AUTO_TRANSITION_LOCK_MS;
      lastScrollY = getScrollMetrics().scrollY;
      scrollPending = false;
      resetScrollDirection();
    }
  };

  const expand = () => setCompact(false);
  const toggle = () => setCompact(!compact.value);
  const setMenuOpen = (open) => {
    menuOpen.value = Boolean(open);
  };

  const handlePointerDown = (event) => {
    const target = event.target;
    const handle =
      target instanceof Element
        ? target.closest("[data-mobile-toc-handle]")
        : null;

    if (!handle || !event.isPrimary) {
      resetPointer();
      return;
    }

    pointerStart.id = event.pointerId;
    pointerStart.x = event.clientX;
    pointerStart.y = event.clientY;
    pointerStart.active = true;
  };

  const handlePointerMove = (event) => {
    if (!pointerStart.active || event.pointerId !== pointerStart.id) return;

    const deltaX = event.clientX - pointerStart.x;
    const deltaY = event.clientY - pointerStart.y;
    const isVerticalSwipe = Math.abs(deltaY) > Math.abs(deltaX) * 1.2;

    if (isVerticalSwipe && Math.abs(deltaY) >= SWIPE_DISTANCE_THRESHOLD) {
      event.currentTarget?.setPointerCapture?.(event.pointerId);
      if (event.cancelable) event.preventDefault();
    }
  };

  const handlePointerEnd = (event) => {
    if (!pointerStart.active || event.pointerId !== pointerStart.id) return;

    const deltaX = event.clientX - pointerStart.x;
    const deltaY = event.clientY - pointerStart.y;

    if (event.currentTarget?.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    resetPointer();

    const isVerticalSwipe = Math.abs(deltaY) > Math.abs(deltaX) * 1.2;
    if (!isVerticalSwipe || Math.abs(deltaY) < SWIPE_DISTANCE_THRESHOLD) return;

    suppressSyntheticClick();
    setCompact(deltaY < 0);
  };

  const updateAtBoundary = (trackScrollDirection = false) => {
    const past = getPastBoundary();
    if (past === null) {
      boundaryReached = false;
      resetScrollDirection();
      if (compact.value) {
        compact.value = false;
        reservedHeight.value = 0;
      }
      return;
    }

    const { scrollY: currentScrollY, maxScroll } = getScrollMetrics();
    const scrollDelta = currentScrollY - lastScrollY;
    lastScrollY = currentScrollY;

    const expandedHeight = getExpandedHeight();
    const enterOffset = expandedHeight;
    const exitOffset = Math.max(0, expandedHeight - BOUNDARY_HYSTERESIS);
    const inCompactZone = compact.value
      ? past >= exitOffset
      : past >= enterOffset;

    const enteredZone = inCompactZone && !boundaryReached;
    boundaryReached = inCompactZone;

    if (!inCompactZone) {
      resetScrollDirection();
      if (compact.value) setCompact(false);
      return;
    }

    const locked = window.performance.now() < autoTransitionLockedUntil;
    if (!locked) transitionPending = false;

    if (maxScroll <= 0 || currentScrollY >= maxScroll - 4) {
      resetScrollDirection();
      return;
    }

    if (enteredZone && trackScrollDirection && scrollDelta > 0 && !locked) {
      resetScrollDirection();
      if (!menuOpen.value && !compact.value) setCompact(true);
      return;
    }

    if (!trackScrollDirection || scrollDelta === 0 || locked) {
      if (locked) resetScrollDirection();
      return;
    }

    const direction = Math.sign(scrollDelta);
    if (direction !== scrollDirection) {
      scrollDirection = direction;
      scrollDistance = 0;
    }

    scrollDistance += Math.abs(scrollDelta);
    const threshold =
      direction > 0 ? COLLAPSE_SCROLL_THRESHOLD : EXPAND_SCROLL_THRESHOLD;
    if (scrollDistance < threshold) return;

    scrollDistance = 0;

    if (direction > 0) {
      if (!menuOpen.value && !compact.value) setCompact(true);
    } else if (compact.value) {
      setCompact(false);
    }
  };

  const scheduleUpdate = (event) => {
    if (layoutMotionActive.value) return;

    if (event?.type === "scroll") {
      scrollPending = true;
    }

    if (boundaryFrame) return;

    boundaryFrame = window.requestAnimationFrame(() => {
      boundaryFrame = 0;
      if (layoutMotionActive.value) return;

      const trackScrollDirection = scrollPending;
      scrollPending = false;

      updateAtBoundary(trackScrollDirection);
    });
  };

  watch(layoutMotionActive, (active) => {
    if (active) {
      scrollPending = false;
      resetScrollDirection();
      if (boundaryFrame) {
        window.cancelAnimationFrame(boundaryFrame);
        boundaryFrame = 0;
      }
      return;
    }
    if (transitionPending) {
      transitionPending = false;
      autoTransitionLockedUntil = Math.max(
        autoTransitionLockedUntil,
        window.performance.now() + POST_MOTION_LOCK_MS,
      );
    }
    lastScrollY = getScrollMetrics().scrollY;
    scrollPending = false;
    resetScrollDirection();
    scheduleUpdate();
  });

  const scrollTarget = computed(
    () => scrollContainer.value || (import.meta.env.SSR ? null : window),
  );
  useEventListener(scrollTarget, "scroll", scheduleUpdate, { passive: true });
  useResizeObserver(
    () => scrollContainer.value,
    () => {
      if (getPastBoundary() === null) {
        compact.value = false;
        reservedHeight.value = 0;
      }
      scheduleUpdate();
    },
  );

  onMounted(() => {
    lastScrollY = getScrollMetrics().scrollY;
    window.addEventListener("resize", scheduleUpdate);
    scheduleUpdate();
  });

  onBeforeUnmount(() => {
    window.clearTimeout(clickSuppressionTimer);
    window.removeEventListener("resize", scheduleUpdate);
    if (boundaryFrame) {
      window.cancelAnimationFrame(boundaryFrame);
    }
  });

  return {
    compact,
    visibilityClass,
    topClass,
    style,
    expand,
    toggle,
    setMenuOpen,
    handlePointerDown,
    handlePointerMove,
    handlePointerEnd,
    resetPointer,
    handleClickCapture,
  };
}
