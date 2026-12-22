import { onBeforeUnmount, onMounted, ref, watch } from "vue";

const VIEWPORT_EDGE_MARGIN = 64;
const MIN_VISIBLE_HEIGHT = 140;

function hasDraggedFiles(dataTransfer) {
  if (!dataTransfer) return false;
  return Array.from(dataTransfer.types).includes("Files");
}

function hasOpenModal() {
  return Boolean(
    document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]'),
  );
}

function isOutsideViewport(event) {
  return (
    event.clientX <= 0 ||
    event.clientY <= 0 ||
    event.clientX >= window.innerWidth ||
    event.clientY >= window.innerHeight
  );
}

function isElementVisibleInViewport(element) {
  if (!element) return false;
  const rect = element.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  const centerY = rect.top + rect.height / 2;
  const visibleTop = Math.max(rect.top, 0);
  const visibleBottom = Math.min(rect.bottom, window.innerHeight);
  const visibleHeight = visibleBottom - visibleTop;
  return (
    centerY >= VIEWPORT_EDGE_MARGIN &&
    centerY <= window.innerHeight - VIEWPORT_EDGE_MARGIN &&
    visibleHeight >= Math.min(rect.height, MIN_VISIBLE_HEIGHT)
  );
}

export function useFileDrop({ disabled, getTargetElement, onDropFile }) {
  const isDragging = ref(false);
  const isTargetVisible = ref(true);

  let dragDepth = 0;

  function resetDrag() {
    dragDepth = 0;
    isDragging.value = false;
  }

  function activateDrag() {
    if (disabled.value) return;
    if (!isDragging.value) {
      isTargetVisible.value = isElementVisibleInViewport(getTargetElement?.());
    }
    isDragging.value = true;
  }

  function handleDragEnter(event) {
    if (!hasDraggedFiles(event.dataTransfer) || hasOpenModal()) return;
    dragDepth += 1;
    activateDrag();
  }

  function handleDragOver(event) {
    if (!hasDraggedFiles(event.dataTransfer) || hasOpenModal()) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = disabled.value ? "none" : "copy";
    if (!disabled.value && !isDragging.value) {
      dragDepth = Math.max(dragDepth, 1);
      activateDrag();
    }
  }

  function handleDragLeave(event) {
    if (!isDragging.value && dragDepth === 0) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (
      dragDepth === 0 ||
      (event.relatedTarget === null && isOutsideViewport(event))
    ) {
      resetDrag();
    }
  }

  function handleDrop(event) {
    if (!hasDraggedFiles(event.dataTransfer) || hasOpenModal()) {
      resetDrag();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const targetVisible = isTargetVisible.value;
    const file = event.dataTransfer.files?.[0];
    resetDrag();
    if (!disabled.value && file) {
      onDropFile(file, { targetVisible });
    }
  }

  function handleKeydown(event) {
    if (event.key === "Escape" && isDragging.value) {
      resetDrag();
    }
  }

  function handleVisibilityChange() {
    if (document.hidden) resetDrag();
  }

  watch(disabled, (isDisabled) => {
    if (isDisabled) resetDrag();
  });

  onMounted(() => {
    window.addEventListener("dragenter", handleDragEnter, true);
    window.addEventListener("dragover", handleDragOver, true);
    window.addEventListener("dragleave", handleDragLeave, true);
    window.addEventListener("drop", handleDrop, true);
    window.addEventListener("dragend", resetDrag);
    window.addEventListener("blur", resetDrag);
    window.addEventListener("keydown", handleKeydown);
    document.addEventListener("visibilitychange", handleVisibilityChange);
  });

  onBeforeUnmount(() => {
    window.removeEventListener("dragenter", handleDragEnter, true);
    window.removeEventListener("dragover", handleDragOver, true);
    window.removeEventListener("dragleave", handleDragLeave, true);
    window.removeEventListener("drop", handleDrop, true);
    window.removeEventListener("dragend", resetDrag);
    window.removeEventListener("blur", resetDrag);
    window.removeEventListener("keydown", handleKeydown);
    document.removeEventListener("visibilitychange", handleVisibilityChange);
  });

  return {
    isDragging,
    isTargetVisible,
  };
}
