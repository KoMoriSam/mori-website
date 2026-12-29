import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { StateField } from "@codemirror/state";
import { Decoration, EditorView } from "@codemirror/view";
import { parseCodeFenceInfo } from "../plugins/markdown-it-code";
import { TASK_STATUSES } from "../plugins/markdown-it-task-status";
import {
  highlightCodeSpans,
  livePreviewRefreshEffect,
  renderLiveMathSvg,
} from "./live-preview-async";
import {
  blockLayoutMetricsEffect,
  resolveBlockLayout,
} from "./live-preview-layout";
import {
  collectLinkReferences,
  collectMathBlocks,
  collectStandaloneImages,
  selectionOverlapsLine,
  selectionOverlapsRange,
  stripAngleBrackets,
} from "./live-preview-scanners";
import {
  BlockSpacerWidget,
  ImageBlockWidget,
  MathWidget,
} from "./live-preview-block-widgets";
import {
  tableFocusEffect,
  tableSourceEditEffect,
  tableSourceEditField,
  TableWidget,
} from "./live-preview-table-widget";
import {
  bulletWidgets,
  CodeFenceHeaderWidget,
  TaskStatusWidget,
  TextLabelWidget,
} from "./live-preview-widgets";

const TASK_AFTER_MARK_RE = /^[ \t]+\[([^\]])\](?=[ \t])/;
const ROMAN_NUMERALS = [
  [1000, "m"], [900, "cm"], [500, "d"], [400, "cd"],
  [100, "c"], [90, "xc"], [50, "l"], [40, "xl"],
  [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"],
];

function toLowerAlpha(num) {
  let n = Math.max(1, num);
  let out = "";
  while (n > 0) {
    n -= 1;
    out = String.fromCharCode(97 + (n % 26)) + out;
    n = Math.floor(n / 26);
  }
  return out;
}

function toLowerRoman(num) {
  if (num < 1 || num >= 4000) return String(num);
  let n = num;
  let out = "";
  for (const [val, sym] of ROMAN_NUMERALS) {
    while (n >= val) {
      out += sym;
      n -= val;
    }
  }
  return out;
}

export function isTableInSourceMode(state, startFrom, endTo) {
  const sourceEdit = state.field(tableSourceEditField, false);
  if (
    sourceEdit &&
    sourceEdit.from <= endTo &&
    sourceEdit.to >= startFrom
  ) {
    return true;
  }
  return state.selection.ranges.some(
    (range) =>
      !range.empty &&
      range.from <= endTo &&
      range.to >= startFrom &&
      (range.from < startFrom || range.to > endTo),
  );
}

function buildBlockDecorations(
  state,
  resolveResource,
  layoutMetrics,
  tableOptions = {},
) {
  const decos = [];
  const doc = state.doc;
  const tree = ensureSyntaxTree(state, doc.length, 40) ?? syntaxTree(state);
  tree.iterate({
    enter(node) {
      if (node.name !== "Table") return;
      const startLine = doc.lineAt(node.from);
      const endLine = doc.lineAt(node.to);
      const raw = doc.sliceString(startLine.from, endLine.to);
      const blockKey = `table:${raw}`;
      const lineCount = endLine.number - startLine.number + 1;
      const { targetHeight, spacerDiff } = resolveBlockLayout(
        blockKey,
        raw,
        "table",
        lineCount,
        layoutMetrics,
      );
      if (isTableInSourceMode(state, startLine.from, endLine.to)) {
        if (spacerDiff >= 1) {
          decos.push(
            Decoration.widget({
              widget: new BlockSpacerWidget(spacerDiff, endLine.to),
              block: true,
              side: 1,
            }).range(endLine.to),
          );
        }
        return false;
      }
      decos.push(
        Decoration.replace({
          widget: new TableWidget({
            raw,
            from: startLine.from,
            to: endLine.to,
            blockKey,
            lockedHeight: targetHeight,
            readOnly: state.readOnly,
            onContextMenu: tableOptions.onTableContextMenu,
            labels: tableOptions.tableLabels,
          }),
          block: true,
        }).range(startLine.from, endLine.to),
      );
      return false;
    },
  });

  const { blocks, mathLines } = collectMathBlocks(doc);
  for (const block of blocks) {
    if (!block.body) continue;
    const raw = doc.sliceString(block.from, block.to);
    const blockKey = `math:${raw}`;
    const sourceLines = block.endLineNo - block.startLineNo + 1;
    const { targetHeight, spacerDiff } = resolveBlockLayout(
      blockKey,
      raw,
      "math",
      sourceLines,
      layoutMetrics,
    );
    if (selectionOverlapsRange(state, block.from, block.to)) {
      if (spacerDiff >= 1) {
        const topDiff = Math.floor(spacerDiff / 2);
        const bottomDiff = spacerDiff - topDiff;
        if (topDiff >= 1) {
          decos.push(
            Decoration.widget({
              widget: new BlockSpacerWidget(topDiff, block.from),
              block: true,
              side: -1,
            }).range(block.from),
          );
        }
        if (bottomDiff >= 1) {
          decos.push(
            Decoration.widget({
              widget: new BlockSpacerWidget(bottomDiff, block.to),
              block: true,
              side: 1,
            }).range(block.to),
          );
        }
      }
      continue;
    }
    const svg = renderLiveMathSvg(block.body, true);
    if (!svg) continue;
    const bodyPos =
      !block.isEnv && block.endLineNo > block.startLineNo + 1
        ? doc.line(block.startLineNo + 1).from
        : block.from;
    decos.push(
      Decoration.replace({
        widget: new MathWidget(
          svg,
          true,
          bodyPos,
          sourceLines,
          blockKey,
          targetHeight,
        ),
        block: true,
      }).range(block.from, block.to),
    );
  }

  const standaloneImages = collectStandaloneImages(
    doc,
    mathLines,
    resolveResource,
  );
  for (const [lineNo, img] of standaloneImages) {
    const line = doc.line(lineNo);
    decos.push(
      Decoration.widget({
        widget: new ImageBlockWidget({ ...img, pos: line.from }),
        block: true,
        side: -1,
      }).range(line.from),
    );
  }

  return Decoration.set(decos, true);
}

export function createBlockPreviewField(
  resolveResource,
  blockLayoutField,
  tableOptions = {},
) {
  return StateField.define({
    create(state) {
      return buildBlockDecorations(
        state,
        resolveResource,
        state.field(blockLayoutField),
        tableOptions,
      );
    },
    update(value, tr) {
      if (
        tr.docChanged ||
        tr.selection ||
        tr.reconfigured ||
        tr.effects.some(
          (e) =>
            e.is(livePreviewRefreshEffect) ||
            e.is(blockLayoutMetricsEffect) ||
            e.is(tableSourceEditEffect) ||
            e.is(tableFocusEffect),
        ) ||
        syntaxTree(tr.state) !== syntaxTree(tr.startState)
      ) {
        return buildBlockDecorations(
          tr.state,
          resolveResource,
          tr.state.field(blockLayoutField),
          tableOptions,
        );
      }
      return value;
    },
    provide: (field) => EditorView.decorations.from(field),
  });
}

export function decorateFencedCode({
  state,
  doc,
  nodeFrom,
  nodeTo,
  decos,
  codeRanges,
  codeBlockLines,
  addReplace,
  scheduleRefresh,
}) {
  codeRanges.push([nodeFrom, nodeTo]);
  const startLine = doc.lineAt(nodeFrom).number;
  const endLine = doc.lineAt(nodeTo).number;
  const firstLine = doc.line(startLine);
  const fenceMatch = /^(`{3,}|~{3,})[ \t]*(.*)$/.exec(firstLine.text.trim());
  const fenceInfo = fenceMatch ? parseCodeFenceInfo(fenceMatch[2]) : null;
  const hasClosingFence =
    endLine > startLine &&
    /^(`{3,}|~{3,})\s*$/.test(doc.line(endLine).text.trim());

  for (let n = startLine; n <= endLine; n++) {
    codeBlockLines.add(n);
    const line = doc.line(n);
    const classes = ["cm-md-codeblock"];
    if (n === startLine) {
      classes.push("cm-md-codeblock-start");
      if (fenceInfo && !selectionOverlapsLine(state, line.from)) {
        classes.push("cm-md-codeblock-header");
        addReplace(line.from, line.to, {
          widget: new CodeFenceHeaderWidget(
            fenceInfo.language,
            fenceInfo.title,
          ),
        });
      }
    } else if (n === endLine) {
      classes.push("cm-md-codeblock-end");
      if (hasClosingFence && !selectionOverlapsLine(state, line.from)) {
        decos.push(
          Decoration.mark({ class: "cm-md-code-fence-muted" }).range(
            line.from,
            line.to,
          ),
        );
      }
    }
    decos.push(Decoration.line({ class: classes.join(" ") }).range(line.from));
  }

  if (fenceInfo?.language && endLine > startLine) {
    const bodyStartLine = startLine + 1;
    const bodyEndLine = hasClosingFence ? endLine - 1 : endLine;
    if (bodyEndLine >= bodyStartLine) {
      const bodyFrom = doc.line(bodyStartLine).from;
      const bodyTo = doc.line(bodyEndLine).to;
      const spans = highlightCodeSpans(
        doc.sliceString(bodyFrom, bodyTo),
        fenceInfo.language,
        scheduleRefresh,
      );
      if (spans) {
        for (const span of spans) {
          decos.push(
            Decoration.mark({ class: span.cls }).range(
              bodyFrom + span.from,
              bodyFrom + span.to,
            ),
          );
        }
      }
    }
  }
}

function getListDepth(syntaxNode, targetName) {
  let depth = 0;
  for (let cur = syntaxNode.parent; cur; cur = cur.parent) {
    if (cur.name === targetName) depth++;
  }
  return depth;
}

function getOrderedListLabel(syntaxNode, doc) {
  const listItem = syntaxNode.parent;
  const orderedList = listItem?.parent;
  if (!orderedList || orderedList.name !== "OrderedList") return null;

  let index = 0;
  let startNumber = 1;
  let sawFirst = false;
  for (let child = orderedList.firstChild; child; child = child.nextSibling) {
    if (child.name !== "ListItem") continue;
    if (!sawFirst) {
      sawFirst = true;
      const firstMark = child.getChild("ListMark");
      if (firstMark) {
        const parsed = Number.parseInt(
          doc.sliceString(firstMark.from, firstMark.to),
          10,
        );
        if (Number.isFinite(parsed) && parsed > 0) startNumber = parsed;
      }
    }
    if (child.from === listItem.from) break;
    index++;
  }

  const ordinal = startNumber + index;
  const olDepth = getListDepth(syntaxNode, "OrderedList");
  if (olDepth === 2) return `${toLowerAlpha(ordinal)}.`;
  if (olDepth >= 3) return `${toLowerRoman(ordinal)}.`;
  return `${ordinal}.`;
}

export function decorateListMark({
  state,
  doc,
  node,
  nodeFrom,
  nodeTo,
  decos,
  addReplace,
}) {
  const line = doc.lineAt(nodeFrom);
  const afterMark = doc.sliceString(nodeTo, line.to);
  const taskMatch = TASK_AFTER_MARK_RE.exec(afterMark);
  const marker = taskMatch?.[1];
  const taskStatus =
    marker && Object.hasOwn(TASK_STATUSES, marker)
      ? TASK_STATUSES[marker]
      : null;

  if (taskStatus) {
    const markerFrom = nodeTo + taskMatch[0].length - 3;
    const markerTo = nodeTo + taskMatch[0].length;
    if (!selectionOverlapsRange(state, nodeFrom, markerTo)) {
      addReplace(nodeFrom, markerFrom);
      addReplace(markerFrom, markerTo, {
        widget: new TaskStatusWidget(marker, taskStatus, markerFrom, markerTo),
      });
    }
    if (markerTo < line.to) {
      if (marker === "x" || marker === "X") {
        decos.push(
          Decoration.mark({ class: "cm-md-task-done" }).range(
            markerTo,
            line.to,
          ),
        );
      } else if (marker === "-") {
        decos.push(
          Decoration.mark({ class: "cm-md-task-cancelled" }).range(
            markerTo,
            line.to,
          ),
        );
      }
    }
    return;
  }

  const markText = doc.sliceString(nodeFrom, nodeTo);
  if (["-", "*", "+"].includes(markText)) {
    if (!selectionOverlapsRange(state, nodeFrom, nodeTo)) {
      const ulDepth = getListDepth(node.node, "BulletList");
      const style =
        ulDepth >= 3 ? "square" : ulDepth === 2 ? "circle" : "disc";
      addReplace(nodeFrom, nodeTo, { widget: bulletWidgets[style] });
    } else {
      decos.push(
        Decoration.mark({ class: "cm-md-list-mark" }).range(nodeFrom, nodeTo),
      );
    }
    return;
  }

  const orderedLabel = getOrderedListLabel(node.node, doc);
  if (orderedLabel && !selectionOverlapsRange(state, nodeFrom, nodeTo)) {
    addReplace(nodeFrom, nodeTo, {
      widget: new TextLabelWidget(orderedLabel, "cm-md-ordered-mark"),
    });
  } else {
    decos.push(
      Decoration.mark({ class: "cm-md-list-mark" }).range(nodeFrom, nodeTo),
    );
  }
}

export function decorateLinkNode({
  state,
  doc,
  node,
  nodeFrom,
  nodeTo,
  linkRefs,
  decos,
  addReplace,
}) {
  const urlNode = node.node.getChild("URL");
  const labelNode = node.node.getChild("LinkLabel");
  const marks = [];
  for (let child = node.node.firstChild; child; child = child.nextSibling) {
    if (child.name === "LinkMark") marks.push(child);
  }
  const openBracket = marks[0];
  const closeBracket = marks[1];
  const isInlineLink =
    Boolean(urlNode && openBracket && closeBracket) &&
    doc.sliceString(closeBracket.to, closeBracket.to + 1) === "(";
  const refKey =
    !isInlineLink && labelNode && openBracket && closeBracket
      ? doc
          .sliceString(labelNode.from + 1, labelNode.to - 1)
          .trim()
          .toLowerCase()
      : "";
  const refEntry = refKey ? linkRefs.get(refKey) : null;
  if (!isInlineLink && !refEntry) return;

  const active = selectionOverlapsRange(state, nodeFrom, nodeTo);
  const titleNode = isInlineLink ? node.node.getChild("LinkTitle") : null;
  const titleText = titleNode
    ? doc
        .sliceString(titleNode.from, titleNode.to)
        .slice(1, -1)
        .replace(/\\([\\"'])/gu, "$1")
    : refEntry?.title || "";

  if (!active && openBracket.to < closeBracket.from) {
    decos.push(
      Decoration.mark({
        class: "cm-md-link",
        ...(titleText && { attributes: { title: titleText } }),
      }).range(openBracket.to, closeBracket.from),
    );
    addReplace(openBracket.from, openBracket.to);
    addReplace(closeBracket.from, nodeTo);
  } else {
    decos.push(
      Decoration.mark({ class: "cm-md-link-source" }).range(nodeFrom, nodeTo),
    );
  }
}

export function resolveClickedLinkHref(state, pos) {
  const doc = state.doc;
  let node = syntaxTree(state).resolveInner(pos, 0);
  while (
    node &&
    node.name !== "Link" &&
    node.name !== "Autolink" &&
    node.name !== "URL"
  ) {
    node = node.parent;
  }
  if (!node) return "";

  if (node.name === "URL") return doc.sliceString(node.from, node.to).trim();
  if (node.name === "Autolink") {
    return stripAngleBrackets(doc.sliceString(node.from, node.to).trim());
  }
  const urlNode = node.getChild("URL");
  if (urlNode) {
    return stripAngleBrackets(doc.sliceString(urlNode.from, urlNode.to).trim());
  }
  const labelNode = node.getChild("LinkLabel");
  if (!labelNode) return "";
  const key = doc
    .sliceString(labelNode.from + 1, labelNode.to - 1)
    .trim()
    .toLowerCase();
  return collectLinkReferences(doc).refs.get(key)?.url || "";
}
