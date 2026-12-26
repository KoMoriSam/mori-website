import {
  computed,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  reactive,
  ref,
  toValue,
  watch,
} from "vue";

import { layoutMotionActive } from "./useLayoutMotion";
import { useFabGroup } from "./useFabGroup";

const OPEN_SCROLL_CLOSE_THRESHOLD = 48;
const SWIPE_LOCK_DISTANCE = 6;
const SWIPE_TRIGGER_DISTANCE = 20;
const SWIPE_MAX_DRAG = 16;
const SWIPE_DRAG_DAMPING = 0.65;
const SWIPE_AXIS_RATIO = 1.2;
const SWIPE_CLICK_SUPPRESS_MS = 400;

let nextEntryId = 1;
let activeDragOwnerId = null;

export function useAutoTuckFab({
  enabled,
  hasActions,
  visible,
  fabRef,
  onRequestOpen,
}) {
  const entry = reactive({
    id: nextEntryId++,
    hasActions: Boolean(toValue(hasActions)),
    visible: Boolean(toValue(visible)),
    autoTuck: toValue(enabled),
    menuOpen: false,
    hovering: false,
    pressed: false,
    onRequestOpen,
    closeLocalMenu: () => {
      blurInsideFab();
      entry.menuOpen = false;
    },
  });

  const menuOpen = computed(() => entry.menuOpen);
  const {
    groupTucked,
    groupDragging,
    groupDragX,
    visibleAutoTuckCount,
    isTucked,
    isTuckedAnchor,
    isCollapsedIntoAnchor,
    isDragging,
    dragX,
    stackIndex,
    registerEntry,
    unregisterEntry,
    showEntry,
    hideEntry,
    clearGroupIdleTimer,
    clearGroupHandoffTimer,
    clearGroupHideResetTimer,
    closeAllEntryMenus,
    resetWakeScrollTracking,
    scheduleGroupIdleTuck,
    tuckGroup,
    wakeGroup,
    handleScrollDelta,
    wakeAfterScroll,
  } = useFabGroup(entry);

  let mounted = false;
  let clickSuppressTimer;
  let scrollFrame = 0;
  let lastScrollY = 0;
  let accumulatedScroll = 0;
  let suppressNextClick = false;
  let openListeners;

  const pointer = {
    id: null,
    startX: 0,
    startY: 0,
    mode: null,
    locked: false,
    target: null,
  };

  function syncScrollAnchor() {
    lastScrollY = Math.max(0, window.scrollY);
    accumulatedScroll = 0;
  }

  function blurInsideFab() {
    const active = document.activeElement;
    if (active instanceof HTMLElement && fabRef.value?.contains(active)) {
      active.blur();
    }
  }

  function stopOpenListeners() {
    openListeners?.abort();
    openListeners = undefined;
  }

  function resetDrag() {
    if (pointer.id !== null && pointer.target?.hasPointerCapture?.(pointer.id)) {
      pointer.target.releasePointerCapture(pointer.id);
    }
    pointer.id = null;
    entry.pressed = false;
    pointer.mode = null;
    pointer.locked = false;
    pointer.target = null;
    if (activeDragOwnerId === entry.id) {
      activeDragOwnerId = null;
      groupDragging.value = false;
      groupDragX.value = 0;
    }
  }

  function suppressSyntheticClick() {
    window.clearTimeout(clickSuppressTimer);
    suppressNextClick = true;
    clickSuppressTimer = window.setTimeout(() => {
      suppressNextClick = false;
    }, SWIPE_CLICK_SUPPRESS_MS);
  }

  function consumeSuppressedClick() {
    if (!suppressNextClick) return false;
    window.clearTimeout(clickSuppressTimer);
    suppressNextClick = false;
    return true;
  }

  function setMenuOpen(open, { scheduleTuck = true } = {}) {
    if (open) {
      clearGroupIdleTimer();
      clearGroupHandoffTimer();
      clearGroupHideResetTimer();
      closeAllEntryMenus(entry.id);
      groupTucked.value = false;
      entry.menuOpen = true;
      resetWakeScrollTracking({ rearm: true });
      syncScrollAnchor();
      return;
    }

    const wasOpen = entry.menuOpen;
    entry.menuOpen = false;
    if (wasOpen && scheduleTuck) {
      syncScrollAnchor();
      scheduleGroupIdleTuck();
    }
  }

  function closeMenu({ scheduleTuck = true } = {}) {
    clearGroupHandoffTimer();
    blurInsideFab();
    setMenuOpen(false, { scheduleTuck });
  }

  function wake({ open = false } = {}) {
    if (!entry.visible) return;
    syncScrollAnchor();
    // 多个 FAB 折叠在同一个拉手里时，点拉手先统一扇出所有 FAB，避免直接弹开单个菜单造成歧义。
    const openDirectly =
      open && entry.hasActions && visibleAutoTuckCount.value <= 1;
    wakeGroup({ openEntry: openDirectly ? entry : null });
  }

  function handlePointerEnter(event) {
    if (event.pointerType === "touch") return;
    entry.hovering = true;
    clearGroupIdleTimer();
  }

  function handlePointerLeave(event) {
    if (event.pointerType === "touch") return;
    entry.hovering = false;
    scheduleGroupIdleTuck();
  }

  function handleTriggerPointerDown(event) {
    if (
      !entry.autoTuck ||
      entry.menuOpen ||
      !entry.visible ||
      isCollapsedIntoAnchor.value ||
      !event.isPrimary
    ) {
      return;
    }
    if (!groupTucked.value) clearGroupIdleTimer();
    pointer.id = event.pointerId;
    entry.pressed = true;
    pointer.startX = event.clientX;
    pointer.startY = event.clientY;
    pointer.mode = groupTucked.value ? "wake" : "tuck";
    pointer.locked = false;
    pointer.target = event.currentTarget;
  }

  function handlePointerMove(event) {
    if (pointer.id !== event.pointerId) return;
    const dx = event.clientX - pointer.startX;
    const dy = event.clientY - pointer.startY;

    if (!pointer.locked) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > SWIPE_LOCK_DISTANCE) {
        const mode = pointer.mode;
        resetDrag();
        if (mode === "tuck" && !groupTucked.value) {
          scheduleGroupIdleTuck();
        }
        return;
      }

      const isHorizontal = Math.abs(dx) > Math.abs(dy) * SWIPE_AXIS_RATIO;
      const shouldLock =
        isHorizontal &&
        ((pointer.mode === "wake" && dx <= -SWIPE_LOCK_DISTANCE) ||
          (pointer.mode === "tuck" && dx >= SWIPE_LOCK_DISTANCE));

      if (!shouldLock) return;
      pointer.locked = true;
      activeDragOwnerId = entry.id;
      groupDragging.value = true;
      clearGroupHandoffTimer();
      closeAllEntryMenus();
      pointer.target?.setPointerCapture?.(event.pointerId);
    }

    if (event.cancelable) event.preventDefault();
    if (pointer.mode === "wake") {
      groupDragX.value = Math.max(
        -SWIPE_MAX_DRAG,
        Math.min(0, dx * SWIPE_DRAG_DAMPING),
      );
    } else if (pointer.mode === "tuck") {
      groupDragX.value = Math.min(
        SWIPE_MAX_DRAG,
        Math.max(0, dx * SWIPE_DRAG_DAMPING),
      );
    }
  }

  function handlePointerUp(event) {
    if (pointer.id !== event.pointerId) return;
    const dx = event.clientX - pointer.startX;
    const mode = pointer.mode;
    const wasLocked = pointer.locked;
    resetDrag();

    if (wasLocked) {
      suppressSyntheticClick();
      if (mode === "wake" && dx <= -SWIPE_TRIGGER_DISTANCE) {
        wake({ open: entry.hasActions });
      } else if (mode === "tuck" && dx >= SWIPE_TRIGGER_DISTANCE) {
        tuckGroup({ rearmScrollUp: true });
      } else if (mode === "tuck" && !groupTucked.value) {
        scheduleGroupIdleTuck();
      }
      return;
    }

    if (mode === "tuck" && !groupTucked.value) {
      scheduleGroupIdleTuck();
    }
  }

  function handlePointerCancel() {
    const mode = pointer.mode;
    resetDrag();
    if (mode === "tuck" && !groupTucked.value) {
      scheduleGroupIdleTuck();
    }
  }

  function evaluateScroll() {
    scrollFrame = 0;
    if (
      !entry.autoTuck ||
      !entry.visible ||
      !entry.menuOpen ||
      layoutMotionActive.value ||
      groupDragging.value
    ) {
      syncScrollAnchor();
      return;
    }

    const currentY = Math.max(0, window.scrollY);
    const delta = currentY - lastScrollY;
    lastScrollY = currentY;
    if (delta === 0) return;

    accumulatedScroll += Math.abs(delta);
    if (accumulatedScroll >= OPEN_SCROLL_CLOSE_THRESHOLD) {
      tuckGroup({ waitForClose: true });
    }
  }

  function handleScroll() {
    if (!entry.autoTuck || !entry.menuOpen || scrollFrame) return;
    scrollFrame = window.requestAnimationFrame(evaluateScroll);
  }

  watch(menuOpen, (open) => {
    stopOpenListeners();
    if (!open) return;

    openListeners = new AbortController();
    const { signal } = openListeners;

    document.addEventListener(
      "pointerdown",
      (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (fabRef.value?.contains(target)) return;
        // 移动端由轻遮罩的 click 统一收合，避免提前撤掉遮罩导致点击穿透正文。
        if (target.closest("[data-fab-scrim]")) return;
        closeMenu();
      },
      { capture: true, passive: true, signal },
    );

    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape") closeMenu();
      },
      { signal },
    );

    window.addEventListener(
      "blur",
      () => closeMenu({ scheduleTuck: false }),
      { signal },
    );
  });

  watch(
    () => Boolean(toValue(visible)),
    (nextVisible) => {
      entry.visible = nextVisible;
      if (!mounted) return;

      resetDrag();
      entry.hovering = false;

      if (!nextVisible) {
        closeMenu({ scheduleTuck: false });
        hideEntry();
        return;
      }

      syncScrollAnchor();
      if (entry.autoTuck) showEntry();
    },
  );

  watch(
    () => toValue(enabled),
    (nextEnabled) => {
      entry.autoTuck = nextEnabled;
      if (!mounted) return;
      resetDrag();
      if (!visibleAutoTuckCount.value) {
        clearGroupIdleTimer();
        clearGroupHandoffTimer();
        groupTucked.value = false;
      } else if (nextEnabled && entry.visible) {
        syncScrollAnchor();
        scheduleGroupIdleTuck();
      }
    },
  );

  watch(
    () => Boolean(toValue(hasActions)),
    (nextHasActions) => {
      entry.hasActions = nextHasActions;
      if (!nextHasActions && entry.menuOpen) {
        closeMenu({ scheduleTuck: false });
      }
    },
  );

  function activateLifecycle() {
    if (mounted) return;
    mounted = true;
    entry.visible = Boolean(toValue(visible));
    entry.autoTuck = toValue(enabled);
    entry.hasActions = Boolean(toValue(hasActions));
    registerEntry();
    syncScrollAnchor();

    if (entry.autoTuck && entry.visible) showEntry();

    window.addEventListener("scroll", handleScroll, { passive: true });
  }

  function cleanupLifecycle() {
    if (!mounted) return;
    mounted = false;
    window.clearTimeout(clickSuppressTimer);
    window.cancelAnimationFrame(scrollFrame);
    scrollFrame = 0;
    stopOpenListeners();
    resetDrag();
    entry.hovering = false;
    entry.closeLocalMenu();
    unregisterEntry();
    window.removeEventListener("scroll", handleScroll);
    if (!visibleAutoTuckCount.value) {
      clearGroupIdleTimer();
      clearGroupHandoffTimer();
      clearGroupHideResetTimer();
      groupTucked.value = false;
    } else {
      scheduleGroupIdleTuck();
    }
  }

  onMounted(activateLifecycle);
  onActivated(activateLifecycle);
  onDeactivated(cleanupLifecycle);
  onBeforeUnmount(cleanupLifecycle);

  return {
    isTucked,
    isTuckedAnchor,
    isCollapsedIntoAnchor,
    menuOpen,
    isDragging,
    dragX,
    stackIndex,
    setMenuOpen,
    closeMenu,
    wake,
    handleScrollDelta,
    wakeAfterScroll,
    consumeSuppressedClick,
    handlePointerEnter,
    handlePointerLeave,
    handleTriggerPointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
  };
}
