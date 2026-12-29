import { syntaxTree } from "@codemirror/language";
import { StateEffect, StateField } from "@codemirror/state";
import { ViewPlugin } from "@codemirror/view";
import { livePreviewRefreshEffect } from "./live-preview-async";
import {
  collectMathBlocks,
  selectionOverlapsRange,
} from "./live-preview-scanners";
import { tableSourceEditField } from "./live-preview-table-widget";

const MAX_HEIGHT_CACHE = 128;
const MEASURE_KEY = "md-live-preview-block-layout";
const DEFAULT_METRICS = {
  contentWidth: 0,
  lineHeight: 28,
  monoAsciiWidth: 8.4,
  monoCjkWidth: 14,
  mathAsciiWidth: 8.5,
  mathCjkWidth: 16,
  heights: new Map(),
};

let measureCtx = null;

export const blockLayoutMetricsEffect = StateEffect.define();

function getCanvasContext() {
  if (measureCtx !== null) return measureCtx;
  const canvas = document.createElement("canvas");
  measureCtx = canvas.getContext("2d") || false;
  return measureCtx;
}

function measureFontWidths(font, fallbackAscii, fallbackCjk) {
  const ctx = getCanvasContext();
  if (!ctx) return { ascii: fallbackAscii, cjk: fallbackCjk };
  ctx.font = font;
  const ascii = ctx.measureText("0123456789").width / 10;
  const cjk = ctx.measureText("测试中文").width / 4;
  return {
    ascii: ascii > 0 ? ascii : fallbackAscii,
    cjk: cjk > 0 ? cjk : fallbackCjk,
  };
}

function setCachedHeight(map, key, patch) {
  const prev = map.get(key);
  const next = { ...prev, ...patch };
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= MAX_HEIGHT_CACHE) {
    map.delete(map.keys().next().value);
  }
  map.set(key, next);
}

export function createBlockLayoutField() {
  return StateField.define({
    create() {
      return DEFAULT_METRICS;
    },
    update(value, tr) {
      let next = value;
      for (const effect of tr.effects) {
        if (!effect.is(blockLayoutMetricsEffect)) continue;
        const payload = effect.value;
        const geometryReset =
          Math.abs(payload.contentWidth - next.contentWidth) >= 2 ||
          Math.abs(payload.lineHeight - next.lineHeight) >= 0.5;
        const heights = geometryReset ? new Map() : new Map(next.heights);
        for (const item of payload.heightUpdates) {
          setCachedHeight(heights, item.key, item.patch);
        }
        next = {
          contentWidth: payload.contentWidth,
          lineHeight: payload.lineHeight,
          monoAsciiWidth: payload.monoAsciiWidth,
          monoCjkWidth: payload.monoCjkWidth,
          mathAsciiWidth: payload.mathAsciiWidth,
          mathCjkWidth: payload.mathCjkWidth,
          heights,
        };
      }
      return next;
    },
  });
}

function estimateWrappedHeight(rawText, kind, metrics) {
  const lines = rawText.split("\n");
  const lineHeight = metrics.lineHeight || DEFAULT_METRICS.lineHeight;
  const usableWidth = metrics.contentWidth * 0.97;
  if (usableWidth <= 0) {
    return lines.length * lineHeight;
  }

  const asciiWidth =
    kind === "table" ? metrics.monoAsciiWidth : metrics.mathAsciiWidth;
  const cjkWidth =
    kind === "table" ? metrics.monoCjkWidth : metrics.mathCjkWidth;

  let visualLines = 0;
  for (const line of lines) {
    if (!line.length) {
      visualLines += 1;
      continue;
    }
    let width = 0;
    for (let i = 0; i < line.length; i++) {
      width += line.charCodeAt(i) > 0xff ? cjkWidth : asciiWidth;
    }
    visualLines += Math.max(1, Math.ceil(width / usableWidth));
  }
  return Math.round(visualLines * lineHeight);
}

export function resolveBlockLayout(
  blockKey,
  rawText,
  kind,
  fallbackLines,
  metrics,
) {
  const cached = metrics.heights.get(blockKey);
  if (metrics.contentWidth <= 0 && !cached) {
    return { editHeight: 0, previewHeight: 0, targetHeight: 0, spacerDiff: 0 };
  }
  const editHeight =
    cached?.editHeight ?? estimateWrappedHeight(rawText, kind, metrics);
  const previewHeight = cached?.previewHeight ?? 0;
  const minLineHeight = Math.round(
    fallbackLines * (metrics.lineHeight || DEFAULT_METRICS.lineHeight),
  );
  const targetHeight = Math.max(editHeight, previewHeight, minLineHeight);
  const spacerDiff =
    previewHeight > editHeight ? Math.round(previewHeight - editHeight) : 0;
  return { editHeight, previewHeight, targetHeight, spacerDiff };
}

function readEditorGeometry(view) {
  const contentStyle = getComputedStyle(view.contentDOM);
  const paddingInline =
    (parseFloat(contentStyle.paddingLeft) || 0) +
    (parseFloat(contentStyle.paddingRight) || 0);
  const contentWidth = Math.max(0, view.contentDOM.clientWidth - paddingInline);
  const baseFontSize = parseFloat(contentStyle.fontSize) || 16;
  const lineHeight =
    parseFloat(contentStyle.lineHeight) || view.defaultLineHeight || 28;

  const rootStyle = getComputedStyle(document.documentElement);
  const monoFamily =
    rootStyle.getPropertyValue("--font-mono").trim() || "monospace";
  const serifFamily =
    rootStyle.getPropertyValue("--font-serif").trim() || "serif";
  const mathFamily =
    contentStyle.getPropertyValue("--md-cm-math-font").trim() ||
    `"Latin Modern Math", "Editor Math", ${serifFamily}`;

  const monoSize = baseFontSize * 0.875;
  const mono = measureFontWidths(
    `${monoSize}px ${monoFamily}`,
    monoSize * 0.6,
    monoSize,
  );
  const math = measureFontWidths(
    `${baseFontSize}px ${mathFamily}`,
    baseFontSize * 0.55,
    baseFontSize,
  );

  return {
    contentWidth: Math.round(contentWidth),
    lineHeight,
    monoAsciiWidth: mono.ascii,
    monoCjkWidth: mono.cjk,
    mathAsciiWidth: math.ascii,
    mathCjkWidth: math.cjk,
  };
}

function collectActiveEditBlockHeights(view) {
  const updates = [];
  const { state } = view;
  const doc = state.doc;
  const seenTables = new Set();
  const tableSourceEdit = state.field(tableSourceEditField, false);

  for (const range of state.selection.ranges) {
    let node = syntaxTree(state).resolveInner(range.from, 0);
    while (node && node.name !== "Table") {
      node = node.parent;
    }
    if (!node) continue;
    const startLine = doc.lineAt(node.from);
    const endLine = doc.lineAt(node.to);
    const inSourceMode =
      tableSourceEdit &&
      tableSourceEdit.from <= endLine.to &&
      tableSourceEdit.to >= startLine.from;
    if (!inSourceMode || seenTables.has(startLine.from)) continue;
    seenTables.add(startLine.from);
    const raw = doc.sliceString(startLine.from, endLine.to);
    const editHeight = Math.round(
      view.lineBlockAt(endLine.to).bottom -
        view.lineBlockAt(startLine.from).top,
    );
    if (editHeight > 0) {
      updates.push({
        key: `table:${raw}`,
        patch: { editHeight },
      });
    }
  }

  const { blocks } = collectMathBlocks(doc);
  for (const block of blocks) {
    if (!block.body || !selectionOverlapsRange(state, block.from, block.to)) {
      continue;
    }
    const raw = doc.sliceString(block.from, block.to);
    const editHeight = Math.round(
      view.lineBlockAt(block.to).bottom - view.lineBlockAt(block.from).top,
    );
    if (editHeight > 0) {
      updates.push({
        key: `math:${raw}`,
        patch: { editHeight },
      });
    }
  }

  return updates;
}

function collectPreviewWidgetHeights(view) {
  const updates = [];
  const elements = view.contentDOM.querySelectorAll("[data-cm-block-key]");
  for (const el of elements) {
    const key = el.dataset.cmBlockKey;
    const contentEl = el.firstElementChild;
    if (!key || !contentEl) continue;
    const addRowEl =
      el.dataset.cmBlockKind === "table"
        ? el.querySelector(".cm-md-table-add-row")
        : null;
    const scrollbarHeight = Math.max(0, el.offsetHeight - el.clientHeight);
    const contentHeight = addRowEl
      ? addRowEl.getBoundingClientRect().bottom -
        contentEl.getBoundingClientRect().top
      : contentEl.getBoundingClientRect().height + scrollbarHeight;
    if (contentHeight > 0) {
      updates.push({
        key,
        patch: { previewHeight: Math.ceil(contentHeight) },
      });
    }
  }
  return updates;
}

export function createBlockLayoutMeasurePlugin(blockLayoutField) {
  return ViewPlugin.fromClass(
    class {
      constructor(view) {
        this.view = view;
        this.destroyed = false;
        this.scheduleMeasure();
      }
      destroy() {
        this.destroyed = true;
      }
      update(update) {
        if (
          update.docChanged ||
          update.selectionSet ||
          update.geometryChanged ||
          update.viewportChanged ||
          update.transactions.some((tr) =>
            tr.effects.some((e) => e.is(livePreviewRefreshEffect)),
          )
        ) {
          this.scheduleMeasure();
        }
      }
      scheduleMeasure() {
        this.view.requestMeasure({
          key: MEASURE_KEY,
          read: (view) => {
            const geometry = readEditorGeometry(view);
            const previewUpdates = collectPreviewWidgetHeights(view);
            const editUpdates = collectActiveEditBlockHeights(view);
            return {
              geometry,
              heightUpdates: [...previewUpdates, ...editUpdates],
            };
          },
          write: (measured, view) => {
            const prev = view.state.field(blockLayoutField);
            const { geometry, heightUpdates } = measured;
            const geometryChanged =
              Math.abs(geometry.contentWidth - prev.contentWidth) >= 2 ||
              Math.abs(geometry.lineHeight - prev.lineHeight) >= 0.5;

            const changedUpdates = geometryChanged
              ? heightUpdates
              : heightUpdates.filter(({ key, patch }) => {
                  const existing = prev.heights.get(key);
                  if (
                    patch.editHeight !== undefined &&
                    Math.abs(patch.editHeight - (existing?.editHeight ?? -1)) >=
                      1
                  ) {
                    return true;
                  }
                  if (
                    patch.previewHeight !== undefined &&
                    Math.abs(
                      patch.previewHeight - (existing?.previewHeight ?? -1),
                    ) >= 1
                  ) {
                    return true;
                  }
                  return false;
                });

            if (!geometryChanged && !changedUpdates.length) return;
            queueMicrotask(() => {
              if (this.destroyed) return;
              view.dispatch({
                effects: blockLayoutMetricsEffect.of({
                  ...geometry,
                  heightUpdates: changedUpdates,
                }),
              });
            });
          },
        });
      }
    },
  );
}
