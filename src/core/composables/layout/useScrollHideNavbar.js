import {
  computed,
  onBeforeUnmount,
  onMounted,
  readonly,
  ref,
  toValue,
  watch,
} from "vue";
import { hasOpenPopoverOwnedBy } from "@/core/utils/layout/popover-registry";
import { layoutMotionActive } from "./useLayoutMotion";

const HIDE_DELTA = 18;
const SHOW_DELTA = 24;
const TOP_SNAP_EXTRA = 16;

const stickyNavbarVisibleState = ref(false);
export const stickyNavbarVisible = readonly(stickyNavbarVisibleState);

export function useScrollHideNavbar(
  navbar,
  {
    enabled = true,
    locked = false,
    mediaQuery = "(max-width: 1023px)",
    syncGlobal = false,
  } = {},
) {
  const mobile = ref(false);
  const hidden = ref(false);
  const active = computed(() => mobile.value && Boolean(toValue(enabled)));

  let media;
  let lastY = 0;
  let lastDirection = 0;
  let accumulatedDelta = 0;
  let frame = 0;

  function syncScrollPosition() {
    lastY = Math.max(0, window.scrollY);
    lastDirection = 0;
    accumulatedDelta = 0;
  }

  function show() {
    hidden.value = false;
    if (media) syncScrollPosition();
  }

  function evaluateScroll() {
    frame = 0;
    if (!active.value) return;
    if (layoutMotionActive.value) {
      syncScrollPosition();
      return;
    }

    const currentY = Math.max(0, window.scrollY);
    const navbarEl = navbar.value;
    const navbarHeight = navbarEl?.offsetHeight || 56;

    if (
      toValue(locked) ||
      hasOpenPopoverOwnedBy(navbarEl) ||
      navbarEl?.contains(document.activeElement)
    ) {
      hidden.value = false;
      lastY = currentY;
      lastDirection = 0;
      accumulatedDelta = 0;
      return;
    }

    if (currentY <= navbarHeight + TOP_SNAP_EXTRA) {
      hidden.value = false;
      lastY = currentY;
      lastDirection = 0;
      accumulatedDelta = 0;
      return;
    }

    const maxScroll =
      document.documentElement.scrollHeight - window.innerHeight;
    if (maxScroll <= 0 || currentY >= maxScroll - 4) {
      lastY = currentY;
      return;
    }

    const delta = currentY - lastY;
    lastY = currentY;
    if (delta === 0) return;

    const direction = delta > 0 ? 1 : -1;
    if (direction !== lastDirection) {
      lastDirection = direction;
      accumulatedDelta = 0;
    }
    accumulatedDelta += Math.abs(delta);

    if (direction === 1 && !hidden.value && accumulatedDelta >= HIDE_DELTA) {
      hidden.value = true;
      accumulatedDelta = 0;
    } else if (
      direction === -1 &&
      hidden.value &&
      accumulatedDelta >= SHOW_DELTA
    ) {
      hidden.value = false;
      accumulatedDelta = 0;
    }
  }

  function handleScroll() {
    if (!active.value || frame) return;
    frame = requestAnimationFrame(evaluateScroll);
  }

  function handleViewportChange() {
    mobile.value = media.matches;
    show();
  }

  watch(active, (isActive) => {
    if (!isActive) show();
    else if (media) syncScrollPosition();
  });

  watch(
    () => Boolean(toValue(locked)),
    (isLocked) => {
      if (isLocked) show();
    },
  );

  if (syncGlobal) {
    watch(
      () => active.value && !hidden.value,
      (visible) => {
        stickyNavbarVisibleState.value = visible;
      },
      { immediate: true },
    );
  }

  onMounted(() => {
    media = window.matchMedia(mediaQuery);
    handleViewportChange();
    media.addEventListener("change", handleViewportChange);
    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("resize", handleScroll, { passive: true });
  });

  onBeforeUnmount(() => {
    cancelAnimationFrame(frame);
    if (syncGlobal) stickyNavbarVisibleState.value = false;
    media?.removeEventListener("change", handleViewportChange);
    window.removeEventListener("scroll", handleScroll);
    window.removeEventListener("resize", handleScroll);
  });

  return { active, hidden, show };
}
