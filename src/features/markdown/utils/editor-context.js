import { redoDepth, undoDepth } from "@codemirror/commands";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { parseCalloutHeader } from "../plugins/markdown-it-alert";
import { parseCodeFenceInfo } from "../plugins/markdown-it-code";
import { parseWikilinkImage } from "../plugins/markdown-it-figure";
import { parseWikiLink } from "../plugins/markdown-it-wikilink";
import { resolveClickedLinkHref } from "./live-preview-blocks";
import {
  collectInlineMathSpans,
  collectMathBlocks,
  collectStandaloneImages,
  parseImageSyntax,
} from "./live-preview-scanners";
import {
  applyTableTransform,
  tableSourceEditEffect,
  tableSourceEditField,
} from "./live-preview-table-widget";
import { SAFE_LINK_RE } from "./live-preview-widgets";
import {
  applyTabularPaste,
  deleteTableColumn,
  deleteTableRow,
  duplicateTableRow,
  getTableCell,
  getTableRowCount,
  insertTableColumn,
  insertTableRow,
  locateTableCellInSource,
  moveTableColumn,
  moveTableRow,
  setTableCell,
  setTableColumnAlignment,
} from "./table-model";

const WIKILINK_RE = /(?<!!)\[\[([^[\]\r\n]+)\]\](?!\{)/g;
const WIKILINK_IMAGE_RE = /!\[\[([^[\]\r\n]+)\]\]/g;
const TASK_LINE_RE = /^([ \t]*[-*+][ \t]+)(\[([^\]]?)\])(?=[ \t])/;
const SOCIAL_CALLOUT_TYPES = new Set(["chat", "moment"]);

function findSyntaxAncestor(tree, pos, names) {
  let node = tree.resolveInner(pos, 0);
  while (node) {
    if (names.includes(node.name)) return node;
    node = node.parent;
  }
  node = tree.resolveInner(pos, 1);
  while (node) {
    if (names.includes(node.name)) return node;
    node = node.parent;
  }
  return null;
}

function inspectTableAtPos(state, tree, pos) {
  const node = findSyntaxAncestor(tree, pos, ["Table"]);
  if (!node) return null;
  const doc = state.doc;
  const startLine = doc.lineAt(node.from);
  const endLine = doc.lineAt(node.to);
  const raw = doc.sliceString(startLine.from, endLine.to);
  const located = locateTableCellInSource(raw, pos - startLine.from);
  if (!located) return null;
  const { model, rowIdx, colIdx } = located;
  return {
    from: startLine.from,
    to: endLine.to,
    raw,
    rowIdx,
    colIdx,
    rowCount: getTableRowCount(model),
    colCount: model.headers.length,
    align: model.alignments[colIdx] ?? "left",
    isHeader: rowIdx === 0,
    rawMode: true,
  };
}

function inspectCodeBlockAtPos(state, tree, pos) {
  const node = findSyntaxAncestor(tree, pos, ["FencedCode"]);
  if (!node) return null;
  const doc = state.doc;
  const startLine = doc.lineAt(node.from);
  const endLine = doc.lineAt(node.to);
  const fenceMatch = /^(`{3,}|~{3,})[ \t]*(.*)$/.exec(startLine.text.trim());
  const fenceInfo = fenceMatch ? parseCodeFenceInfo(fenceMatch[2]) : null;
  const hasClosing =
    endLine.number > startLine.number &&
    /^(`{3,}|~{3,})\s*$/.test(endLine.text.trim());
  const bodyStart = startLine.number + 1;
  const bodyEnd = hasClosing ? endLine.number - 1 : endLine.number;
  const code =
    bodyEnd >= bodyStart
      ? doc.sliceString(doc.line(bodyStart).from, doc.line(bodyEnd).to)
      : "";
  return {
    from: startLine.from,
    to: endLine.to,
    headerPos: startLine.from,
    language: fenceInfo?.language || "",
    title: fenceInfo?.title || "",
    code,
  };
}

function inspectCalloutAtPos(doc, pos) {
  const curLine = doc.lineAt(pos);
  if (!/^\s*>/.test(curLine.text)) return null;

  let startNo = curLine.number;
  while (startNo > 1 && /^\s*>/.test(doc.line(startNo - 1).text)) {
    startNo -= 1;
  }
  let endNo = curLine.number;
  while (endNo < doc.lines && /^\s*>/.test(doc.line(endNo + 1).text)) {
    endNo += 1;
  }

  for (let n = curLine.number; n >= startNo; n--) {
    const line = doc.line(n);
    const quoteMatch = /^\s*>\s?(.*)$/.exec(line.text);
    if (!quoteMatch) continue;
    const parsed = parseCalloutHeader(quoteMatch[1]);
    if (!parsed) continue;
    const rawTypeMatch = /^\\?\[!([a-z][a-z0-9_-]*)\]/i.exec(
      quoteMatch[1].trimStart(),
    );
    const rawType = rawTypeMatch ? rawTypeMatch[1].toLowerCase() : "";
    const foldState = !parsed.foldable
      ? "none"
      : parsed.collapsed
        ? "collapsed"
        : "open";
    return {
      from: line.from,
      to: doc.line(endNo).to,
      headerLineFrom: line.from,
      headerLineTo: line.to,
      rawType,
      foldState,
      isSocial: SOCIAL_CALLOUT_TYPES.has(rawType),
    };
  }
  return null;
}

function inspectMathAtPos(doc, tree, pos) {
  const { blocks, mathLines } = collectMathBlocks(doc);
  for (const block of blocks) {
    if (pos >= block.from && pos <= block.to) {
      return {
        from: block.from,
        to: block.to,
        source: block.body,
        display: true,
        isEnv: block.isEnv,
      };
    }
  }
  const line = doc.lineAt(pos);
  const { byLine } = collectInlineMathSpans(
    doc,
    [{ from: line.from, to: line.to }],
    tree,
    mathLines,
  );
  const spans = byLine.get(line.number);
  if (!spans) return null;
  for (const span of spans) {
    if (pos >= span.start && pos <= span.end) {
      return {
        from: span.start,
        to: span.end,
        source: span.source,
        display: false,
        isEnv: false,
      };
    }
  }
  return null;
}

function inspectImageAtPos(doc, tree, pos, eventTarget) {
  const blockWrap = eventTarget?.closest?.(".cm-md-image-wrap-block");
  const targetPos =
    blockWrap && typeof blockWrap._cmImagePos === "number"
      ? Math.min(blockWrap._cmImagePos, doc.length)
      : pos;
  const line = doc.lineAt(targetPos);
  const standalone = collectStandaloneImages(doc, new Map());
  const standaloneImg = standalone.get(line.number);
  if (standaloneImg) {
    const trimmed = line.text.trim();
    const isWiki = trimmed.startsWith("![[");
    return {
      from: line.from,
      to: line.to,
      src: standaloneImg.src,
      alt: standaloneImg.alt || "",
      width: standaloneImg.width || "",
      align: standaloneImg.align || "",
      isWiki,
      isStandalone: true,
    };
  }

  for (const match of line.text.matchAll(WIKILINK_IMAGE_RE)) {
    const start = line.from + match.index;
    const end = start + match[0].length;
    if (pos >= start && pos <= end) {
      const parsed = parseWikilinkImage(match[1]);
      if (!parsed.src) continue;
      return {
        from: start,
        to: end,
        src: parsed.src,
        alt: parsed.alt || "",
        width: parsed.width || "",
        align: parsed.align || "",
        isWiki: true,
        isStandalone: false,
      };
    }
  }

  const imgNode = findSyntaxAncestor(tree, pos, ["Image"]);
  if (imgNode) {
    const parsed = parseImageSyntax(doc.sliceString(imgNode.from, imgNode.to));
    if (parsed) {
      return {
        from: imgNode.from,
        to: imgNode.to,
        src: parsed.url,
        alt: parsed.alt || "",
        width: "",
        align: "",
        isWiki: false,
        isStandalone: false,
      };
    }
  }
  return null;
}

function inspectLinkAtPos(state, tree, pos) {
  const doc = state.doc;
  const line = doc.lineAt(pos);
  for (const match of line.text.matchAll(WIKILINK_RE)) {
    const start = line.from + match.index;
    const end = start + match[0].length;
    if (pos >= start && pos <= end) {
      const parsed = parseWikiLink(match[1]);
      if (parsed) {
        return {
          from: start,
          to: end,
          label: parsed.label,
          href: "",
          isWiki: true,
        };
      }
    }
  }

  const linkNode = findSyntaxAncestor(tree, pos, ["Link", "Autolink", "URL"]);
  if (!linkNode) return null;
  const href = resolveClickedLinkHref(state, pos);
  let label = href;
  if (linkNode.name === "Link") {
    const marks = [];
    for (let c = linkNode.firstChild; c; c = c.nextSibling) {
      if (c.name === "LinkMark") marks.push(c);
    }
    if (marks[0] && marks[1] && marks[0].to < marks[1].from) {
      label = doc.sliceString(marks[0].to, marks[1].from);
    }
  }
  return {
    from: linkNode.from,
    to: linkNode.to,
    label,
    href: SAFE_LINK_RE.test(href) ? href : "",
    isWiki: false,
  };
}

function inspectHeadingAtPos(doc, tree, pos) {
  const node = findSyntaxAncestor(tree, pos, [
    "ATXHeading1",
    "ATXHeading2",
    "ATXHeading3",
    "ATXHeading4",
    "ATXHeading5",
    "ATXHeading6",
  ]);
  if (!node) return null;
  const line = doc.lineAt(node.from);
  const level = Number(node.name.slice("ATXHeading".length)) || 1;
  return { lineFrom: line.from, lineTo: line.to, level };
}

function inspectTaskAtPos(doc, pos) {
  const line = doc.lineAt(pos);
  const match = TASK_LINE_RE.exec(line.text);
  if (!match) return null;
  const markerFrom = line.from + match[1].length;
  const markerTo = markerFrom + match[2].length;
  const checked = match[3] === "x" || match[3] === "X";
  return {
    lineFrom: line.from,
    lineTo: line.to,
    markerFrom,
    markerTo,
    checked,
  };
}

export function inspectEditorContext(
  view,
  event,
  { mode = "live", tableTarget = null } = {},
) {
  const state = view.state;
  const doc = state.doc;
  const canUndo = undoDepth(state) > 0;
  const canRedo = redoDepth(state) > 0;

  if (tableTarget) {
    const selectedText = tableTarget.cellSelectedText || "";
    return {
      mode,
      canUndo,
      canRedo,
      hasSelection: Boolean(selectedText),
      selectedText,
      pos: tableTarget.from,
      table: tableTarget,
      codeBlock: null,
      callout: null,
      math: null,
      image: null,
      link: null,
      heading: null,
      task: null,
      anchorRect: tableTarget.anchorRect || null,
      clientX: event.clientX,
      clientY: event.clientY,
    };
  }

  const main = state.selection.main;
  const clickPos = view.posAtCoords({ x: event.clientX, y: event.clientY });
  const keepSelection =
    !main.empty &&
    clickPos != null &&
    clickPos >= main.from &&
    clickPos <= main.to;

  if (!keepSelection && clickPos != null) {
    view.dispatch({ selection: { anchor: clickPos } });
  }

  const activeState = view.state;
  const activeSel = activeState.selection.main;
  const pos = activeSel.head;
  const hasSelection = !activeSel.empty;
  const selectedText = hasSelection
    ? activeState.doc.sliceString(activeSel.from, activeSel.to)
    : "";
  const tree =
    ensureSyntaxTree(activeState, activeState.doc.length, 40) ??
    syntaxTree(activeState);

  const table = inspectTableAtPos(activeState, tree, pos);
  const codeBlock = !table ? inspectCodeBlockAtPos(activeState, tree, pos) : null;
  const callout = !table && !codeBlock ? inspectCalloutAtPos(activeState.doc, pos) : null;
  const math = !table && !codeBlock ? inspectMathAtPos(activeState.doc, tree, pos) : null;
  const image = !table && !codeBlock
    ? inspectImageAtPos(activeState.doc, tree, pos, event.target)
    : null;
  const link = !table && !codeBlock && !image
    ? inspectLinkAtPos(activeState, tree, pos)
    : null;
  const heading = !table && !codeBlock
    ? inspectHeadingAtPos(activeState.doc, tree, pos)
    : null;
  const task = !table && !codeBlock
    ? inspectTaskAtPos(activeState.doc, pos)
    : null;

  return {
    mode,
    canUndo,
    canRedo,
    hasSelection,
    selectedText,
    pos,
    table,
    codeBlock,
    callout,
    math,
    image,
    link,
    heading,
    task,
    anchorRect: null,
    clientX: event.clientX,
    clientY: event.clientY,
  };
}

function buildWikilinkImageText(rawLine, nextAlign) {
  const match = /^([ \t]*)!\[\[([^[\]\r\n]+)\]\]([ \t]*)$/.exec(rawLine);
  if (!match) return null;
  const parsed = parseWikilinkImage(match[2]);
  if (!parsed.src) return null;
  const parts = [parsed.src];
  if (nextAlign) parts.push(nextAlign);
  if (parsed.alt) parts.push(parsed.alt);
  if (parsed.width) parts.push(parsed.width.replace(/px$/i, ""));
  return `${match[1]}![[${parts.join("|")}]]${match[3]}`;
}

function deleteBlockRange(view, from, to) {
  const doc = view.state.doc;
  let delFrom = Math.max(0, from);
  let delTo = Math.min(doc.length, to);
  if (delTo < doc.length && doc.sliceString(delTo, delTo + 1) === "\n") {
    delTo += 1;
  } else if (delFrom > 0 && doc.sliceString(delFrom - 1, delFrom) === "\n") {
    delFrom -= 1;
  }
  view.dispatch({
    changes: { from: delFrom, to: delTo, insert: "" },
    selection: { anchor: delFrom },
    scrollIntoView: true,
  });
  view.focus();
}

export function executeTableContextAction(view, table, action, payload = null) {
  if (!table) return false;
  const range = { from: table.from, to: table.to };

  if (action === "table:deleteTable") {
    deleteBlockRange(view, table.from, table.to);
    return true;
  }

  if (action === "table:toggleSource") {
    const activeSource = view.state.field(tableSourceEditField, false);
    const exiting =
      activeSource &&
      activeSource.from <= table.to &&
      activeSource.to >= table.from;
    view.dispatch({
      effects: tableSourceEditEffect.of(
        exiting ? null : { from: table.from, to: table.to },
      ),
      selection: exiting ? undefined : { anchor: table.from },
      scrollIntoView: true,
    });
    if (!exiting) view.focus();
    return true;
  }

  if (action === "table:pasteTabular" && payload) {
    return applyTableTransform(view, range, table.raw, (model) => {
      const res = applyTabularPaste(model, table.rowIdx, table.colIdx, payload);
      if (!res) return null;
      return {
        model: res.model,
        focus: !table.rawMode
          ? { row: res.endRow, col: res.endCol, caret: "end" }
          : null,
      };
    });
  }

  if (action === "table:replaceCell" && typeof payload === "function") {
    return applyTableTransform(view, range, table.raw, (model) => {
      const current = getTableCell(model, table.rowIdx, table.colIdx);
      const next = payload(current);
      if (!next) return null;
      return {
        model: setTableCell(model, table.rowIdx, table.colIdx, next.text),
        focus: !table.rawMode
          ? { row: table.rowIdx, col: table.colIdx, caret: next.caret ?? "end" }
          : null,
      };
    });
  }

  const transforms = {
    "table:insertRowAbove": (m) => {
      const res = insertTableRow(m, table.rowIdx, "above");
      return { model: res.model, row: res.focusRow, col: table.colIdx };
    },
    "table:insertRowBelow": (m) => {
      const res = insertTableRow(m, table.rowIdx, "below");
      return { model: res.model, row: res.focusRow, col: table.colIdx };
    },
    "table:moveRowUp": (m) => {
      const res = moveTableRow(m, table.rowIdx, -1);
      return res && { model: res.model, row: res.focusRow, col: table.colIdx };
    },
    "table:moveRowDown": (m) => {
      const res = moveTableRow(m, table.rowIdx, 1);
      return res && { model: res.model, row: res.focusRow, col: table.colIdx };
    },
    "table:duplicateRow": (m) => {
      const res = duplicateTableRow(m, table.rowIdx);
      return res && { model: res.model, row: res.focusRow, col: table.colIdx };
    },
    "table:deleteRow": (m) => {
      const res = deleteTableRow(m, table.rowIdx);
      return res && { model: res.model, row: res.focusRow, col: table.colIdx };
    },
    "table:insertColLeft": (m) => {
      const res = insertTableColumn(m, table.colIdx, "left");
      return { model: res.model, row: table.rowIdx, col: res.focusCol };
    },
    "table:insertColRight": (m) => {
      const res = insertTableColumn(m, table.colIdx, "right");
      return { model: res.model, row: table.rowIdx, col: res.focusCol };
    },
    "table:moveColLeft": (m) => {
      const res = moveTableColumn(m, table.colIdx, -1);
      return res && { model: res.model, row: table.rowIdx, col: res.focusCol };
    },
    "table:moveColRight": (m) => {
      const res = moveTableColumn(m, table.colIdx, 1);
      return res && { model: res.model, row: table.rowIdx, col: res.focusCol };
    },
    "table:deleteCol": (m) => {
      const res = deleteTableColumn(m, table.colIdx);
      return res && { model: res.model, row: table.rowIdx, col: res.focusCol };
    },
    "table:alignLeft": (m) => ({
      model: setTableColumnAlignment(m, table.colIdx, "left"),
      row: table.rowIdx,
      col: table.colIdx,
    }),
    "table:alignCenter": (m) => ({
      model: setTableColumnAlignment(m, table.colIdx, "center"),
      row: table.rowIdx,
      col: table.colIdx,
    }),
    "table:alignRight": (m) => ({
      model: setTableColumnAlignment(m, table.colIdx, "right"),
      row: table.rowIdx,
      col: table.colIdx,
    }),
  };

  const fn = transforms[action];
  if (!fn) return false;

  return applyTableTransform(view, range, table.raw, (model) => {
    const res = fn(model);
    if (!res) return null;
    return {
      model: res.model,
      focus: !table.rawMode
        ? { row: res.row, col: res.col, caret: "end" }
        : null,
    };
  });
}

export function executeSemanticContextAction(view, context, action) {
  const doc = view.state.doc;

  if (action === "link:unlink" && context.link) {
    const { from, to, label } = context.link;
    view.dispatch({
      changes: { from, to, insert: label },
      selection: { anchor: from, head: from + label.length },
      scrollIntoView: true,
    });
    view.focus();
    return true;
  }

  if (action === "codeBlock:editHeader" && context.codeBlock) {
    view.dispatch({
      selection: { anchor: context.codeBlock.headerPos },
      scrollIntoView: true,
    });
    view.focus();
    return true;
  }

  if (action === "codeBlock:delete" && context.codeBlock) {
    deleteBlockRange(view, context.codeBlock.from, context.codeBlock.to);
    return true;
  }

  if (action === "callout:editHeader" && context.callout) {
    view.dispatch({
      selection: { anchor: context.callout.headerLineTo },
      scrollIntoView: true,
    });
    view.focus();
    return true;
  }

  if (action.startsWith("callout:fold:") && context.callout) {
    const nextFold = action.slice("callout:fold:".length);
    const suffix = nextFold === "open" ? "+" : nextFold === "collapsed" ? "-" : "";
    const lineText = doc.sliceString(
      context.callout.headerLineFrom,
      context.callout.headerLineTo,
    );
    const nextLine = lineText.replace(
      /^([ \t]*>[ \t]*\\?\[![a-z][a-z0-9_-]*\])[+-]?/i,
      `$1${suffix}`,
    );
    view.dispatch({
      changes: {
        from: context.callout.headerLineFrom,
        to: context.callout.headerLineTo,
        insert: nextLine,
      },
      scrollIntoView: true,
    });
    view.focus();
    return true;
  }

  if (action === "callout:toQuote" && context.callout) {
    const lineText = doc.sliceString(
      context.callout.headerLineFrom,
      context.callout.headerLineTo,
    );
    const nextLine = lineText.replace(
      /^([ \t]*>[ \t]*)\\?\[![a-z][a-z0-9_-]*\][+-]?[ \t]*/i,
      "$1",
    );
    view.dispatch({
      changes: {
        from: context.callout.headerLineFrom,
        to: context.callout.headerLineTo,
        insert: nextLine,
      },
      scrollIntoView: true,
    });
    view.focus();
    return true;
  }

  if (action.startsWith("image:align:") && context.image?.isWiki) {
    const nextAlign = action.slice("image:align:".length);
    const rawText = doc.sliceString(context.image.from, context.image.to);
    const nextText = buildWikilinkImageText(
      rawText,
      nextAlign === "none" ? "" : nextAlign,
    );
    if (!nextText) return false;
    view.dispatch({
      changes: { from: context.image.from, to: context.image.to, insert: nextText },
      scrollIntoView: true,
    });
    view.focus();
    return true;
  }

  if (action === "image:editSource" && context.image) {
    view.dispatch({
      selection: { anchor: context.image.from },
      scrollIntoView: true,
    });
    view.focus();
    return true;
  }

  if (action === "image:delete" && context.image) {
    if (context.image.isStandalone) {
      deleteBlockRange(view, context.image.from, context.image.to);
    } else {
      view.dispatch({
        changes: { from: context.image.from, to: context.image.to, insert: "" },
        selection: { anchor: context.image.from },
      });
      view.focus();
    }
    return true;
  }

  if (action === "math:editSource" && context.math) {
    view.dispatch({
      selection: { anchor: context.math.from },
      scrollIntoView: true,
    });
    view.focus();
    return true;
  }

  if (action === "math:toggleDisplay" && context.math && !context.math.isEnv) {
    const { from, to, source, display } = context.math;
    const replacement = display
      ? `$${source.replace(/\s*\n\s*/g, " ")}$`
      : `$$\n${source}\n$$`;
    view.dispatch({
      changes: { from, to, insert: replacement },
      selection: { anchor: from + replacement.length },
      scrollIntoView: true,
    });
    view.focus();
    return true;
  }

  if (action === "task:toggle" && context.task) {
    const { markerFrom, markerTo, checked } = context.task;
    view.dispatch({
      changes: {
        from: markerFrom,
        to: markerTo,
        insert: checked ? "[ ]" : "[x]",
      },
      scrollIntoView: true,
    });
    view.focus();
    return true;
  }

  return false;
}
