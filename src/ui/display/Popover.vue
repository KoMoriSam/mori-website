<template>
  <button
    v-if="$slots.trigger"
    ref="trigger"
    type="button"
    :class="triggerClass"
    :disabled="disabled"
    :aria-label="label"
    :aria-controls="open ? id : undefined"
    :aria-expanded="open"
    :aria-haspopup="popup"
    @click="toggle"
    @pointerenter="openOnHover"
    @pointerleave="scheduleHoverClose"
    @focus="openOnKeyboardFocus"
    @blur="closeOnTriggerBlur"
  >
    <slot name="trigger" />
  </button>
  <Teleport v-if="mounted" :to="portal">
    <Transition
      appear
      enter-active-class="motion-safe:transition motion-safe:duration-150 motion-safe:ease-out"
      :enter-from-class="
        align === 'full'
          ? 'motion-safe:-translate-y-2 motion-safe:opacity-0'
          : 'motion-safe:scale-95 motion-safe:opacity-0'
      "
      leave-active-class="pointer-events-none motion-safe:transition motion-safe:duration-100 motion-safe:ease-in"
      :leave-to-class="
        align === 'full'
          ? 'motion-safe:-translate-y-2 motion-safe:opacity-0'
          : 'motion-safe:scale-95 motion-safe:opacity-0'
      "
    >
      <div
        v-if="open"
        :id="id"
        ref="panel"
        popover="manual"
        :data-theme="panelTheme"
        class="popover-panel fixed overscroll-contain"
        :class="panelClass"
        :role="popup || 'group'"
        :aria-label="label"
        :data-reader-interactive="preserveSelection || undefined"
        @pointerenter="cancelHoverClose"
        @pointerleave="scheduleHoverClose"
        @pointerdown="guardPointerDown"
        @contextmenu="guardContextMenu"
      >
        <slot />
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
import {
  nextTick, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef, useId, watch,
} from "vue";
import { getFloatingSize, observeFloatingPosition } from "@/core/utils/layout/observe-floating-position";
import {
  closeSiblingPopovers,
  containsOwnedPopoverTarget,
  registerOpenPopover,
} from "@/core/utils/layout/popover-registry";

const props = defineProps({
  label: { type: String, required: true },
  triggerClass: [String, Array, Object],
  panelClass: [String, Array, Object],
  disabled: Boolean,
  popup: String,
  hover: Boolean,
  preserveSelection: Boolean,
  gap: { type: Number, default: 4 },
  focusPreview: Boolean,
  placement: { type: String, default: "bottom" },
  align: {
    type: String,
    default: "end",
    validator: (value) => ["start", "center", "end", "full"].includes(value),
  },
});
const emit = defineEmits(["open", "close"]);
const id = `popover-${useId()}`;
const trigger = ref(null);
const panel = ref(null);
const open = ref(false);
const mounted = ref(false);
onMounted(() => {
  mounted.value = true;
});
watch(() => props.disabled, (disabled) => {
  if (disabled) close({ restoreFocus: false });
});
const portal = shallowRef("body");
const panelTheme = shallowRef(undefined);
let listeners;
let stopFloatingPosition;
let unregisterPopover;

let anchor;
let source;
let hoverTimer;
let restoringFocus = false;

const registryEntry = {
  source: () => source ?? trigger.value,
  panel: () => panel.value,
  close,
};

function toggle() {
  if (open.value) close();
  else void show();
}

function openOnKeyboardFocus(event) {
  if (!restoringFocus && (props.focusPreview || props.hover) && event.target.matches(":focus-visible"))
    void show();
}

function closeOnTriggerBlur(event) {
  if ((props.focusPreview || props.hover) && !panel.value?.contains(event.relatedTarget))
    close();
}

function openOnHover(event) {
  if (!props.hover || event.pointerType === "touch") return;
  cancelHoverClose();
  void show();
}

function cancelHoverClose() {
  clearTimeout(hoverTimer);
}

function scheduleHoverClose(event) {
  if (!props.hover || event.pointerType === "touch") return;
  cancelHoverClose();
  hoverTimer = setTimeout(() => {
    if (!panel.value?.contains(document.activeElement) &&
        !trigger.value?.matches(":focus-visible") &&
        !trigger.value?.querySelector(":focus-visible")) close();
  }, 100);
}

function guardPointerDown(event) {
  if (!props.preserveSelection) return;
  event.stopPropagation();
  if (event.pointerType === "mouse") event.preventDefault();
}

function guardContextMenu(event) {
  if (props.preserveSelection) event.preventDefault();
}

function captureScrollPositions(root) {
  const positions = [];
  if (root.scrollTop || root.scrollLeft) {
    positions.push([root, root.scrollTop, root.scrollLeft]);
  }
  for (const el of root.querySelectorAll("*")) {
    if (el.scrollTop || el.scrollLeft) {
      positions.push([el, el.scrollTop, el.scrollLeft]);
    }
  }
  return positions;
}

function restoreScrollPositions(positions) {
  for (const [el, scrollTop, scrollLeft] of positions) {
    el.scrollTop = scrollTop;
    el.scrollLeft = scrollLeft;
  }
}

function resolveHorizontalPosition(rect, width, left, right, rtl, full) {
  const alignLeft = (props.align === "start") !== rtl;
  let x = alignLeft ? rect.left : rect.right - width;
  if (props.align === "center") x = (rect.left + rect.right - width) / 2;
  if (full) x = left;
  const placedX = Math.max(left, Math.min(right - width, x));
  const originX = full
    ? (left + right) / 2
    : props.align === "center"
      ? (rect.left + rect.right) / 2
      : alignLeft
        ? rect.left
        : rect.right;
  return {
    x: placedX,
    originX: Math.max(0, Math.min(width, originX - placedX)),
  };
}

function positionPanel() {
  const target = anchor ?? trigger.value;
  const content = panel.value;
  if (!target || !content || !open.value || content.dataset.popoverLockPosition === "true") return;

  const viewport = window.visualViewport;
  const full = props.align === "full";
  const gutter = 8;
  const horizontalGutter = full ? 0 : gutter;
  const { gap } = props;
  const left = (viewport?.offsetLeft || 0) + horizontalGutter;
  const top = (viewport?.offsetTop || 0) + gutter;
  const right =
    left +
    (viewport?.width || document.documentElement.clientWidth) -
    horizontalGutter * 2;
  const bottom =
    (viewport?.offsetTop || 0) +
    (viewport?.height || document.documentElement.clientHeight) -
    gutter;
  const viewportWidth = Math.max(0, right - left);
  const viewportHeight = Math.max(0, bottom - top);
  const rect = target instanceof Element ? target.getBoundingClientRect() : target;
  const anchorWidth = rect.width ?? Math.max(0, rect.right - rect.left);
  content.style.setProperty("--popover-anchor-width", `${anchorWidth}px`);
  content.style.maxWidth = `${viewportWidth}px`;
  if (full) content.style.width = `${viewportWidth}px`;
  else content.style.removeProperty("width");
  const rtl = getComputedStyle(source ?? trigger.value ?? content).direction === "rtl";

  if (props.placement === "side") {
    const savedScrolls = captureScrollPositions(content);
    content.style.maxHeight = `${viewportHeight}px`;
    const { width, height } = getFloatingSize(content);
    const rightX = Math.max(left, rect.right + gap);
    const leftEdge = Math.min(right, rect.left - gap);
    const rightSpace = Math.max(0, right - rightX);
    const leftSpace = Math.max(0, leftEdge - left);

    if (rightSpace >= width || leftSpace >= width) {
      const placeRight = rtl ? leftSpace < width : rightSpace >= width;
      content.style.maxWidth = `${placeRight ? rightSpace : leftSpace}px`;
      const size = getFloatingSize(content);
      restoreScrollPositions(savedScrolls);
      const rawX = placeRight ? rightX : leftEdge - size.width;
      const x = Math.max(left, Math.min(right - size.width, rawX));
      const y = Math.max(top, Math.min(bottom - size.height, rect.top));
      placePanel(
        content,
        x,
        y,
        `${placeRight ? 0 : size.width}px ${Math.max(0, Math.min(size.height, rect.top - y))}px`,
      );
      return;
    }

    const below = Math.max(0, bottom - Math.max(top, rect.bottom + gap));
    const above = Math.max(0, Math.min(bottom, rect.top - gap) - top);
    if (below >= height || above >= height) {
      const placeAbove = below < height;
      content.style.maxHeight = `${placeAbove ? above : below}px`;
      const size = getFloatingSize(content);
      restoreScrollPositions(savedScrolls);
      const { x, originX } = resolveHorizontalPosition(
        rect,
        size.width,
        left,
        right,
        rtl,
        full,
      );
      const rawY = placeAbove ? rect.top - gap - size.height : rect.bottom + gap;
      const y = Math.max(top, Math.min(bottom - size.height, rawY));
      placePanel(
        content,
        x,
        y,
        `${originX}px ${placeAbove ? size.height : 0}px`,
      );
      return;
    }

    restoreScrollPositions(savedScrolls);
    const { x, originX } = resolveHorizontalPosition(
      rect,
      width,
      left,
      right,
      rtl,
      full,
    );
    const y = Math.max(top, Math.min(bottom - height, rect.top));
    placePanel(
      content,
      x,
      y,
      `${originX}px ${Math.max(0, Math.min(height, rect.top - y))}px`,
    );
    return;
  }

  const below = Math.max(0, bottom - Math.max(top, rect.bottom + gap));
  const above = Math.max(0, Math.min(bottom, rect.top - gap) - top);
  const preferAbove = props.placement === "top";
  const preferredSpace = preferAbove ? above : below;
  const oppositeSpace = preferAbove ? below : above;
  const maxVerticalSpace = Math.max(above, below);
  const minVerticalSpace = Math.min(120, viewportHeight / 3);
  let placeAbove = preferAbove;
  let maxHeight = preferredSpace;
  if (preferredSpace < oppositeSpace || maxVerticalSpace < minVerticalSpace) {
    const savedScrolls = captureScrollPositions(content);
    content.style.maxHeight = "none";
    const naturalHeight = getFloatingSize(content).height;
    placeAbove =
      preferredSpace < oppositeSpace && naturalHeight > preferredSpace
        ? !preferAbove
        : preferAbove;
    const chosenSpace = placeAbove ? above : below;
    maxHeight =
      chosenSpace < Math.min(naturalHeight, minVerticalSpace)
        ? viewportHeight
        : chosenSpace;
    content.style.maxHeight = `${maxHeight}px`;
    restoreScrollPositions(savedScrolls);
  } else {
    content.style.maxHeight = `${maxHeight}px`;
  }

  const { width, height } = getFloatingSize(content);
  const { x: placedX, originX } = resolveHorizontalPosition(
    rect,
    width,
    left,
    right,
    rtl,
    full,
  );
  const y = placeAbove ? rect.top - gap - height : rect.bottom + gap;
  const placedY = Math.max(top, Math.min(bottom - height, y));
  placePanel(content, placedX, placedY, `${originX}px ${placeAbove ? height : 0}px`);
}

function placePanel(content, x, y, origin) {
  content.style.left = `${x}px`;
  content.style.top = `${y}px`;
  content.style.visibility = "visible";
  content.style.transformOrigin = origin;
}

function stopPositioning() {
  unregisterPopover?.();
  unregisterPopover = undefined;
  listeners?.abort();
  listeners = undefined;
  stopFloatingPosition?.();
  stopFloatingPosition = undefined;
}

function observePosition() {
  positionPanel();
  unregisterPopover?.();
  unregisterPopover = registerOpenPopover(registryEntry);
  listeners = new AbortController();
  stopFloatingPosition = observeFloatingPosition({
    anchor: () => anchor ?? trigger.value,
    reference: () => source ?? trigger.value,
    floating: () => panel.value,
    update: positionPanel,
    unavailable: () => close({ restoreFocus: false }),
  });
  document.addEventListener("keydown", handleEscape, { signal: listeners.signal });
  document.addEventListener("pointerdown", handleOutsidePointerDown, {
    capture: true,
    signal: listeners.signal,
  });
  emit("open");
  positionPanel();
  void nextTick(positionPanel);
}

function handleOutsidePointerDown(event) {
  if (
    import.meta.env.DEV &&
    event.target instanceof Element &&
    event.target.closest("[data-dev-keep-popover]")
  ) return;
  const path = event.composedPath();
  const triggerEl = source ?? trigger.value;
  if (
    path.includes(panel.value) ||
    path.includes(triggerEl) ||
    (triggerEl?.labels && Array.from(triggerEl.labels).some((label) => path.includes(label))) ||
    containsOwnedPopoverTarget(panel.value, event.target)
  ) return;
  const selection = props.preserveSelection && window.getSelection?.();
  if (selection && !selection.isCollapsed) return;
  close({ restoreFocus: false });
}

function handleEscape(event) {
  if (
    event.key === "Escape" &&
    !event.defaultPrevented &&
    !event.isComposing &&
    event.keyCode !== 229 &&
    isOpen()
  ) {
    event.preventDefault();
    event.stopPropagation();
    close();
  }
}

function isOpen() {
  return open.value;
}

async function show(target, invoker) {
  if (props.disabled) return;
  anchor = target;
  source = invoker ?? (target instanceof Element ? target : trigger.value);
  closeSiblingPopovers(registryEntry, source);
  const dialog = (source ?? document.activeElement)?.closest("dialog[open]");
  portal.value =
    dialog?.querySelector(".modal-box") ?? dialog ?? document.fullscreenElement ?? "body";
  const scopedTheme = source?.closest?.("[data-theme]")?.getAttribute("data-theme") || undefined;
  panelTheme.value =
    scopedTheme && scopedTheme !== document.documentElement.dataset.theme
      ? scopedTheme
      : undefined;
  if (open.value && panel.value && listeners) {
    await nextTick();
    if (!open.value || !panel.value) return;
    if (!panel.value.matches(":popover-open")) panel.value.showPopover();
    positionPanel();
    return;
  }
  if (!mounted.value) mounted.value = true;
  open.value = true;
  await nextTick();
  if (open.value && !panel.value) await nextTick();
  if (open.value && panel.value && !listeners) {
    if (!panel.value.matches(":popover-open")) panel.value.showPopover();
    observePosition();
  }
}

function close({ restoreFocus = true } = {}) {
  cancelHoverClose();
  if (!open.value) return;
  const focusWasInside = panel.value?.contains(document.activeElement);
  open.value = false;
  stopPositioning();
  if (restoreFocus && focusWasInside && source) {
    restoringFocus = true;
    source.focus({ preventScroll: true });
    restoringFocus = false;
  }
  emit("close");
}

onDeactivated(() => {
  if (panel.value?.matches(":popover-open")) panel.value.hidePopover();
  close({ restoreFocus: false });
});
onBeforeUnmount(() => {
  cancelHoverClose();
  stopPositioning();
});
watch(() => [props.placement, props.align, props.gap], positionPanel, { flush: "post" });
defineExpose({ id, show, close, isOpen, panel });
</script>

<style scoped>
@layer components {
  .popover-panel {
    width: max-content;
    overflow: auto;
    padding: calc(var(--spacing) * 2);
    background-color: var(--color-base-100);
    border: var(--border) solid var(--color-base-300);
    border-radius: var(--radius-box);
    box-shadow: var(--shadow-lg, 0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1));
    --surface-radius: var(--radius-box);
    --surface-inset: calc(var(--spacing) * 2 + var(--border));
    --surface-min-radius: initial;
  }
}

.popover-panel {
  inset: auto;
  margin: 0;
  visibility: hidden;
}
</style>
