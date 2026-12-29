import { syntaxTree } from "@codemirror/language";
import { Annotation, StateEffect, StateField } from "@codemirror/state";
import { keymap, WidgetType } from "@codemirror/view";
import {
  getCaretOffsets,
  handleTableCellKeydown,
  setCaretOffsets,
  startTableHandleDrag,
} from "./live-preview-table-interactions";
import { appendFormattedInline } from "./live-preview-widgets";
import {
  applyTabularPaste,
  getTableCell,
  getTableRowCount,
  insertTableColumn,
  insertTableRow,
  parseMarkdownTable,
  serializeMarkdownTable,
  setTableCell,
} from "./table-model";

const tableEditAnnotation = Annotation.define();
export const tableSourceEditEffect = StateEffect.define();
export const tableFocusEffect = StateEffect.define();

export const tableSourceEditField = StateField.define({
  create() {
    return null;
  },
  update(value, tr) {
    let next = value;
    if (next && tr.docChanged) {
      const from = tr.changes.mapPos(next.from, 1);
      const to = tr.changes.mapPos(next.to, -1);
      next = from <= to ? { from, to } : null;
    }
    for (const effect of tr.effects) {
      if (effect.is(tableSourceEditEffect)) {
        next = effect.value;
      }
    }
    if (next && tr.selection) {
      const inside = tr.state.selection.ranges.some(
        (range) => range.from <= next.to && range.to >= next.from,
      );
      if (!inside) next = null;
    }
    return next;
  },
});

const pendingTableFocus = new WeakMap();

function cellToEditorText(cellMarkdown) {
  return String(cellMarkdown ?? "").replace(/<br\s*\/?>/gi, "\n");
}

function renderCellPreview(el, cellMarkdown) {
  el.textContent = "";
  const lines = String(cellMarkdown ?? "").split(/<br\s*\/?>/gi);
  lines.forEach((segment, idx) => {
    if (idx > 0) el.append(document.createElement("br"));
    appendFormattedInline(el, segment);
  });
}

function enablePlaintextEditable(el) {
  el.contentEditable = "plaintext-only";
  if (el.contentEditable !== "plaintext-only") {
    el.contentEditable = "true";
  }
}

function resolveLiveTableRange(view, fallbackFrom, fallbackTo, expectedRaw) {
  const doc = view.state.doc;
  if (
    fallbackFrom >= 0 &&
    fallbackTo <= doc.length &&
    doc.sliceString(fallbackFrom, fallbackTo) === expectedRaw
  ) {
    return { from: fallbackFrom, to: fallbackTo };
  }
  const probe = Math.max(0, Math.min(fallbackFrom, doc.length));
  let node = syntaxTree(view.state).resolveInner(probe, 1);
  while (node && node.name !== "Table") node = node.parent;
  if (!node) return null;
  return {
    from: doc.lineAt(node.from).from,
    to: doc.lineAt(node.to).to,
  };
}

export function applyTableTransform(
  view,
  range,
  expectedRaw,
  transform,
  focusHint = null,
) {
  const live = resolveLiveTableRange(view, range.from, range.to, expectedRaw);
  if (!live) return false;
  const raw = view.state.doc.sliceString(live.from, live.to);
  const current = parseMarkdownTable(raw);
  if (!current) return false;

  const result = transform(current);
  if (!result) return false;

  const nextModel = result.model ?? result;
  const resolvedFocus = result.focus ?? focusHint;
  const nextRaw = serializeMarkdownTable(nextModel);
  if (nextRaw === raw && !resolvedFocus) return false;

  const nextFocus = resolvedFocus
    ? {
        from: live.from,
        row: resolvedFocus.row,
        col: resolvedFocus.col,
        caret: resolvedFocus.caret ?? "end",
      }
    : null;

  if (nextFocus) {
    pendingTableFocus.set(view, nextFocus);
  }

  view.dispatch({
    changes:
      nextRaw !== raw
        ? { from: live.from, to: live.to, insert: nextRaw }
        : undefined,
    annotations: tableEditAnnotation.of(true),
    effects: nextFocus ? tableFocusEffect.of(nextFocus) : undefined,
  });
  return true;
}

export function scheduleTableCellFocus(
  view,
  tableFrom,
  row = 0,
  col = 0,
  caret = "start",
) {
  const nextFocus = { from: tableFrom, row, col, caret };
  pendingTableFocus.set(view, nextFocus);
  view.dispatch({ effects: tableFocusEffect.of(nextFocus) });
}

function focusTableCellInView(
  view,
  tableFrom,
  row = 0,
  col = 0,
  caret = "end",
) {
  const wrappers = view.contentDOM.querySelectorAll(
    "[data-cm-table-editor='1']",
  );
  for (const wrapper of wrappers) {
    if (wrapper._cmFrom === tableFrom) {
      wrapper._cmActivateCell?.(row, col, caret);
      return true;
    }
  }
  return false;
}

export class TableWidget extends WidgetType {
  constructor({
    raw,
    from,
    to,
    blockKey = "",
    lockedHeight = 0,
    readOnly = false,
    onContextMenu = null,
    labels = {},
  }) {
    super();
    this.raw = raw;
    this.from = from;
    this.to = to;
    this.blockKey = blockKey;
    this.lockedHeight = lockedHeight;
    this.readOnly = readOnly;
    this.onContextMenu = onContextMenu;
    this.labels = labels;
  }

  eq(other) {
    return (
      other.raw === this.raw &&
      other.from === this.from &&
      other.to === this.to &&
      other.blockKey === this.blockKey &&
      other.lockedHeight === this.lockedHeight &&
      other.readOnly === this.readOnly
    );
  }

  updateDOM(dom, view) {
    if (dom.dataset.cmTableEditor !== "1") return false;
    dom._cmRaw = this.raw;
    dom._cmFrom = this.from;
    dom._cmTo = this.to;
    dom._cmReadOnly = this.readOnly;
    dom._cmOnContextMenu = this.onContextMenu;
    dom._cmLabels = this.labels;
    if (this.blockKey) dom.dataset.cmBlockKey = this.blockKey;
    dom.style.minHeight =
      this.lockedHeight > 0 ? `${this.lockedHeight}px` : "";
    dom.classList.toggle("is-readonly", this.readOnly);

    const pending = pendingTableFocus.get(view);
    const shouldClaimFocus = pending && pending.from === this.from;

    if (dom._cmRenderedRaw !== this.raw) {
      dom._cmModel = parseMarkdownTable(this.raw);
      dom._cmRenderedRaw = this.raw;
      dom._cmSyncDom?.(!shouldClaimFocus);
    }

    if (shouldClaimFocus) {
      pendingTableFocus.delete(view);
      queueMicrotask(() => {
        dom._cmActivateCell?.(pending.row, pending.col, pending.caret);
      });
    }
    return true;
  }

  toDOM(view) {
    const wrapper = document.createElement("div");
    wrapper.className = this.readOnly
      ? "cm-md-table-wrapper is-readonly"
      : "cm-md-table-wrapper";
    wrapper.dataset.cmTableEditor = "1";
    wrapper._cmRaw = this.raw;
    wrapper._cmRenderedRaw = this.raw;
    wrapper._cmFrom = this.from;
    wrapper._cmTo = this.to;
    wrapper._cmReadOnly = this.readOnly;
    wrapper._cmOnContextMenu = this.onContextMenu;
    wrapper._cmLabels = this.labels;
    wrapper._cmModel = parseMarkdownTable(this.raw);
    wrapper._cmActiveCell = null;
    wrapper._cmComposing = false;

    for (const evtName of [
      "keydown",
      "beforeinput",
      "input",
      "compositionstart",
      "compositionend",
      "paste",
      "copy",
      "cut",
    ]) {
      wrapper.addEventListener(evtName, (e) => e.stopPropagation());
    }

    if (this.blockKey) {
      wrapper.dataset.cmBlockKey = this.blockKey;
      wrapper.dataset.cmBlockKind = "table";
    }
    const rawLineCount = this.raw.split("\n").length;
    wrapper.style.setProperty(
      "--cm-source-lines",
      String(Math.max(2, rawLineCount)),
    );
    if (this.lockedHeight > 0) {
      wrapper.style.minHeight = `${this.lockedHeight}px`;
    }

    const scroll = document.createElement("div");
    scroll.className = "cm-md-table-scroll";
    const resolveLabels = () =>
      typeof wrapper._cmLabels === "function"
        ? wrapper._cmLabels()
        : wrapper._cmLabels || {};
    const labels = resolveLabels();
    const table = document.createElement("table");
    table.className = "cm-md-table";
    scroll.append(table);
    const dropIndicator = document.createElement("div");
    dropIndicator.className = "cm-md-table-drop-indicator";
    dropIndicator.setAttribute("aria-hidden", "true");
    wrapper.append(scroll, dropIndicator);

    const findCellEl = (row, col) =>
      table.querySelector(
        `.cm-md-table-cell[data-row="${row}"][data-col="${col}"]`,
      );

    const commitModel = (
      nextModel,
      focusHint = null,
      { cellOnly = false } = {},
    ) => {
      if (wrapper._cmReadOnly) return;
      const nextRaw = serializeMarkdownTable(nextModel);
      const live = resolveLiveTableRange(
        view,
        wrapper._cmFrom,
        wrapper._cmTo,
        wrapper._cmRaw,
      );
      if (!live) return;
      const currentRaw = view.state.doc.sliceString(live.from, live.to);
      if (nextRaw === currentRaw && !focusHint) return;
      wrapper._cmModel = nextModel;
      if (cellOnly) wrapper._cmRenderedRaw = nextRaw;
      if (focusHint) {
        pendingTableFocus.set(view, { from: live.from, ...focusHint });
      }
      wrapper._cmRaw = nextRaw;
      wrapper._cmTo = live.from + nextRaw.length;
      view.dispatch({
        changes:
          nextRaw !== currentRaw
            ? { from: live.from, to: live.to, insert: nextRaw }
            : undefined,
        annotations: tableEditAnnotation.of(true),
        effects: focusHint
          ? tableFocusEffect.of({ from: live.from, ...focusHint })
          : undefined,
      });
    };

    const deactivateCurrentCell = () => {
      const active = wrapper._cmActiveCell;
      if (!active) return;
      wrapper._cmActiveCell = null;
      const cellEl = findCellEl(active.row, active.col);
      if (!cellEl) return;
      cellEl.closest("th, td")?.classList.remove("is-active");
      cellEl.contentEditable = "false";
      renderCellPreview(
        cellEl,
        getTableCell(wrapper._cmModel, active.row, active.col),
      );
    };

    const exitTableToEditor = (direction) => {
      deactivateCurrentCell();
      const doc = view.state.doc;
      if (direction === "up") {
        const startLine = doc.lineAt(Math.min(wrapper._cmFrom, doc.length));
        if (startLine.number > 1) {
          view.dispatch({
            selection: { anchor: doc.line(startLine.number - 1).to },
            scrollIntoView: true,
          });
        } else {
          view.dispatch({
            changes: { from: 0, to: 0, insert: "\n" },
            selection: { anchor: 0 },
            scrollIntoView: true,
          });
        }
      } else {
        const endLine = doc.lineAt(Math.min(wrapper._cmTo, doc.length));
        if (endLine.number < doc.lines) {
          view.dispatch({
            selection: { anchor: doc.line(endLine.number + 1).from },
            scrollIntoView: true,
          });
        } else {
          view.dispatch({
            changes: { from: doc.length, to: doc.length, insert: "\n" },
            selection: { anchor: doc.length + 1 },
            scrollIntoView: true,
          });
        }
      }
      view.focus();
    };

    const activateCell = (row, col, caret = "end") => {
      if (wrapper._cmReadOnly || !wrapper._cmModel) return;
      const totalRows = getTableRowCount(wrapper._cmModel);
      const colCount = wrapper._cmModel.headers.length;
      const clampedRow = Math.max(0, Math.min(row, totalRows - 1));
      const clampedCol = Math.max(0, Math.min(col, colCount - 1));

      if (
        wrapper._cmActiveCell &&
        (wrapper._cmActiveCell.row !== clampedRow ||
          wrapper._cmActiveCell.col !== clampedCol)
      ) {
        deactivateCurrentCell();
      }

      const cellEl = findCellEl(clampedRow, clampedCol);
      if (!cellEl) return;
      cellEl.closest("th, td")?.classList.add("is-active");
      const rawVal = cellToEditorText(
        getTableCell(wrapper._cmModel, clampedRow, clampedCol),
      );
      if (
        cellEl.contentEditable !== "plaintext-only" &&
        cellEl.contentEditable !== "true"
      ) {
        cellEl.textContent = rawVal;
        enablePlaintextEditable(cellEl);
      }
      wrapper._cmActiveCell = { row: clampedRow, col: clampedCol };
      cellEl.focus({ preventScroll: true });
      cellEl.scrollIntoView({ block: "nearest", inline: "nearest" });

      if (caret === "start") setCaretOffsets(cellEl, 0);
      else if (caret === "select") setCaretOffsets(cellEl, 0, rawVal.length);
      else if (typeof caret === "number") setCaretOffsets(cellEl, caret);
      else if (caret === "end") setCaretOffsets(cellEl, rawVal.length);
    };

    wrapper._cmActivateCell = activateCell;

    const emitMenu = (event, rowIdx, colIdx, extra = {}) => {
      if (!wrapper._cmOnContextMenu || !wrapper._cmModel) return;
      const live = resolveLiveTableRange(
        view,
        wrapper._cmFrom,
        wrapper._cmTo,
        wrapper._cmRaw,
      );
      if (!live) return;
      const activeCellEl =
        wrapper._cmActiveCell &&
        wrapper._cmActiveCell.row === rowIdx &&
        wrapper._cmActiveCell.col === colIdx
          ? findCellEl(rowIdx, colIdx)
          : null;
      const offsets = activeCellEl ? getCaretOffsets(activeCellEl) : null;
      const cellSelectedText =
        activeCellEl && offsets && offsets.end > offsets.start
          ? activeCellEl.textContent.slice(offsets.start, offsets.end)
          : "";

      wrapper._cmOnContextMenu(event, {
        from: live.from,
        to: live.to,
        raw: wrapper._cmRaw,
        rowIdx,
        colIdx,
        rowCount: getTableRowCount(wrapper._cmModel),
        colCount: wrapper._cmModel.headers.length,
        align: wrapper._cmModel.alignments[colIdx] ?? "left",
        isHeader: rowIdx === 0,
        rawMode: false,
        cellSelectedText,
        cellSelection: offsets,
        ...extra,
      });
    };

    const buildTableDom = (restoreActive = true) => {
      const prevActive =
        restoreActive && wrapper._cmActiveCell
          ? { ...wrapper._cmActiveCell }
          : null;
      wrapper._cmActiveCell = null;
      table.textContent = "";
      const model = wrapper._cmModel;
      if (!model) return;

      const createHandle = (kind, idx, draggable, icon, ariaLabel) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = draggable
          ? `cm-md-table-handle cm-md-table-${kind}-handle is-draggable`
          : `cm-md-table-handle cm-md-table-${kind}-handle`;
        btn.tabIndex = -1;
        btn.setAttribute("aria-label", ariaLabel);
        btn.innerHTML = `<i class="${icon}" aria-hidden="true"></i>`;
        btn.addEventListener("pointerdown", (event) =>
          startTableHandleDrag({
            event,
            kind,
            fromIdx: idx,
            handleEl: btn,
            wrapper,
            scroll,
            table,
            dropIndicator,
            deactivateCurrentCell,
            emitMenu,
            commitModel,
          }),
        );
        btn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
        });
        return btn;
      };

      const createCell = (tag, rowIdx, colIdx, text, align) => {
        const cellContainer = document.createElement(tag);
        if (align && align !== "left") cellContainer.style.textAlign = align;
        cellContainer.dataset.row = String(rowIdx);
        cellContainer.dataset.col = String(colIdx);

        if (!wrapper._cmReadOnly && rowIdx === 0) {
          cellContainer.append(
            createHandle(
              "col",
              colIdx,
              model.headers.length > 1,
              "ri-more-line",
              resolveLabels().colActions || "Column actions",
            ),
          );
        }
        if (!wrapper._cmReadOnly && colIdx === 0) {
          cellContainer.append(
            createHandle(
              "row",
              rowIdx,
              rowIdx > 0 && model.rows.length > 1,
              "ri-more-2-line",
              resolveLabels().rowActions || "Row actions",
            ),
          );
        }

        const cellEl = document.createElement("div");
        cellEl.className = "cm-md-table-cell";
        cellEl.contentEditable = "false";
        cellEl.dataset.row = String(rowIdx);
        cellEl.dataset.col = String(colIdx);
        renderCellPreview(cellEl, text);

        cellContainer.addEventListener("mousedown", (e) => {
          if (e.button !== 0 || wrapper._cmReadOnly) return;
          if (e.target.closest(".cm-md-table-handle")) return;
          e.stopPropagation();
          if (
            wrapper._cmActiveCell &&
            wrapper._cmActiveCell.row === rowIdx &&
            wrapper._cmActiveCell.col === colIdx
          ) {
            return;
          }
          e.preventDefault();
          activateCell(rowIdx, colIdx, "end");
        });

        cellContainer.addEventListener("contextmenu", (e) => {
          if (e.shiftKey || wrapper._cmReadOnly) return;
          e.preventDefault();
          e.stopPropagation();
          emitMenu(e, rowIdx, colIdx);
        });

        cellEl.addEventListener("compositionstart", () => {
          wrapper._cmComposing = true;
        });
        cellEl.addEventListener("compositionend", () => {
          wrapper._cmComposing = false;
          commitModel(
            setTableCell(wrapper._cmModel, rowIdx, colIdx, cellEl.textContent),
            null,
            { cellOnly: true },
          );
        });
        cellEl.addEventListener("input", () => {
          if (wrapper._cmComposing) return;
          commitModel(
            setTableCell(wrapper._cmModel, rowIdx, colIdx, cellEl.textContent),
            null,
            { cellOnly: true },
          );
        });
        cellEl.addEventListener("paste", (e) => {
          const textData = e.clipboardData?.getData("text/plain");
          if (textData == null) return;
          const tabular = applyTabularPaste(
            wrapper._cmModel,
            rowIdx,
            colIdx,
            textData,
          );
          if (tabular) {
            e.preventDefault();
            e.stopPropagation();
            commitModel(tabular.model, {
              row: tabular.endRow,
              col: tabular.endCol,
              caret: "end",
            });
            return;
          }
          if (cellEl.contentEditable !== "plaintext-only") {
            e.preventDefault();
            const { start, end } = getCaretOffsets(cellEl);
            const nextText =
              cellEl.textContent.slice(0, start) +
              textData +
              cellEl.textContent.slice(end);
            cellEl.textContent = nextText;
            setCaretOffsets(cellEl, start + textData.length);
            commitModel(
              setTableCell(wrapper._cmModel, rowIdx, colIdx, nextText),
              null,
              { cellOnly: true },
            );
          }
        });
        cellEl.addEventListener("keydown", (event) =>
          handleTableCellKeydown({
            event,
            view,
            wrapper,
            rowIdx,
            colIdx,
            cellEl,
            activateCell,
            exitTableToEditor,
            commitModel,
          }),
        );
        cellEl.addEventListener("blur", () => {
          if (
            wrapper._cmActiveCell &&
            wrapper._cmActiveCell.row === rowIdx &&
            wrapper._cmActiveCell.col === colIdx
          ) {
            deactivateCurrentCell();
          }
        });

        cellContainer.append(cellEl);
        return cellContainer;
      };

      const thead = document.createElement("thead");
      const headTr = document.createElement("tr");
      model.headers.forEach((cell, colIdx) => {
        headTr.append(
          createCell("th", 0, colIdx, cell, model.alignments[colIdx]),
        );
      });
      thead.append(headTr);
      table.append(thead);

      if (model.rows.length > 0) {
        const tbody = document.createElement("tbody");
        model.rows.forEach((rowCells, bodyIdx) => {
          const tr = document.createElement("tr");
          rowCells.forEach((cell, colIdx) => {
            tr.append(
              createCell(
                "td",
                bodyIdx + 1,
                colIdx,
                cell,
                model.alignments[colIdx],
              ),
            );
          });
          tbody.append(tr);
        });
        table.append(tbody);
      }

      if (prevActive) {
        wrapper._cmActiveCell = null;
        activateCell(prevActive.row, prevActive.col, "end");
      }
    };

    wrapper._cmSyncDom = buildTableDom;
    buildTableDom();

    if (!this.readOnly) {
      const makeAddBtn = (kind, label, onClick) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `cm-md-table-add cm-md-table-add-${kind}`;
        btn.tabIndex = -1;
        btn.setAttribute("aria-label", label);
        btn.title = label;
        btn.innerHTML = '<i class="ri-add-line" aria-hidden="true"></i>';
        btn.addEventListener("mousedown", (e) => {
          e.preventDefault();
          e.stopPropagation();
        });
        btn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          onClick();
        });
        return btn;
      };

      const addColBtn = makeAddBtn(
        "col",
        labels.insertColRight || "Insert column",
        () => {
          const model = wrapper._cmModel;
          if (!model) return;
          const inserted = insertTableColumn(
            model,
            model.headers.length - 1,
            "right",
          );
          commitModel(inserted.model, {
            row: 0,
            col: inserted.focusCol,
            caret: "start",
          });
        },
      );
      const addRowBtn = makeAddBtn(
        "row",
        labels.insertRowBelow || "Insert row",
        () => {
          const model = wrapper._cmModel;
          if (!model) return;
          const inserted = insertTableRow(
            model,
            getTableRowCount(model) - 1,
            "below",
          );
          commitModel(inserted.model, {
            row: inserted.focusRow,
            col: 0,
            caret: "start",
          });
        },
      );
      wrapper.append(addColBtn, addRowBtn);
    }

    const pending = pendingTableFocus.get(view);
    if (pending && pending.from === this.from) {
      pendingTableFocus.delete(view);
      queueMicrotask(() => {
        activateCell(pending.row, pending.col, pending.caret);
      });
    }

    return wrapper;
  }

  ignoreEvent() {
    return true;
  }
}

export function createTableEntryKeymap() {
  const enterAdjacentTable = (view, direction) => {
    const { state } = view;
    if (state.readOnly || !state.selection.main.empty) return false;
    const doc = state.doc;
    const line = doc.lineAt(state.selection.main.head);
    const targetLineNo =
      direction === "down" ? line.number + 1 : line.number - 1;
    if (targetLineNo < 1 || targetLineNo > doc.lines) return false;

    const targetLine = doc.line(targetLineNo);
    let node = syntaxTree(state).resolveInner(targetLine.from, 1);
    while (node && node.name !== "Table") node = node.parent;
    if (!node) return false;

    const tableFrom = doc.lineAt(node.from).from;
    const sourceEdit = state.field(tableSourceEditField, false);
    if (sourceEdit && sourceEdit.from === tableFrom) return false;

    const raw = doc.sliceString(tableFrom, doc.lineAt(node.to).to);
    const model = parseMarkdownTable(raw);
    if (!model) return false;

    const targetRow = direction === "down" ? 0 : getTableRowCount(model) - 1;
    return focusTableCellInView(view, tableFrom, targetRow, 0, "end");
  };

  return keymap.of([
    { key: "ArrowDown", run: (view) => enterAdjacentTable(view, "down") },
    { key: "ArrowUp", run: (view) => enterAdjacentTable(view, "up") },
  ]);
}
