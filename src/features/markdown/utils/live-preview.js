import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { Decoration, EditorView, ViewPlugin } from "@codemirror/view";
import {
  livePreviewRefreshEffect,
  renderLiveMathSvg,
} from "./live-preview-async";
import {
  createBlockPreviewField,
  decorateFencedCode,
  decorateLinkNode,
  decorateListMark,
  isTableInSourceMode,
  resolveClickedLinkHref,
} from "./live-preview-blocks";
import { appendInlineExtensionDecorations } from "./live-preview-inline";
import {
  createBlockLayoutField,
  createBlockLayoutMeasurePlugin,
} from "./live-preview-layout";
import {
  createTableEntryKeymap,
  tableSourceEditEffect,
  tableSourceEditField,
} from "./live-preview-table-widget";
import {
  collectAbbreviations,
  collectAlertLines,
  collectInlineMathSpans,
  collectLinkReferences,
  collectMathBlocks,
  collectStandaloneImages,
  parseImageSyntax,
  selectionOverlapsLine,
  selectionOverlapsRange,
} from "./live-preview-scanners";
import {
  AlertHeaderWidget,
  ImageCaptionWidget,
  InlineImageWidget,
  SAFE_LINK_RE,
} from "./live-preview-widgets";

const HEADING_ATTRS_RE = /[ \t]+\{([#.a-zA-Z][^{}|\r\n]*)\}[ \t]*$/;
const INLINE_NODE_MARKS = {
  StrongEmphasis: ["cm-md-strong", "EmphasisMark"],
  Emphasis: ["cm-md-em", "EmphasisMark"],
  Strikethrough: ["cm-md-strike", "StrikethroughMark"],
};

function buildDecorations(
  view,
  { resolveResource, translateTitle, scheduleRefresh } = {},
) {
  const { state } = view;
  const doc = state.doc;
  const decos = [];
  const codeRanges = [];
  const codeBlockLines = new Set();
  const collapsedTableLines = new Set();
  const quoteLines = new Set();
  const replacedSpans = [];
  const headingLines = new Set();

  const canReplace = (from, to) => {
    if (from >= to) return false;
    if (doc.lineAt(from).number !== doc.lineAt(to).number) return false;
    return !replacedSpans.some(([a, b]) => from < b && to > a);
  };

  const addReplace = (from, to, spec = {}) => {
    if (!canReplace(from, to)) return;
    replacedSpans.push([from, to]);
    decos.push(Decoration.replace(spec).range(from, to));
  };

  const alertLines = collectAlertLines(doc, view.visibleRanges, translateTitle);
  const { refs: linkRefs, defLines: linkRefDefLines } =
    collectLinkReferences(doc);
  const { abbrs, defLines: abbrDefLines } = collectAbbreviations(doc);
  const { blocks: mathBlocks, mathLines } = collectMathBlocks(doc);
  const standaloneImages = collectStandaloneImages(
    doc,
    mathLines,
    resolveResource,
  );

  const isOpaqueInlineLine = (pos) => {
    const line = doc.lineAt(pos);
    return (
      standaloneImages.has(line.number) ||
      (Boolean(alertLines.get(line.number)?.header) &&
        !selectionOverlapsLine(state, line.from))
    );
  };

  const maxVisibleTo = view.visibleRanges.reduce(
    (max, range) => Math.max(max, range.to),
    0,
  );
  const tree =
    ensureSyntaxTree(state, maxVisibleTo || doc.length, 40) ??
    syntaxTree(state);

  const { byLine: inlineMathByLine, all: allInlineMath } =
    collectInlineMathSpans(doc, view.visibleRanges, tree, mathLines);
  const insideInlineMath = (start, end) =>
    allInlineMath.some((m) => start < m.end && end > m.start);

  for (const { from, to } of view.visibleRanges) {
    tree.iterate({
      from,
      to,
      enter(node) {
        const { name, from: nodeFrom, to: nodeTo } = node;

        if (name === "Table") {
          const startLine = doc.lineAt(nodeFrom);
          const endLine = doc.lineAt(nodeTo);
          if (!isTableInSourceMode(state, startLine.from, endLine.to)) {
            for (let n = startLine.number; n <= endLine.number; n++) {
              collapsedTableLines.add(n);
            }
            return false;
          }
          for (let n = startLine.number; n <= endLine.number; n++) {
            decos.push(
              Decoration.line({ class: "cm-md-table-source" }).range(
                doc.line(n).from,
              ),
            );
          }
          return false;
        }

        if (name === "FencedCode" || name === "CodeBlock") {
          decorateFencedCode({
            state,
            doc,
            nodeFrom,
            nodeTo,
            decos,
            codeRanges,
            codeBlockLines,
            addReplace,
            scheduleRefresh,
          });
          return false;
        }

        if (name === "InlineCode") {
          codeRanges.push([nodeFrom, nodeTo]);
          if (!isOpaqueInlineLine(nodeFrom)) {
            const active = selectionOverlapsRange(state, nodeFrom, nodeTo);
            decos.push(
              Decoration.mark({
                class: active
                  ? "cm-md-inline-code cm-md-inline-code-source"
                  : "cm-md-inline-code",
              }).range(nodeFrom, nodeTo),
            );
            if (!active) {
              for (
                let child = node.node.firstChild;
                child;
                child = child.nextSibling
              ) {
                if (child.name === "CodeMark") addReplace(child.from, child.to);
              }
            }
          }
          return false;
        }

        if (name.startsWith("ATXHeading")) {
          const level = Number(name.slice("ATXHeading".length)) || 1;
          const line = doc.lineAt(nodeFrom);
          headingLines.add(line.number);
          decos.push(
            Decoration.line({
              class: `cm-md-heading cm-md-h${level}`,
            }).range(line.from),
          );
          const headerMark = node.node.getChild("HeaderMark");
          const attrsMatch = HEADING_ATTRS_RE.exec(line.text);
          const markEnd = headerMark
            ? headerMark.to +
              (doc.sliceString(headerMark.to, headerMark.to + 1) === " "
                ? 1
                : 0)
            : 0;
          if (!selectionOverlapsLine(state, nodeFrom)) {
            if (headerMark) addReplace(headerMark.from, markEnd);
            if (attrsMatch) addReplace(line.from + attrsMatch.index, line.to);
          } else {
            if (headerMark) {
              decos.push(
                Decoration.mark({ class: "cm-md-heading-mark" }).range(
                  headerMark.from,
                  markEnd,
                ),
              );
            }
            if (attrsMatch) {
              decos.push(
                Decoration.mark({ class: "cm-md-meta-muted" }).range(
                  line.from + attrsMatch.index,
                  line.to,
                ),
              );
            }
          }
          return;
        }

        if (name === "Blockquote") {
          const startLine = doc.lineAt(nodeFrom).number;
          const endLine = doc.lineAt(nodeTo).number;
          for (let n = startLine; n <= endLine; n++) {
            if (quoteLines.has(n)) continue;
            quoteLines.add(n);
            const line = doc.line(n);
            const alert = alertLines.get(n);
            const cls = alert
              ? `cm-md-alert cm-md-alert-${alert.tone}`
              : "cm-md-quote";
            decos.push(Decoration.line({ class: cls }).range(line.from));
            if (alert?.header && !selectionOverlapsLine(state, line.from)) {
              addReplace(line.from, line.to, {
                widget: new AlertHeaderWidget(alert.header),
              });
            }
          }
          return;
        }

        if (name === "QuoteMark") {
          const lineNo = doc.lineAt(nodeFrom).number;
          if (alertLines.get(lineNo)?.header) return;
          if (!selectionOverlapsLine(state, nodeFrom)) {
            const hasSpace = doc.sliceString(nodeTo, nodeTo + 1) === " ";
            addReplace(nodeFrom, nodeTo + (hasSpace ? 1 : 0));
          }
          return;
        }

        if (name === "Escape") {
          if (
            !isOpaqueInlineLine(nodeFrom) &&
            !insideInlineMath(nodeFrom, nodeTo) &&
            !mathLines.has(doc.lineAt(nodeFrom).number) &&
            !selectionOverlapsRange(state, nodeFrom, nodeTo) &&
            nodeTo - nodeFrom === 2
          ) {
            addReplace(nodeFrom, nodeFrom + 1);
          }
          return false;
        }

        if (Object.hasOwn(INLINE_NODE_MARKS, name)) {
          if (
            isOpaqueInlineLine(nodeFrom) ||
            insideInlineMath(nodeFrom, nodeTo) ||
            mathLines.has(doc.lineAt(nodeFrom).number)
          ) {
            return false;
          }
          const [cls, markName] = INLINE_NODE_MARKS[name];
          decos.push(Decoration.mark({ class: cls }).range(nodeFrom, nodeTo));
          if (!selectionOverlapsRange(state, nodeFrom, nodeTo)) {
            for (
              let child = node.node.firstChild;
              child;
              child = child.nextSibling
            ) {
              if (child.name === markName) addReplace(child.from, child.to);
            }
          }
          return;
        }

        if (name === "Image") {
          if (isOpaqueInlineLine(nodeFrom)) return false;
          const raw = doc.sliceString(nodeFrom, nodeTo);
          if (raw.startsWith("![[")) return false;
          const line = doc.lineAt(nodeFrom);
          if (
            !selectionOverlapsRange(state, nodeFrom, nodeTo) &&
            line.number === doc.lineAt(nodeTo).number
          ) {
            const parsed = parseImageSyntax(raw);
            if (parsed) {
              const resolved = resolveResource?.(parsed.url) || parsed.url;
              addReplace(nodeFrom, nodeTo, {
                widget: new InlineImageWidget({
                  src: resolved,
                  alt: parsed.alt,
                  title: parsed.title,
                }),
              });
              return false;
            }
          }
          return;
        }

        if (name === "Autolink") {
          if (
            isOpaqueInlineLine(nodeFrom) ||
            insideInlineMath(nodeFrom, nodeTo)
          ) {
            return false;
          }
          const active = selectionOverlapsRange(state, nodeFrom, nodeTo);
          if (!active && nodeTo - nodeFrom > 2) {
            decos.push(
              Decoration.mark({ class: "cm-md-link" }).range(
                nodeFrom + 1,
                nodeTo - 1,
              ),
            );
            addReplace(nodeFrom, nodeFrom + 1);
            addReplace(nodeTo - 1, nodeTo);
          } else {
            decos.push(
              Decoration.mark({ class: "cm-md-link-source" }).range(
                nodeFrom,
                nodeTo,
              ),
            );
          }
          return false;
        }

        if (name === "URL") {
          const parentName = node.node.parent?.name;
          if (
            parentName === "Link" ||
            parentName === "Image" ||
            parentName === "Autolink" ||
            isOpaqueInlineLine(nodeFrom) ||
            insideInlineMath(nodeFrom, nodeTo)
          ) {
            return;
          }
          const href = doc.sliceString(nodeFrom, nodeTo).trim();
          if (SAFE_LINK_RE.test(href)) {
            decos.push(
              Decoration.mark({ class: "cm-md-link" }).range(nodeFrom, nodeTo),
            );
          }
          return false;
        }

        if (name === "Link") {
          if (
            isOpaqueInlineLine(nodeFrom) ||
            insideInlineMath(nodeFrom, nodeTo)
          ) {
            return false;
          }
          decorateLinkNode({
            state,
            doc,
            node,
            nodeFrom,
            nodeTo,
            linkRefs,
            decos,
            addReplace,
          });
          return;
        }

        if (name === "TaskMarker") return false;

        if (name === "ListMark") {
          decorateListMark({
            state,
            doc,
            node,
            nodeFrom,
            nodeTo,
            decos,
            addReplace,
          });
          return false;
        }

        if (name === "HorizontalRule") {
          if (!selectionOverlapsLine(state, nodeFrom)) {
            const line = doc.lineAt(nodeFrom);
            decos.push(
              Decoration.line({ class: "cm-md-hr-line" }).range(line.from),
            );
            addReplace(nodeFrom, nodeTo);
          }
          return false;
        }
      },
    });
  }

  const insideCode = (start, end) =>
    codeRanges.some(([a, b]) => start < b && end > a);

  const collapsedMathLines = new Set();
  for (const block of mathBlocks) {
    if (!block.body) continue;
    const svg = renderLiveMathSvg(block.body, true, scheduleRefresh);
    if (svg && !selectionOverlapsRange(state, block.from, block.to)) {
      for (let n = block.startLineNo; n <= block.endLineNo; n++) {
        collapsedMathLines.add(n);
      }
    }
  }
  for (const { from, to } of view.visibleRanges) {
    const startLineNo = doc.lineAt(from).number;
    const endLineNo = doc.lineAt(to).number;
    for (let lineNo = startLineNo; lineNo <= endLineNo; lineNo++) {
      const kind = mathLines.get(lineNo);
      if (kind && !collapsedMathLines.has(lineNo)) {
        const line = doc.line(lineNo);
        decos.push(
          Decoration.line({ class: "cm-md-math-block" }).range(line.from),
        );
        if (kind === "fence" && !selectionOverlapsLine(state, line.from)) {
          decos.push(
            Decoration.mark({ class: "cm-md-math-fence" }).range(
              line.from,
              line.to,
            ),
          );
        }
        continue;
      }
      const img = standaloneImages.get(lineNo);
      if (!img || codeBlockLines.has(lineNo) || collapsedTableLines.has(lineNo)) {
        continue;
      }
      const line = doc.line(lineNo);
      if (selectionOverlapsLine(state, line.from)) {
        decos.push(
          Decoration.line({
            class: "cm-md-image-line cm-md-image-source",
          }).range(line.from),
        );
      } else {
        const classes = ["cm-md-image-line"];
        if (img.align) classes.push(`cm-md-align-${img.align}`);
        decos.push(
          Decoration.line({ class: classes.join(" ") }).range(line.from),
        );
        addReplace(line.from, line.to, {
          widget: new ImageCaptionWidget({
            caption: img.caption,
            src: img.src,
            width: img.width,
          }),
        });
      }
    }
  }

  appendInlineExtensionDecorations({
    view,
    state,
    doc,
    decos,
    alertLines,
    mathLines,
    inlineMathByLine,
    codeBlockLines,
    collapsedTableLines,
    standaloneImageLines: standaloneImages,
    headingLines,
    linkRefDefLines,
    abbrs,
    abbrDefLines,
    insideCode,
    selectionOverlapsRange,
    selectionOverlapsLine,
    addReplace,
    resolveResource,
    scheduleRefresh,
  });

  return Decoration.set(decos, true);
}

export function createLivePreviewExtension({
  resolveResource,
  translateTitle,
  onTableContextMenu,
  tableLabels,
} = {}) {
  const plugin = ViewPlugin.fromClass(
    class {
      constructor(view) {
        this.view = view;
        this.refreshFrame = null;
        this.scheduleRefresh = () => {
          if (this.refreshFrame != null) return;
          this.refreshFrame = requestAnimationFrame(() => {
            this.refreshFrame = null;
            this.view.dispatch({ effects: livePreviewRefreshEffect.of(null) });
          });
        };
        this.options = {
          resolveResource,
          translateTitle,
          scheduleRefresh: this.scheduleRefresh,
        };
        this.decorations = buildDecorations(view, this.options);
      }
      update(update) {
        if (
          update.docChanged ||
          update.selectionSet ||
          update.viewportChanged ||
          update.focusChanged ||
          update.transactions.some((tr) =>
            tr.effects.some(
              (e) =>
                e.is(livePreviewRefreshEffect) || e.is(tableSourceEditEffect),
            ),
          ) ||
          syntaxTree(update.state) !== syntaxTree(update.startState)
        ) {
          this.decorations = buildDecorations(update.view, this.options);
        }
      }
      destroy() {
        if (this.refreshFrame != null) {
          cancelAnimationFrame(this.refreshFrame);
          this.refreshFrame = null;
        }
      }
    },
    { decorations: (instance) => instance.decorations },
  );

  const linkClick = EditorView.domEventHandlers({
    mousedown(event, view) {
      if (!event.ctrlKey && !event.metaKey) return false;
      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
      if (pos == null) return false;
      const href = resolveClickedLinkHref(view.state, pos);
      if (!SAFE_LINK_RE.test(href)) return false;
      event.preventDefault();
      window.open(href, "_blank", "noopener,noreferrer");
      return true;
    },
  });

  const blockLayoutField = createBlockLayoutField();
  return [
    tableSourceEditField,
    blockLayoutField,
    createBlockPreviewField(resolveResource, blockLayoutField, {
      onTableContextMenu,
      tableLabels,
    }),
    createBlockLayoutMeasurePlugin(blockLayoutField),
    createTableEntryKeymap(),
    plugin,
    linkClick,
  ];
}
