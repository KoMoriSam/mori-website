import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useHydratedStorage } from "@/core/composables/storage/useHydratedStorage";
import { useLocale } from "@/i18n";
import {
  applyLegacyImeAction,
  applyLegacyImeBackspace,
  createLegacyImeState,
  describePendingImeState,
  getLegacyImeCompositionView,
  resetLegacyImeState,
  resolveLegacyImeCommit,
  resolveLegacyImeKey,
  resolveMobileCharToKeyEvent,
} from "@/features/tools/sinhala/utils/legacy-ime";

const IME_STORAGE_KEY = "mori:sinhala-legacy-ime";
const NAVIGATION_KEYS = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "Tab",
]);

function mapDomOffsetAfterCommit(offset, anchor, composedLen, committedLen) {
  if (offset <= anchor) return offset;
  const composedEnd = anchor + composedLen;
  if (offset >= composedEnd) {
    return offset + (committedLen - composedLen);
  }
  if (offset === composedEnd - 1 && committedLen > 0) {
    return anchor + committedLen - 1;
  }
  return Math.min(anchor + committedLen, offset);
}

function isComposingAction(action) {
  return (
    action.type === "prebase" ||
    action.type === "quote" ||
    action.type === "consonant" ||
    action.type === "syllable" ||
    action.type === "independent-vowel" ||
    action.type === "dependent-sign" ||
    (action.type === "literal" && !action.boundary) ||
    (action.type === "reduced" && action.kind !== "repaya")
  );
}

export function useLegacyIme({
  fmText,
  isEditable,
  showSource,
  getSelection,
  getConversionOptions,
  applyTextEdit,
  onCompositionUpdate,
  onCompositionCancel,
  announce,
}) {
  const { t: translate } = useLocale();
  const { storage: enabled } = useHydratedStorage(IME_STORAGE_KEY, true);
  const pendingBadge = ref(null);
  const composition = ref(null);

  const imeState = createLegacyImeState();
  let rightAltDown = false;
  let isMac = false;
  let deferredCommitTimer = null;
  let waitingPointerUp = false;

  const isActive = computed(
    () => isEditable.value && !showSource.value && Boolean(enabled.value),
  );

  function hasTransientState() {
    return Boolean(
      imeState.composition ||
        imeState.pendingJoin ||
        imeState.pendingRepaya ||
        imeState.pendingAltGr,
    );
  }

  function cancelDeferredCommit() {
    if (deferredCommitTimer !== null) {
      window.clearTimeout(deferredCommitTimer);
      deferredCommitTimer = null;
    }
  }

  function clearPointerUpListener() {
    if (!waitingPointerUp) return;
    waitingPointerUp = false;
    window.removeEventListener("pointerup", onWindowPointerUp);
    window.removeEventListener("pointercancel", onWindowPointerUp);
  }

  function syncUiState(caret = null) {
    pendingBadge.value = isActive.value
      ? describePendingImeState(imeState, caret)
      : null;
    composition.value = isActive.value
      ? getLegacyImeCompositionView(imeState, fmText.value.length)
      : null;
  }

  function clearPending() {
    cancelDeferredCommit();
    clearPointerUpListener();
    const hadComposition = resetLegacyImeState(imeState);
    pendingBadge.value = null;
    composition.value = null;
    return hadComposition;
  }

  function commitComposition({
    suffix = "",
    mapSelection = null,
    force = false,
  } = {}) {
    cancelDeferredCommit();
    clearPointerUpListener();
    const activeComp = imeState.composition;
    if (!activeComp) {
      if (
        imeState.pendingAltGr ||
        imeState.pendingJoin ||
        imeState.pendingRepaya
      ) {
        resetLegacyImeState(imeState);
        pendingBadge.value = null;
      }
      return { committed: false, selection: mapSelection };
    }

    const { anchor, composedFm } = activeComp;
    const committedText = resolveLegacyImeCommit(
      activeComp,
      fmText.value,
      getConversionOptions?.(),
    );
    resetLegacyImeState(imeState);
    pendingBadge.value = null;
    composition.value = null;

    const replacement = `${committedText}${suffix}`;
    const mappedSelection = mapSelection
      ? {
          start: mapDomOffsetAfterCommit(
            mapSelection.start,
            anchor,
            composedFm.length,
            replacement.length,
          ),
          end: mapDomOffsetAfterCommit(
            mapSelection.end,
            anchor,
            composedFm.length,
            replacement.length,
          ),
        }
      : null;

    applyTextEdit({
      start: anchor,
      end: anchor,
      replacement,
      nextCaret: anchor + replacement.length,
      nextSelection: mappedSelection,
      inputType: "insertText",
      immediateConvert: true,
      force,
    });

    return {
      committed: true,
      selection: mappedSelection ?? {
        start: anchor + replacement.length,
        end: anchor + replacement.length,
      },
    };
  }

  function flushDeferredCommit() {
    if (deferredCommitTimer === null) return;
    cancelDeferredCommit();
    commitComposition({ mapSelection: getSelection() });
  }

  function onWindowPointerUp() {
    clearPointerUpListener();
    commitComposition({ mapSelection: getSelection() });
  }

  function scheduleDeferredCommit() {
    cancelDeferredCommit();
    deferredCommitTimer = window.setTimeout(() => {
      deferredCommitTimer = null;
      commitComposition({ mapSelection: getSelection() });
    }, 0);
  }

  function clearModifierState() {
    rightAltDown = false;
  }

  function toggleEnabled() {
    if (!isEditable.value || showSource.value) return;
    commitComposition({ force: true });
    enabled.value = !enabled.value;
    announce(
      enabled.value
        ? translate("sinhala.ime.enabledAnnouncement")
        : translate("sinhala.ime.disabledAnnouncement"),
    );
  }

  function handleShortcutKeydown(event) {
    if (
      !isEditable.value ||
      showSource.value ||
      event.repeat ||
      !(event.ctrlKey || event.metaKey) ||
      !event.shiftKey ||
      event.altKey ||
      event.code !== "Space"
    ) {
      return false;
    }

    event.preventDefault();
    toggleEnabled();
    return true;
  }

  function runMappedAction(selection, action, rawChar) {
    let activeSelection = selection;
    if (
      !imeState.composition &&
      activeSelection.start !== activeSelection.end &&
      isComposingAction(action)
    ) {
      applyTextEdit({
        start: activeSelection.start,
        end: activeSelection.end,
        replacement: "",
        inputType: "insertText",
      });
      activeSelection = {
        start: activeSelection.start,
        end: activeSelection.start,
      };
    }

    const result = applyLegacyImeAction(
      fmText.value,
      activeSelection,
      action,
      imeState,
      {
        rawChar,
        conversionOptions: getConversionOptions?.(),
      },
    );
    if (!result.handled) {
      syncUiState(activeSelection.start);
      return false;
    }

    if (result.mode === "compose") {
      syncUiState(result.caret);
      onCompositionUpdate?.(result.caret);
      return true;
    }

    if (result.mode === "commit") {
      syncUiState(null);
      const replacement = `${result.committedText}${result.suffix}`;
      applyTextEdit({
        start: result.anchor,
        end: result.anchor,
        replacement,
        inputType: "insertText",
        immediateConvert: true,
      });
      return true;
    }

    if (result.mode === "edit") {
      syncUiState(result.edit.nextCaret);
      applyTextEdit({
        ...result.edit,
        inputType: "insertText",
        immediateConvert: true,
      });
      return true;
    }

    syncUiState(activeSelection.start);
    return true;
  }

  function runBackspace(selection) {
    const result = applyLegacyImeBackspace(fmText.value, selection, imeState);
    if (!result.handled) {
      syncUiState(null);
      return false;
    }

    if (result.mode === "compose") {
      syncUiState(result.caret);
      onCompositionUpdate?.(result.caret, !imeState.composition);
      return true;
    }

    if (result.mode === "edit") {
      syncUiState(result.edit.nextCaret);
      applyTextEdit({
        ...result.edit,
        inputType: "deleteContentBackward",
      });
      return true;
    }

    syncUiState(selection.start);
    return true;
  }

  function onKeydown(event) {
    if (event.code === "AltRight") {
      rightAltDown = true;
      return;
    }

    if (!isActive.value || event.isComposing || event.keyCode === 229) return;

    flushDeferredCommit();
    clearPointerUpListener();

    if (
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      !event.shiftKey &&
      event.key.toLowerCase() === "z" &&
      imeState.composition
    ) {
      event.preventDefault();
      const anchor = imeState.composition.anchor;
      clearPending();
      onCompositionCancel?.(anchor);
      return;
    }

    if (event.metaKey) return;

    const hasAltGraph = event.getModifierState("AltGraph");
    const isAltGr =
      hasAltGraph ||
      (rightAltDown && event.altKey) ||
      (isMac && event.altKey && !event.ctrlKey);

    if (event.ctrlKey && !hasAltGraph) return;
    if (event.altKey && !isAltGr) return;

    if (event.code === "Enter" || event.code === "NumpadEnter") {
      if (hasTransientState()) {
        event.preventDefault();
        commitComposition();
      }
      return;
    }

    if (event.code === "Delete") {
      if (imeState.composition) {
        event.preventDefault();
        const activeComp = imeState.composition;
        const committedText = resolveLegacyImeCommit(
          activeComp,
          fmText.value,
          getConversionOptions?.(),
        );
        const anchor = activeComp.anchor;
        clearPending();
        applyTextEdit({
          start: anchor,
          end: Math.min(fmText.value.length, anchor + 1),
          replacement: committedText,
          nextCaret: anchor + committedText.length,
          inputType: "deleteContentForward",
          immediateConvert: true,
        });
      } else if (hasTransientState()) {
        clearPending();
      }
      return;
    }

    if (NAVIGATION_KEYS.has(event.code)) {
      if (imeState.composition) {
        scheduleDeferredCommit();
      } else if (hasTransientState()) {
        clearPending();
      }
      return;
    }

    const selection = getSelection();
    if (!selection) return;

    if (event.code === "Space" && !imeState.pendingAltGr) {
      if (imeState.composition) {
        event.preventDefault();
        commitComposition({ suffix: " " });
      } else if (imeState.pendingJoin || imeState.pendingRepaya) {
        clearPending();
      }
      return;
    }

    if (event.code === "Backspace" && !event.shiftKey && !isAltGr) {
      if (runBackspace(selection)) {
        event.preventDefault();
      }
      return;
    }

    const action = resolveLegacyImeKey(
      {
        code: event.code,
        shiftKey: event.shiftKey,
        altGrKey: isAltGr,
      },
      imeState,
    );

    if (action.type === "passthrough") {
      if (action.clearAltGr) {
        imeState.pendingAltGr = false;
        syncUiState(selection.start);
      }
      if (event.key.length === 1 && imeState.composition) {
        event.preventDefault();
        commitComposition({ suffix: event.key });
      }
      return;
    }

    const rawChar =
      !isAltGr &&
      !imeState.pendingAltGr &&
      event.key.length === 1 &&
      /^[\x20-\x7e]$/u.test(event.key)
        ? event.key
        : "";

    if (runMappedAction(selection, action, rawChar)) {
      event.preventDefault();
    }
  }

  function onKeyup(event) {
    if (event.code === "AltRight") {
      rightAltDown = false;
    }
  }

  function onBeforeInput(event) {
    if (!isActive.value || event.isComposing) return;

    flushDeferredCommit();
    clearPointerUpListener();

    if (
      event.inputType === "insertLineBreak" ||
      event.inputType === "insertParagraph"
    ) {
      if (hasTransientState()) {
        event.preventDefault();
        commitComposition();
      }
      return;
    }

    if (event.inputType === "deleteContentBackward" && imeState.composition) {
      const selection = getSelection();
      if (selection && runBackspace(selection)) {
        event.preventDefault();
      }
      return;
    }

    if (
      event.inputType !== "insertText" ||
      !event.data ||
      event.data.length !== 1
    ) {
      return;
    }

    const selection = getSelection();
    if (!selection) return;

    if (event.data === " " && !imeState.pendingAltGr) {
      if (imeState.composition) {
        event.preventDefault();
        commitComposition({ suffix: " " });
      } else if (imeState.pendingJoin || imeState.pendingRepaya) {
        clearPending();
      }
      return;
    }

    const keyEvent = resolveMobileCharToKeyEvent(event.data);
    if (!keyEvent) {
      if (imeState.composition) {
        event.preventDefault();
        commitComposition({ suffix: event.data });
      }
      return;
    }

    const action = resolveLegacyImeKey(keyEvent, imeState);
    if (action.type === "passthrough") return;

    const rawChar = imeState.pendingAltGr ? "" : event.data;
    if (runMappedAction(selection, action, rawChar)) {
      event.preventDefault();
    }
  }

  function onPointerDown() {
    if (!hasTransientState() || waitingPointerUp) return;
    waitingPointerUp = true;
    window.addEventListener("pointerup", onWindowPointerUp);
    window.addEventListener("pointercancel", onWindowPointerUp);
  }

  watch(isActive, (active) => {
    if (!active) commitComposition({ force: true });
  });

  onMounted(() => {
    isMac = /Mac|iPhone|iPad|iPod/iu.test(
      navigator.platform || navigator.userAgent,
    );
    window.addEventListener("blur", clearModifierState);
  });

  onBeforeUnmount(() => {
    cancelDeferredCommit();
    clearPointerUpListener();
    window.removeEventListener("blur", clearModifierState);
  });

  return {
    enabled,
    pendingBadge,
    composition,
    clearPending,
    commitComposition,
    handleShortcutKeydown,
    handlers: {
      keydown: onKeydown,
      keyup: onKeyup,
      beforeinput: onBeforeInput,
      pointerdown: onPointerDown,
    },
  };
}
