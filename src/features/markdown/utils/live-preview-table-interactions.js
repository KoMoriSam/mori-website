import { redo, undo } from "@codemirror/commands";
import { editMarkdown } from "./edit-markdown";
import {
  getTableRowCount,
  insertTableRow,
  reorderTableColumn,
  reorderTableRow,
  setTableCell,
} from "./table-model";

const CELL_SHORTCUTS = { b: "bold", i: "italic", k: "link", "`": "code" };

export function getCaretOffsets(el) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || !el.contains(sel.anchorNode)) {
    const len = el.textContent.length;
    return { start: len, end: len, length: len };
  }
  const range = sel.getRangeAt(0);
  const preStart = document.createRange();
  preStart.selectNodeContents(el);
  preStart.setEnd(range.startContainer, range.startOffset);
  const start = preStart.toString().length;

  const preEnd = document.createRange();
  preEnd.selectNodeContents(el);
  preEnd.setEnd(range.endContainer, range.endOffset);
  const end = preEnd.toString().length;
  return { start, end, length: el.textContent.length };
}

export function setCaretOffsets(el, start, end = start) {
  const text = el.textContent;
  const clampedStart = Math.max(0, Math.min(start, text.length));
  const clampedEnd = Math.max(clampedStart, Math.min(end, text.length));
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();

  const resolvePos = (offset) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let remaining = offset;
    let node;
    while ((node = walker.nextNode())) {
      const len = node.nodeValue.length;
      if (remaining <= len) return [node, remaining];
      remaining -= len;
    }
    return [el, el.childNodes.length];
  };

  const [startNode, startOff] = resolvePos(clampedStart);
  const [endNode, endOff] = resolvePos(clampedEnd);
  range.setStart(startNode, startOff);
  range.setEnd(endNode, endOff);
  sel.removeAllRanges();
  sel.addRange(range);
}

export function handleTableCellKeydown({
  event,
  view,
  wrapper,
  rowIdx,
  colIdx,
  cellEl,
  activateCell,
  exitTableToEditor,
  commitModel,
}) {
  if (wrapper._cmComposing || event.isComposing || event.keyCode === 229) {
    return;
  }
  const mod = event.ctrlKey || event.metaKey;
  if (mod && !event.altKey) {
    const key = event.key.toLowerCase();
    if (key === "z" && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      undo(view);
      return;
    }
    if (key === "y" || (key === "z" && event.shiftKey)) {
      event.preventDefault();
      event.stopPropagation();
      redo(view);
      return;
    }
    if (!event.shiftKey && CELL_SHORTCUTS[key]) {
      event.preventDefault();
      event.stopPropagation();
      const { start, end } = getCaretOffsets(cellEl);
      const edit = editMarkdown(
        CELL_SHORTCUTS[key],
        cellEl.textContent,
        start,
        end,
      );
      if (edit) {
        const nextText =
          cellEl.textContent.slice(0, edit.start) +
          edit.text +
          cellEl.textContent.slice(edit.end);
        cellEl.textContent = nextText;
        setCaretOffsets(cellEl, edit.selectionStart, edit.selectionEnd);
        commitModel(
          setTableCell(wrapper._cmModel, rowIdx, colIdx, nextText),
          null,
          { cellOnly: true },
        );
      }
      return;
    }
    return;
  }

  const model = wrapper._cmModel;
  if (!model) return;
  const totalRows = getTableRowCount(model);
  const colCount = model.headers.length;

  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    exitTableToEditor("down");
    return;
  }

  if (event.key === "Tab") {
    event.preventDefault();
    event.stopPropagation();
    if (event.shiftKey) {
      if (colIdx > 0) activateCell(rowIdx, colIdx - 1, "end");
      else if (rowIdx > 0) activateCell(rowIdx - 1, colCount - 1, "end");
      else exitTableToEditor("up");
    } else if (colIdx + 1 < colCount) {
      activateCell(rowIdx, colIdx + 1, "select");
    } else if (rowIdx + 1 < totalRows) {
      activateCell(rowIdx + 1, 0, "select");
    } else {
      const inserted = insertTableRow(model, rowIdx, "below");
      commitModel(inserted.model, {
        row: inserted.focusRow,
        col: 0,
        caret: "start",
      });
    }
    return;
  }

  if (event.key === "Enter") {
    event.preventDefault();
    event.stopPropagation();
    if (event.shiftKey) {
      const { start, end } = getCaretOffsets(cellEl);
      const nextText =
        cellEl.textContent.slice(0, start) +
        "\n" +
        cellEl.textContent.slice(end);
      cellEl.textContent = nextText;
      setCaretOffsets(cellEl, start + 1);
      commitModel(setTableCell(model, rowIdx, colIdx, nextText), null, {
        cellOnly: true,
      });
      return;
    }
    if (rowIdx + 1 < totalRows) {
      activateCell(rowIdx + 1, colIdx, "end");
    } else {
      const inserted = insertTableRow(model, rowIdx, "below");
      commitModel(inserted.model, {
        row: inserted.focusRow,
        col: colIdx,
        caret: "start",
      });
    }
    return;
  }

  if (event.key === "ArrowUp") {
    event.preventDefault();
    event.stopPropagation();
    if (rowIdx > 0) activateCell(rowIdx - 1, colIdx, "end");
    else exitTableToEditor("up");
    return;
  }

  if (event.key === "ArrowDown") {
    event.preventDefault();
    event.stopPropagation();
    if (rowIdx + 1 < totalRows) activateCell(rowIdx + 1, colIdx, "end");
    else exitTableToEditor("down");
    return;
  }

  if (event.key === "ArrowLeft") {
    const { start, end } = getCaretOffsets(cellEl);
    if (start === 0 && end === 0) {
      event.preventDefault();
      event.stopPropagation();
      if (colIdx > 0) activateCell(rowIdx, colIdx - 1, "end");
      else if (rowIdx > 0) activateCell(rowIdx - 1, colCount - 1, "end");
      else exitTableToEditor("up");
    }
    return;
  }

  if (event.key === "ArrowRight") {
    const { start, end, length } = getCaretOffsets(cellEl);
    if (start === length && end === length) {
      event.preventDefault();
      event.stopPropagation();
      if (colIdx + 1 < colCount) activateCell(rowIdx, colIdx + 1, "start");
      else if (rowIdx + 1 < totalRows) activateCell(rowIdx + 1, 0, "start");
      else exitTableToEditor("down");
    }
  }
}

function createDragGhost({ kind, fromIdx, wrapper, scroll, table, startX, startY }) {
  const scrollRect = scroll.getBoundingClientRect();
  const tableStyle = getComputedStyle(table);
  const editorHost = wrapper.closest(".md-editor-cm");
  const ghost = document.createElement("div");
  ghost.className = [
    "md-editor-cm",
    editorHost?.classList.contains("is-prose-sm") && "is-prose-sm",
    "cm-md-table-drag-ghost",
    `is-${kind}`,
    "z-overlay",
  ]
    .filter(Boolean)
    .join(" ");
  ghost.setAttribute("aria-hidden", "true");
  const scopedTheme = wrapper.closest("[data-theme]")?.getAttribute("data-theme");
  if (scopedTheme) ghost.setAttribute("data-theme", scopedTheme);
  ghost.style.fontFamily = tableStyle.fontFamily;
  ghost.style.fontSize = tableStyle.fontSize;
  ghost.style.lineHeight = tableStyle.lineHeight;

  const cloneCellInner = (cell, slice) => {
    const inner = cell.querySelector(".cm-md-table-cell");
    if (!inner) return;
    const cloned = inner.cloneNode(true);
    const innerStyle = getComputedStyle(inner);
    cloned.style.paddingInlineStart = innerStyle.paddingInlineStart;
    cloned.style.paddingInlineEnd = innerStyle.paddingInlineEnd;
    slice.append(cloned);
  };

  if (kind === "col") {
    const cells = Array.from(
      table.querySelectorAll(`th[data-col="${fromIdx}"], td[data-col="${fromIdx}"]`),
    );
    if (!cells.length) return null;
    const firstRect = cells[0].getBoundingClientRect();
    ghost.style.width = `${firstRect.width}px`;
    ghost.style.top = `${scrollRect.top + scroll.clientTop}px`;
    ghost.style.left = `${firstRect.left}px`;
    for (const cell of cells) {
      const cellRect = cell.getBoundingClientRect();
      const slice = document.createElement("div");
      slice.className =
        cell.tagName === "TH"
          ? "cm-md-table-drag-ghost-cell is-header"
          : "cm-md-table-drag-ghost-cell";
      slice.style.height = `${cellRect.height}px`;
      slice.style.textAlign = cell.style.textAlign || "start";
      cloneCellInner(cell, slice);
      ghost.append(slice);
    }
    document.body.append(ghost);
    return {
      el: ghost,
      offset: startX - firstRect.left,
      min: scrollRect.left + scroll.clientLeft - 8,
      max: scrollRect.left + scroll.clientLeft + scroll.clientWidth - firstRect.width + 8,
    };
  }

  const row = table.querySelector(`tbody > tr:nth-child(${fromIdx})`);
  if (!row) return null;
  const rowRect = row.getBoundingClientRect();
  const tbodyRect =
    table.querySelector("tbody")?.getBoundingClientRect() ?? scrollRect;
  const trackLeft = scrollRect.left + scroll.clientLeft;
  ghost.style.width = `${scroll.clientWidth}px`;
  ghost.style.height = `${rowRect.height}px`;
  ghost.style.left = `${trackLeft}px`;
  ghost.style.top = `${rowRect.top}px`;

  const rowTrack = document.createElement("div");
  rowTrack.className = "cm-md-table-drag-ghost-row";
  rowTrack.style.width = `${table.getBoundingClientRect().width}px`;
  rowTrack.style.transform = `translateX(${-scroll.scrollLeft}px)`;
  for (const td of row.children) {
    const tdRect = td.getBoundingClientRect();
    const slice = document.createElement("div");
    slice.className = "cm-md-table-drag-ghost-cell";
    slice.style.width = `${tdRect.width}px`;
    slice.style.height = `${tdRect.height}px`;
    slice.style.textAlign = td.style.textAlign || "start";
    cloneCellInner(td, slice);
    rowTrack.append(slice);
  }
  ghost.append(rowTrack);
  document.body.append(ghost);
  return {
    el: ghost,
    offset: startY - rowRect.top,
    min: tbodyRect.top - 8,
    max: scrollRect.top + scroll.clientTop + scroll.clientHeight - rowRect.height + 8,
  };
}

export function startTableHandleDrag({
  event,
  kind,
  fromIdx,
  handleEl,
  wrapper,
  scroll,
  table,
  dropIndicator,
  deactivateCurrentCell,
  emitMenu,
  commitModel,
}) {
  if (event.button !== 0 || wrapper._cmReadOnly || !wrapper._cmModel) return;
  event.preventDefault();
  event.stopPropagation();

  const canDrag =
    kind === "col"
      ? wrapper._cmModel.headers.length > 1
      : fromIdx > 0 && wrapper._cmModel.rows.length > 1;

  const startX = event.clientX;
  const startY = event.clientY;
  let dragging = false;
  let targetIdx = fromIdx;
  let ghostState = null;

  const markSourceCells = (active) => {
    const selector =
      kind === "col"
        ? `[data-col="${fromIdx}"]`
        : `tbody [data-row="${fromIdx}"]`;
    table
      .querySelectorAll(`th${selector}, td${selector}`)
      .forEach((cell) => cell.classList.toggle("is-drag-source", active));
    handleEl.classList.toggle("is-dragging-handle", active);
  };

  const updateDropPreview = (clientX, clientY) => {
    if (ghostState) {
      if (kind === "col") {
        const x = Math.max(
          ghostState.min,
          Math.min(ghostState.max, clientX - ghostState.offset),
        );
        ghostState.el.style.left = `${x}px`;
      } else {
        const y = Math.max(
          ghostState.min,
          Math.min(ghostState.max, clientY - ghostState.offset),
        );
        ghostState.el.style.top = `${y}px`;
      }
    }

    const wrapRect = wrapper.getBoundingClientRect();
    const scrollRect = scroll.getBoundingClientRect();

    if (kind === "col") {
      const headers = Array.from(table.querySelectorAll("thead tr > th"));
      if (!headers.length) return;
      let gap = headers.length;
      for (let i = 0; i < headers.length; i++) {
        const r = headers[i].getBoundingClientRect();
        if (clientX < (r.left + r.right) / 2) {
          gap = i;
          break;
        }
      }
      const nextIdx = gap > fromIdx ? gap - 1 : gap;
      targetIdx = Math.max(0, Math.min(headers.length - 1, nextIdx));
      if (targetIdx === fromIdx) {
        dropIndicator.className = "cm-md-table-drop-indicator";
        return;
      }
      const edgeX =
        gap < headers.length
          ? headers[gap].getBoundingClientRect().left
          : headers.at(-1).getBoundingClientRect().right;
      const clampedX = Math.max(
        scrollRect.left,
        Math.min(scrollRect.right, edgeX),
      );
      dropIndicator.className =
        "cm-md-table-drop-indicator is-visible is-col";
      dropIndicator.style.left = `${clampedX - wrapRect.left - 1.5}px`;
      dropIndicator.style.top = `${scrollRect.top - wrapRect.top}px`;
      dropIndicator.style.height = `${scrollRect.height}px`;
      dropIndicator.style.width = "";
    } else {
      const bodyRows = Array.from(table.querySelectorAll("tbody > tr"));
      if (!bodyRows.length) return;
      const fromBodyIdx = fromIdx - 1;
      let gap = bodyRows.length;
      for (let i = 0; i < bodyRows.length; i++) {
        const r = bodyRows[i].getBoundingClientRect();
        if (clientY < (r.top + r.bottom) / 2) {
          gap = i;
          break;
        }
      }
      const nextBodyIdx = gap > fromBodyIdx ? gap - 1 : gap;
      targetIdx =
        Math.max(0, Math.min(bodyRows.length - 1, nextBodyIdx)) + 1;
      if (targetIdx === fromIdx) {
        dropIndicator.className = "cm-md-table-drop-indicator";
        return;
      }
      const edgeY =
        gap < bodyRows.length
          ? bodyRows[gap].getBoundingClientRect().top
          : bodyRows.at(-1).getBoundingClientRect().bottom;
      dropIndicator.className =
        "cm-md-table-drop-indicator is-visible is-row";
      dropIndicator.style.left = `${scrollRect.left - wrapRect.left}px`;
      dropIndicator.style.top = `${edgeY - wrapRect.top - 1.5}px`;
      dropIndicator.style.width = `${scrollRect.width}px`;
      dropIndicator.style.height = "";
    }
  };

  const cleanup = () => {
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointercancel", onCancel, true);
    window.removeEventListener("keydown", onKeydown, true);
    dropIndicator.className = "cm-md-table-drop-indicator";
    wrapper.classList.remove("is-dragging");
    ghostState?.el.remove();
    ghostState = null;
    markSourceCells(false);
  };

  const onMove = (moveEvent) => {
    if (!canDrag) return;
    const dist = Math.hypot(
      moveEvent.clientX - startX,
      moveEvent.clientY - startY,
    );
    if (!dragging) {
      if (dist < 4) return;
      dragging = true;
      deactivateCurrentCell?.();
      wrapper.classList.add("is-dragging");
      ghostState = createDragGhost({
        kind,
        fromIdx,
        wrapper,
        scroll,
        table,
        startX,
        startY,
      });
      markSourceCells(true);
    }
    moveEvent.preventDefault();
    updateDropPreview(moveEvent.clientX, moveEvent.clientY);
  };

  const onUp = (upEvent) => {
    cleanup();
    if (!dragging) {
      emitMenu(
        upEvent,
        kind === "col" ? 0 : fromIdx,
        kind === "col" ? fromIdx : 0,
        {
          anchorRect: handleEl.getBoundingClientRect(),
          scope: kind === "col" ? "column" : "row",
        },
      );
      return;
    }
    if (targetIdx === fromIdx || !wrapper._cmModel) return;
    const res =
      kind === "col"
        ? reorderTableColumn(wrapper._cmModel, fromIdx, targetIdx)
        : reorderTableRow(wrapper._cmModel, fromIdx, targetIdx);
    if (!res) return;
    commitModel(res.model, {
      row: kind === "col" ? 0 : res.focusRow,
      col: kind === "col" ? res.focusCol : 0,
      caret: "end",
    });
  };

  const onCancel = () => cleanup();

  const onKeydown = (keyEvent) => {
    if (keyEvent.key === "Escape") {
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      cleanup();
    }
  };

  window.addEventListener("pointermove", onMove, true);
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointercancel", onCancel, true);
  window.addEventListener("keydown", onKeydown, true);
}
