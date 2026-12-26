import { computed, reactive, ref, watch } from "vue";
import { UPWARD_SCROLL_THRESHOLD } from "../../utils/scroll-intent";
import { layoutMotionActive } from "./useLayoutMotion";

const IDLE_TUCK_DELAY_MS = 2500;
const OPEN_HANDOFF_DELAY_MS = 180;
const CLOSE_TUCK_DELAY_MS = 180;
const HIDE_RESET_DELAY_MS = 260;
const DOWNWARD_REARM_THRESHOLD = 48;

// 全站通用 FAB 协调状态：所有挂载实例共享垂直避让排序、单一贴边拉手归并与统一收起/展开节奏。
const fabEntries = reactive([]);
const groupTucked = ref(false);
const groupDragging = ref(false);
const groupDragX = ref(0);

let groupIdleTimer;
let groupHandoffTimer;
let groupHideResetTimer;

// 只累计调用方识别出的用户滚动，跳转动画和位置恢复不会触发唤出。
let upwardScrollAccum = 0;
let downwardScrollAccum = 0;
let upwardWakeArmed = true;

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function sortEntries(list) {
  return [...list].sort(
    (a, b) => Number(a.hasActions) - Number(b.hasActions) || a.id - b.id,
  );
}

function clearGroupIdleTimer() {
  window.clearTimeout(groupIdleTimer);
  groupIdleTimer = undefined;
}

function clearGroupHandoffTimer() {
  window.clearTimeout(groupHandoffTimer);
  groupHandoffTimer = undefined;
}

function clearGroupHideResetTimer() {
  window.clearTimeout(groupHideResetTimer);
  groupHideResetTimer = undefined;
}

const visibleList = computed(() => sortEntries(fabEntries.filter((entry) => entry.visible)));
const visibleAutoTuckList = computed(() => visibleList.value.filter((entry) => entry.autoTuck));
const visibleAutoTuckCount = computed(() => visibleAutoTuckList.value.length);

function hasAnyOpenMenu() {
  return fabEntries.some((entry) => entry.menuOpen);
}

function hasAnyHovering() {
  return fabEntries.some((entry) => entry.hovering);
}

function closeAllEntryMenus(exceptId = null) {
  for (const entry of fabEntries) {
    if (entry.id !== exceptId) {
      entry.closeLocalMenu();
    }
  }
}

function resetWakeScrollTracking({ rearm = false } = {}) {
  upwardScrollAccum = 0;
  downwardScrollAccum = 0;
  if (rearm) upwardWakeArmed = true;
}

function trackScrollWake(delta) {
  if (delta > 0) {
    upwardScrollAccum = 0;
    if (!upwardWakeArmed) {
      downwardScrollAccum += delta;
      if (downwardScrollAccum >= DOWNWARD_REARM_THRESHOLD) {
        upwardWakeArmed = true;
        downwardScrollAccum = 0;
      }
    }
    return;
  }

  downwardScrollAccum = 0;
  if (!groupTucked.value || !upwardWakeArmed) return;

  upwardScrollAccum += -delta;
  if (upwardScrollAccum >= UPWARD_SCROLL_THRESHOLD) {
    upwardScrollAccum = 0;
    upwardWakeArmed = false;
    wakeGroup({ rearmScrollUp: false });
  }
}

function scheduleGroupIdleTuck() {
  clearGroupIdleTimer();
  if (
    !visibleAutoTuckCount.value ||
    groupTucked.value ||
    hasAnyOpenMenu() ||
    hasAnyHovering() ||
    groupDragging.value
  ) {
    return;
  }

  groupIdleTimer = window.setTimeout(() => {
    groupIdleTimer = undefined;
    if (
      visibleAutoTuckCount.value &&
      !hasAnyOpenMenu() &&
      !hasAnyHovering() &&
      !groupDragging.value
    ) {
      tuckGroup();
    }
  }, IDLE_TUCK_DELAY_MS);
}

function tuckGroup({ waitForClose = false, rearmScrollUp = false } = {}) {
  clearGroupIdleTimer();
  clearGroupHandoffTimer();
  clearGroupHideResetTimer();

  if (!visibleAutoTuckCount.value) return;
  resetWakeScrollTracking({ rearm: rearmScrollUp });

  if (waitForClose && hasAnyOpenMenu()) {
    closeAllEntryMenus();
    const delay = prefersReducedMotion() ? 0 : CLOSE_TUCK_DELAY_MS;
    if (delay === 0) {
      groupTucked.value = true;
      return;
    }
    groupHandoffTimer = window.setTimeout(() => {
      groupHandoffTimer = undefined;
      if (
        visibleAutoTuckCount.value &&
        !hasAnyOpenMenu() &&
        !groupDragging.value
      ) {
        groupTucked.value = true;
      }
    }, delay);
    return;
  }

  closeAllEntryMenus();
  groupTucked.value = true;
}

function wakeGroup({ openEntry = null, rearmScrollUp = true } = {}) {
  clearGroupIdleTimer();
  clearGroupHandoffTimer();
  clearGroupHideResetTimer();
  closeAllEntryMenus();
  groupTucked.value = false;
  resetWakeScrollTracking({ rearm: rearmScrollUp });

  if (openEntry && openEntry.hasActions && openEntry.visible) {
    const delay = prefersReducedMotion() ? 0 : OPEN_HANDOFF_DELAY_MS;
    groupHandoffTimer = window.setTimeout(() => {
      groupHandoffTimer = undefined;
      if (!groupTucked.value && openEntry.visible && openEntry.hasActions) {
        openEntry.onRequestOpen?.();
      }
    }, delay);
    return;
  }

  scheduleGroupIdleTuck();
}

function showEntry() {
  clearGroupHideResetTimer();
  clearGroupHandoffTimer();
  resetWakeScrollTracking({ rearm: true });
  groupTucked.value = false;
  scheduleGroupIdleTuck();
}

function hideEntry() {
  if (!visibleAutoTuckCount.value) {
    clearGroupIdleTimer();
    clearGroupHandoffTimer();
    clearGroupHideResetTimer();
    resetWakeScrollTracking({ rearm: true });
    if (groupTucked.value) {
      const delay = prefersReducedMotion() ? 0 : HIDE_RESET_DELAY_MS;
      groupHideResetTimer = window.setTimeout(() => {
        groupHideResetTimer = undefined;
        if (!visibleAutoTuckCount.value) {
          groupTucked.value = false;
        }
      }, delay);
    }
  } else {
    scheduleGroupIdleTuck();
  }
}

function registerEntry(entry) {
  fabEntries.push(entry);
}

function unregisterEntry(entry) {
  const index = fabEntries.findIndex((item) => item.id === entry.id);
  if (index >= 0) fabEntries.splice(index, 1);
}

function canWakeFromScroll(entry) {
  return (
    entry.autoTuck &&
    entry.visible &&
    !layoutMotionActive.value &&
    !groupDragging.value &&
    !groupHandoffTimer &&
    !hasAnyOpenMenu() &&
    !hasAnyHovering() &&
    !fabEntries.some((item) => item.pressed)
  );
}

function handleScrollDelta(entry, delta) {
  if (canWakeFromScroll(entry)) trackScrollWake(delta);
  else resetWakeScrollTracking();
}

function wakeAfterScroll(entry) {
  if (!canWakeFromScroll(entry)) return;
  if (groupTucked.value) wakeGroup();
  else scheduleGroupIdleTuck();
}

export function useFabGroup(entry) {
  const lastStackIndex = ref(0);
  const isTuckAnchor = computed(
    () =>
      entry.autoTuck &&
      entry.visible &&
      visibleAutoTuckList.value[0]?.id === entry.id,
  );
  const isTucked = computed(() => entry.autoTuck && groupTucked.value);
  const isTuckedAnchor = computed(() => isTucked.value && isTuckAnchor.value);
  const isCollapsedIntoAnchor = computed(
    () => isTucked.value && !isTuckAnchor.value,
  );
  const isDragging = computed(() => entry.autoTuck && groupDragging.value);
  const dragX = computed(() => (entry.autoTuck ? groupDragX.value : 0));

  const activeStackIndex = computed(() =>
    visibleList.value.findIndex((item) => item.id === entry.id),
  );

  watch(
    activeStackIndex,
    (index) => {
      if (index >= 0) lastStackIndex.value = index;
    },
    { immediate: true },
  );

  return {
    groupTucked,
    groupDragging,
    groupDragX,
    visibleAutoTuckCount,
    isTucked,
    isTuckedAnchor,
    isCollapsedIntoAnchor,
    isDragging,
    dragX,
    stackIndex: lastStackIndex,
    registerEntry: () => registerEntry(entry),
    unregisterEntry: () => unregisterEntry(entry),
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
    handleScrollDelta: (delta) => handleScrollDelta(entry, delta),
    wakeAfterScroll: () => wakeAfterScroll(entry),
  };
}
