<template>
  <div
    ref="host"
    class="md-editor-cm"
    :class="[
      seamless ? 'is-seamless' : 'is-padded',
      proseSize === 'sm' && 'is-prose-sm',
      monospace && mode === 'source' && 'is-mono',
      disabled && 'pointer-events-none opacity-60',
    ]"
    @contextmenu="handleContextMenu"
  />
  <ContextMenu
    ref="contextMenuRef"
    :exclude="exclude"
    @action="handleContextAction"
  />
</template>

<script setup>
import "../styles/editor.css";
import "../styles/highlight.css";
import { inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  defaultKeymap,
  history,
  historyKeymap,
  redo,
  selectAll,
  undo,
} from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { Compartment, EditorState } from "@codemirror/state";
import {
  EditorView,
  keymap,
  placeholder as cmPlaceholder,
} from "@codemirror/view";
import { useToast } from "@/core/composables/useToast";
import { useLocale } from "@/i18n";
import { MARKDOWN_RESOURCE_OVERRIDES } from "../constants";
import { editMarkdown } from "../utils/edit-markdown";
import {
  executeSemanticContextAction,
  executeTableContextAction,
  inspectEditorContext,
} from "../utils/editor-context";
import { createLivePreviewExtension } from "../utils/live-preview";
import { livePreviewRefreshEffect } from "../utils/live-preview-async";
import { scheduleTableCellFocus } from "../utils/live-preview-table-widget";
import ContextMenu from "./ContextMenu.vue";

const props = defineProps({
  modelValue: { type: String, required: true },
  mode: {
    type: String,
    default: "live",
    validator: (value) => value === "live" || value === "source",
  },
  monospace: Boolean,
  disabled: Boolean,
  seamless: Boolean,
  proseSize: String,
  placeholder: { type: String, default: "" },
  ariaLabel: { type: String, default: "" },
  maxLength: { type: Number, default: 20000 },
  autofocus: Boolean,
  exclude: { type: Array, default: () => [] },
});

const emit = defineEmits([
  "update:modelValue",
  "focusin",
  "ready",
  "toggle-source",
]);
const resourceOverrides = inject(MARKDOWN_RESOURCE_OVERRIDES, null);
const { t, text: localizeText } = useLocale();
const toast = useToast({ position: "center", closable: false });

const host = ref(null);
const contextMenuRef = ref(null);
let view = null;
let syncingFromView = false;

const modeCompartment = new Compartment();
const editableCompartment = new Compartment();
const placeholderCompartment = new Compartment();
const ariaCompartment = new Compartment();
const maxLengthCompartment = new Compartment();

const editorTheme = EditorView.theme({
  "&": {
    flex: "1 1 auto",
    height: "100%",
    minHeight: "inherit",
    backgroundColor: "transparent",
    color: "var(--color-base-content)",
    fontFamily: "inherit",
    fontSize: "inherit",
  },
  "&.cm-focused": {
    outline: "none",
  },
  ".cm-scroller": {
    flex: "1 1 auto",
    fontFamily: "inherit",
    lineHeight: "inherit",
    overflow: "auto",
  },
  ".cm-content": {
    padding: "0",
    caretColor: "var(--color-primary)",
    minHeight: "100%",
  },
  ".cm-line": {
    padding: "0",
  },
  ".cm-placeholder": {
    color: "color-mix(in oklab, var(--color-base-content) 45%, transparent)",
  },
});

function openContextMenu(event, tableTarget = null) {
  if (!view || props.disabled) return;
  const ctx = inspectEditorContext(view, event, {
    mode: props.mode,
    tableTarget,
  });
  contextMenuRef.value?.open(ctx);
}

const livePreview = createLivePreviewExtension({
  resolveResource: (url) => resourceOverrides?.get?.(url) || url,
  translateTitle: localizeText,
  onTableContextMenu: (event, tableTarget) => openContextMenu(event, tableTarget),
  tableLabels: () => ({
    rowActions: t("markdown.editor.table.rowGroup"),
    colActions: t("markdown.editor.table.colGroup"),
    insertRowBelow: t("markdown.editor.table.insertRowBelow"),
    insertColRight: t("markdown.editor.table.insertColRight"),
  }),
});

async function writeClipboard(text) {
  if (!text) return false;
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand copy.
    }
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.append(textarea);
  textarea.select();
  const ok = document.execCommand("copy");
  textarea.remove();
  return ok;
}

async function readClipboard() {
  if (!navigator.clipboard?.readText) return null;
  try {
    return await navigator.clipboard.readText();
  } catch {
    return null;
  }
}

function handleContextMenu(event) {
  if (!view || props.disabled || event.shiftKey) return;
  event.preventDefault();
  openContextMenu(event);
}

async function handleContextAction({ id, context }) {
  if (!view || props.disabled) return;

  if (id === "view:sourceMode") {
    emit("toggle-source");
    return;
  }

  if (id === "edit:undo") {
    undo(view);
    view.focus();
    return;
  }

  if (id === "edit:redo") {
    redo(view);
    view.focus();
    return;
  }

  if (id === "edit:selectAll") {
    selectAll(view);
    view.focus();
    return;
  }

  if (id === "edit:copy") {
    if (context.selectedText) {
      await writeClipboard(context.selectedText);
    }
    return;
  }

  if (id === "edit:cut") {
    if (!context.selectedText) return;
    await writeClipboard(context.selectedText);
    if (context.table && !context.table.rawMode && context.table.cellSelection) {
      const { start, end } = context.table.cellSelection;
      executeTableContextAction(view, context.table, "table:replaceCell", (cell) => ({
        text: cell.slice(0, start) + cell.slice(end),
        caret: start,
      }));
    } else {
      const { from, to } = view.state.selection.main;
      view.dispatch({
        changes: { from, to, insert: "" },
        selection: { anchor: from },
      });
      view.focus();
    }
    return;
  }

  if (id === "edit:paste") {
    const pasted = await readClipboard();
    if (pasted === null) {
      toast.info(t("markdown.editor.contextMenu.pasteShortcutHint"));
      return;
    }
    if (!pasted) return;
    if (context.table) {
      if (
        (pasted.includes("\t") || pasted.includes("\n")) &&
        executeTableContextAction(view, context.table, "table:pasteTabular", pasted)
      ) {
        return;
      }
      if (!context.table.rawMode) {
        const sel = context.table.cellSelection;
        executeTableContextAction(view, context.table, "table:replaceCell", (cell) => {
          const start = sel ? sel.start : cell.length;
          const end = sel ? sel.end : cell.length;
          return {
            text: cell.slice(0, start) + pasted + cell.slice(end),
            caret: start + pasted.length,
          };
        });
        return;
      }
    }
    const { from, to } = view.state.selection.main;
    if (
      props.maxLength > 0 &&
      view.state.doc.length + pasted.length - (to - from) > props.maxLength
    ) {
      return;
    }
    view.dispatch({
      changes: { from, to, insert: pasted },
      selection: { anchor: from + pasted.length },
      scrollIntoView: true,
    });
    view.focus();
    return;
  }

  if (id === "link:copyHref" && context.link?.href) {
    if (await writeClipboard(context.link.href)) {
      toast.success(t("reader.contextMenu.linkCopied"));
    }
    return;
  }

  if (id === "image:copySrc" && context.image?.src) {
    if (await writeClipboard(context.image.src)) {
      toast.success(t("reader.contextMenu.linkCopied"));
    }
    return;
  }

  if (id === "codeBlock:copy" && context.codeBlock) {
    if (await writeClipboard(context.codeBlock.code)) {
      toast.success(t("markdown.codeBlock.copied"));
    }
    return;
  }

  if (id === "math:copyLatex" && context.math) {
    if (await writeClipboard(context.math.source)) {
      toast.success(t("reader.contextMenu.latexCopied"));
    }
    return;
  }

  if (id.startsWith("table:")) {
    executeTableContextAction(view, context.table, id);
    return;
  }

  if (id.startsWith("format:")) {
    const action = id.slice("format:".length);
    if (context.table && !context.table.rawMode && context.table.cellSelection) {
      const { start, end } = context.table.cellSelection;
      executeTableContextAction(view, context.table, "table:replaceCell", (cell) => {
        const edit = editMarkdown(action, cell, start, end);
        if (!edit) return null;
        return {
          text: cell.slice(0, edit.start) + edit.text + cell.slice(edit.end),
          caret: edit.selectionEnd,
        };
      });
      return;
    }
    applyFormat(action);
    return;
  }

  executeSemanticContextAction(view, context, id);
}

function buildMaxLengthFilter(limit) {
  if (!Number.isFinite(limit) || limit <= 0) return [];
  return EditorState.changeFilter.of((tr) => tr.newDoc.length <= limit);
}

function buildAriaExtension(label) {
  return EditorView.contentAttributes.of({
    ...(label && { "aria-label": label }),
    dir: "auto",
    spellcheck: "true",
  });
}

function computeMinimalChange(current, next) {
  let start = 0;
  const minLen = Math.min(current.length, next.length);
  while (start < minLen && current.charCodeAt(start) === next.charCodeAt(start)) {
    start++;
  }
  let currentEnd = current.length;
  let nextEnd = next.length;
  while (
    currentEnd > start &&
    nextEnd > start &&
    current.charCodeAt(currentEnd - 1) === next.charCodeAt(nextEnd - 1)
  ) {
    currentEnd--;
    nextEnd--;
  }
  return {
    from: start,
    to: currentEnd,
    insert: next.slice(start, nextEnd),
  };
}

onMounted(() => {
  if (!host.value) return;

  const state = EditorState.create({
    doc: props.modelValue,
    extensions: [
      editorTheme,
      history(),
      EditorView.lineWrapping,
      markdown({ base: markdownLanguage }),
      keymap.of([...defaultKeymap, ...historyKeymap]),
      modeCompartment.of(props.mode === "live" ? livePreview : []),
      editableCompartment.of([
        EditorView.editable.of(!props.disabled),
        EditorState.readOnly.of(props.disabled),
      ]),
      placeholderCompartment.of(
        props.placeholder ? cmPlaceholder(props.placeholder) : [],
      ),
      ariaCompartment.of(buildAriaExtension(props.ariaLabel)),
      maxLengthCompartment.of(buildMaxLengthFilter(props.maxLength)),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          syncingFromView = true;
          emit("update:modelValue", update.state.doc.toString());
          syncingFromView = false;
        }
        if (update.focusChanged && update.view.hasFocus) {
          emit("focusin");
        }
      }),
    ],
  });

  view = new EditorView({ state, parent: host.value });
  if (props.autofocus && !props.disabled) {
    const end = view.state.doc.length;
    if (end) view.dispatch({ selection: { anchor: end } });
    view.focus();
  }
  emit("ready");
});

onBeforeUnmount(() => {
  view?.destroy();
  view = null;
});

watch(
  () => props.modelValue,
  (next) => {
    if (!view || syncingFromView) return;
    const current = view.state.doc.toString();
    if (next === current) return;
    const change = computeMinimalChange(current, next);
    view.dispatch({ changes: change });
  },
);

watch(
  () => props.mode,
  (mode) => {
    view?.dispatch({
      effects: modeCompartment.reconfigure(mode === "live" ? livePreview : []),
    });
  },
);

watch(
  () => props.disabled,
  (disabled) => {
    view?.dispatch({
      effects: editableCompartment.reconfigure([
        EditorView.editable.of(!disabled),
        EditorState.readOnly.of(disabled),
      ]),
    });
  },
);

watch(
  () => props.placeholder,
  (text) => {
    view?.dispatch({
      effects: placeholderCompartment.reconfigure(text ? cmPlaceholder(text) : []),
    });
  },
);

watch(
  () => props.ariaLabel,
  (label) => {
    view?.dispatch({
      effects: ariaCompartment.reconfigure(buildAriaExtension(label)),
    });
  },
);

watch(
  () => props.maxLength,
  (limit) => {
    view?.dispatch({
      effects: maxLengthCompartment.reconfigure(buildMaxLengthFilter(limit)),
    });
  },
);

watch(
  () => [props.proseSize, props.seamless],
  () => {
    void nextTick(() => {
      if (!view) return;
      view.requestMeasure();
      view.dispatch({ effects: livePreviewRefreshEffect.of(null) });
    });
  },
);

function focus({ toEnd = false } = {}) {
  if (!view || props.disabled) return;
  if (toEnd) {
    const end = view.state.doc.length;
    view.dispatch({ selection: { anchor: end }, scrollIntoView: true });
  }
  view.focus();
}

function getSelection() {
  if (!view) {
    const len = props.modelValue.length;
    return { start: len, end: len };
  }
  const main = view.state.selection.main;
  return { start: main.from, end: main.to };
}

function setSelection(start, end = start) {
  if (!view) return;
  const max = view.state.doc.length;
  const anchor = Math.max(0, Math.min(start, max));
  const head = Math.max(0, Math.min(end, max));
  view.dispatch({ selection: { anchor, head } });
}

function applyFormat(action) {
  if (!view || props.disabled) return;
  const source = view.state.doc.toString();
  const { from, to } = view.state.selection.main;
  const edit = editMarkdown(action, source, from, to);
  if (!edit) return;
  if (
    props.maxLength > 0 &&
    source.length + edit.text.length - (edit.end - edit.start) > props.maxLength
  ) {
    return;
  }
  view.dispatch({
    changes: { from: edit.start, to: edit.end, insert: edit.text },
    selection: { anchor: edit.selectionStart, head: edit.selectionEnd },
    scrollIntoView: true,
  });
  if (action === "table" && props.mode === "live") {
    const tableFrom = view.state.doc.lineAt(edit.selectionStart).from;
    scheduleTableCellFocus(view, tableFrom, 0, 0, "select");
    return;
  }
  view.focus();
}

defineExpose({
  focus,
  getSelection,
  setSelection,
  applyFormat,
});
</script>
