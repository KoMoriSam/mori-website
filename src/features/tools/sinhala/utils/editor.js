export function escapePreviewHtml(text) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function editablePlainText(element) {
  return element.innerText.replace(/\r\n?/gu, "\n");
}

export function editableRange(element) {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (
    !element.contains(range.startContainer) ||
    !element.contains(range.endContainer)
  ) {
    return null;
  }

  return range;
}

export function editableSelection(element) {
  const range = editableRange(element);
  if (!range) return null;

  const beforeStart = range.cloneRange();
  beforeStart.selectNodeContents(element);
  beforeStart.setEnd(range.startContainer, range.startOffset);
  const beforeEnd = range.cloneRange();
  beforeEnd.selectNodeContents(element);
  beforeEnd.setEnd(range.endContainer, range.endOffset);
  return {
    start: beforeStart.toString().length,
    end: beforeEnd.toString().length,
  };
}

function editablePosition(element, offset) {
  const walker = document.createTreeWalker(
    element,
    window.NodeFilter.SHOW_TEXT,
  );
  let remaining = Math.max(0, offset);
  let node = walker.nextNode();

  while (node) {
    if (remaining <= node.data.length) {
      return { node, offset: remaining };
    }
    remaining -= node.data.length;
    node = walker.nextNode();
  }

  return { node: element, offset: element.childNodes.length };
}

export function restoreEditableSelection(element, selection) {
  if (!element || !selection || document.activeElement !== element) return;
  const start = editablePosition(element, selection.start);
  const end = editablePosition(element, selection.end);
  const range = document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  const currentSelection = window.getSelection();
  currentSelection?.removeAllRanges();
  currentSelection?.addRange(range);
}

function clampRectToViewport(rect, viewportEl) {
  if (!viewportEl) return rect;
  const bounds = viewportEl.getBoundingClientRect();
  const top = Math.max(bounds.top, Math.min(bounds.bottom, rect.top));
  const bottom = Math.max(bounds.top, Math.min(bounds.bottom, rect.bottom));
  const left = Math.max(bounds.left, Math.min(bounds.right, rect.left));
  const right = Math.max(bounds.left, Math.min(bounds.right, rect.right));
  return {
    left,
    right: Math.max(left, right),
    top,
    bottom: Math.max(top, bottom),
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

// Compute a stable viewport DOMRect for the active IME composing span or caret
// inside a contenteditable field, clamped to its scrollable viewport.
export function editableCaretRect(element, viewportEl = null) {
  if (!element?.isConnected) return null;

  const composing = element.querySelector("[data-ime-composing]");
  if (composing) {
    const rects = composing.getClientRects();
    const lastRect = rects.length ? rects[rects.length - 1] : null;
    if (lastRect && (lastRect.width > 0 || lastRect.height > 0)) {
      return clampRectToViewport(lastRect, viewportEl);
    }
  }

  const range = editableRange(element);
  if (range) {
    const collapsed = range.cloneRange();
    collapsed.collapse(false);
    const rects = collapsed.getClientRects();
    const caretRect = rects.length
      ? rects[rects.length - 1]
      : collapsed.getBoundingClientRect();
    if (caretRect && (caretRect.height > 0 || caretRect.left > 0 || caretRect.top > 0)) {
      return clampRectToViewport(caretRect, viewportEl);
    }
    if (
      collapsed.startContainer.nodeType === window.Node.TEXT_NODE &&
      collapsed.startOffset > 0
    ) {
      const prevChar = document.createRange();
      prevChar.setStart(collapsed.startContainer, collapsed.startOffset - 1);
      prevChar.setEnd(collapsed.startContainer, collapsed.startOffset);
      const prevRects = prevChar.getClientRects();
      const prevRect = prevRects.length
        ? prevRects[prevRects.length - 1]
        : prevChar.getBoundingClientRect();
      if (prevRect && prevRect.height > 0) {
        return clampRectToViewport(
          {
            left: prevRect.right,
            right: prevRect.right,
            top: prevRect.top,
            bottom: prevRect.bottom,
            width: 0,
            height: prevRect.height,
          },
          viewportEl,
        );
      }
    }
  }

  const box = element.getBoundingClientRect();
  const style = window.getComputedStyle(element);
  const padLeft = Number.parseFloat(style.paddingLeft) || 0;
  const padTop = Number.parseFloat(style.paddingTop) || 0;
  const lineHeight =
    Number.parseFloat(style.lineHeight) ||
    (Number.parseFloat(style.fontSize) || 18) * 1.4;
  return clampRectToViewport(
    {
      left: box.left + padLeft,
      right: box.left + padLeft,
      top: box.top + padTop,
      bottom: box.top + padTop + lineHeight,
      width: 0,
      height: lineHeight,
    },
    viewportEl,
  );
}
