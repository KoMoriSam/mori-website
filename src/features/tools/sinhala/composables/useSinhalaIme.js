import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  hasPrimaryModifier,
  usePlatformKeys,
} from "@/core/composables/usePlatformKeys";
import { useHydratedStorage } from "@/core/composables/storage/useHydratedStorage";
import { useLocale } from "@/i18n";
import {
  buildNextWordState,
  moveNextWordCandidate,
  resolveNextWordInsertion,
} from "@/features/tools/sinhala/utils/sinhala-next-word";
import {
  applySinglishBackspace,
  applySinglishChar,
  applySinglishEscape,
  createSinglishState,
  describeSinglishPending,
  getSinglishCompositionView,
  isSinglishComposingChar,
  refreshSinglishComposition,
  resetSinglishState,
  resolveSinglishCommit,
  setSinglishCandidateIndex,
} from "@/features/tools/sinhala/utils/singlish-ime";
import {
  applyWijesekaraAction,
  applyWijesekaraBackspace,
  createWijesekaraState,
  describeWijesekaraPending,
  getWijesekaraCompositionView,
  refreshWijesekaraComposition,
  resetWijesekaraState,
  resolveMobileCharToKeyEvent,
  resolveWijesekaraCommit,
  resolveWijesekaraKey,
  setWijesekaraCandidateIndex,
} from "@/features/tools/sinhala/utils/wijesekara-ime";

const DOM_KEY_LOCATION_NUMPAD = 3;
const MODE_CYCLE_ORDER = ["singlish", "wijesekara", "off"];
const VALID_MODES = new Set(MODE_CYCLE_ORDER);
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

function isNumpadEvent(event) {
  return (
    event.location === DOM_KEY_LOCATION_NUMPAD ||
    event.code?.startsWith("Numpad")
  );
}

function normalizeImeMode(value, fallback) {
  if (value === true) return "wijesekara";
  if (value === false) return "off";
  return VALID_MODES.has(value) ? value : fallback;
}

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

function isWijesekaraComposingAction(action) {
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

export function useSinhalaIme({
  target,
  storageKey,
  defaultMode = "off",
  text,
  isEditable,
  disabled = computed(() => false),
  fuzzyEnabled = computed(() => true),
  getSelection,
  getConversionOptions,
  applyTextEdit,
  onCompositionUpdate,
  onCompositionCancel,
  announce,
}) {
  const { t: translate } = useLocale();
  const { isMac } = usePlatformKeys();
  const { storage: rawMode } = useHydratedStorage(storageKey, defaultMode);
  const overlay = ref(null);
  const composition = ref(null);

  const wijState = createWijesekaraState();
  const singlishState = createSinglishState();
  let nextWordState = null;
  let rightAltDown = false;
  let lastKeydownWasNumpad = false;
  let deferredCommitTimer = null;
  let waitingPointerUp = false;

  const mode = computed(() => normalizeImeMode(rawMode.value, defaultMode));
  const isActive = computed(
    () => isEditable.value && !disabled.value && mode.value !== "off",
  );

  // Migrate legacy boolean storage values (`true`/`false`) to string modes once hydrated.
  watch(rawMode, (value) => {
    const normalized = normalizeImeMode(value, defaultMode);
    if (value !== normalized) {
      rawMode.value = normalized;
    }
  });

  function activeEngine() {
    if (singlishState.composition) return "singlish";
    if (
      wijState.composition ||
      wijState.pendingJoin ||
      wijState.pendingRepaya ||
      wijState.pendingAltGr
    ) {
      return "wijesekara";
    }
    return mode.value;
  }

  function hasTransientState() {
    return Boolean(
      singlishState.composition ||
        wijState.composition ||
        wijState.pendingJoin ||
        wijState.pendingRepaya ||
        wijState.pendingAltGr,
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

  function buildOverlay({
    label = "",
    labelKind = "latin",
    badge = "",
    badgeVariant = "primary",
    candidates = [],
    activeIndex = 0,
    showNumberKeys = false,
  }) {
    if (!badge && !candidates.length) return null;
    const normalizedLabel = label === badge ? "" : label;
    return {
      label: normalizedLabel,
      labelKind,
      badge,
      badgeVariant,
      candidates,
      activeIndex,
      showNumberKeys,
    };
  }

  function syncNextWordOverlay() {
    if (!isActive.value || !nextWordState) {
      overlay.value = null;
      return;
    }
    overlay.value = buildOverlay({
      label: nextWordState.label,
      labelKind: "sinhala",
      badge: translate("sinhala.ime.nextWordBadge"),
      badgeVariant: "muted",
      candidates: nextWordState.candidates,
      activeIndex: nextWordState.activeIndex,
      showNumberKeys: nextWordState.candidates.length > 0,
    });
  }

  function clearNextWordState() {
    if (!nextWordState) return false;
    nextWordState = null;
    if (!hasTransientState()) {
      overlay.value = null;
    }
    return true;
  }

  function activateNextWordPrediction(caret) {
    if (!isActive.value) {
      nextWordState = null;
      overlay.value = null;
      return;
    }
    nextWordState = buildNextWordState(
      text.value,
      caret,
      target,
      getConversionOptions?.(),
    );
    syncNextWordOverlay();
  }

  function commitNextWordCandidate(index) {
    const insertion = resolveNextWordInsertion(nextWordState, index);
    if (!insertion) return false;
    const anchor = nextWordState.anchor;
    nextWordState = null;
    overlay.value = null;
    applyTextEdit({
      start: anchor,
      end: anchor,
      replacement: insertion.replacement,
      nextCaret: insertion.nextCaret,
      inputType: "insertText",
      immediateConvert: true,
    });
    activateNextWordPrediction(insertion.nextCaret);
    return true;
  }

  function syncUiState(caret = null) {
    if (!isActive.value) {
      nextWordState = null;
      overlay.value = null;
      composition.value = null;
      return;
    }
    if (mode.value === "singlish") {
      const comp = singlishState.composition;
      composition.value = getSinglishCompositionView(
        singlishState,
        text.value.length,
      );
      if (!comp || !comp.rawText) {
        if (nextWordState) {
          syncNextWordOverlay();
        } else {
          overlay.value = null;
        }
        return;
      }
      nextWordState = null;
      const pending = describeSinglishPending(singlishState);
      const hasLatin = /\p{Script=Latin}/u.test(comp.rawText);
      if (!pending?.badge && !hasLatin) {
        overlay.value = null;
        return;
      }
      const candidates = comp.candidates ?? [];
      overlay.value = buildOverlay({
        label: comp.rawText,
        labelKind: "latin",
        badge: pending?.badge ?? "",
        candidates,
        activeIndex: comp.activeIndex ?? 0,
        showNumberKeys:
          candidates.length > 1 &&
          comp.rawText.length >= 2 &&
          /^[A-Za-z\\]+$/u.test(comp.rawText),
      });
    } else {
      const pending = describeWijesekaraPending(wijState, caret);
      composition.value = getWijesekaraCompositionView(
        wijState,
        text.value.length,
      );
      const comp = wijState.composition;
      if (!comp) {
        if (pending) {
          nextWordState = null;
          overlay.value = buildOverlay({ badge: pending.label });
        } else if (nextWordState) {
          syncNextWordOverlay();
        } else {
          overlay.value = null;
        }
        return;
      }
      nextWordState = null;
      const candidates = comp.candidates ?? [];
      const isLatinTop = candidates[0]?.kind === "latin";
      overlay.value = buildOverlay({
        label: isLatinTop ? comp.rawText : comp.rawUnicode || comp.rawText,
        labelKind: isLatinTop ? "latin" : "sinhala",
        badge: pending?.label ?? "",
        candidates,
        activeIndex: comp.activeIndex ?? 0,
        showNumberKeys:
          candidates.length > 1 &&
          comp.rawText.length >= 2 &&
          !pending &&
          !/\d/u.test(comp.rawText),
      });
    }
  }

  function clearPending() {
    cancelDeferredCommit();
    clearPointerUpListener();
    nextWordState = null;
    const hadWij = resetWijesekaraState(wijState);
    const hadSinglish = resetSinglishState(singlishState);
    overlay.value = null;
    composition.value = null;
    return hadWij || hadSinglish;
  }

  function commitComposition({
    suffix = "",
    mapSelection = null,
    force = false,
    candidateIndex = null,
    triggerNextWord = false,
  } = {}) {
    cancelDeferredCommit();
    clearPointerUpListener();
    nextWordState = null;

    const engine = activeEngine();
    const activeComp =
      engine === "singlish" ? singlishState.composition : wijState.composition;

    if (!activeComp) {
      if (
        wijState.pendingAltGr ||
        wijState.pendingJoin ||
        wijState.pendingRepaya
      ) {
        resetWijesekaraState(wijState);
      }
      overlay.value = null;
      return { committed: false, selection: mapSelection };
    }

    const activeView =
      engine === "singlish"
        ? getSinglishCompositionView(singlishState, text.value.length)
        : getWijesekaraCompositionView(wijState, text.value.length);
    const anchor = activeComp.anchor;
    const composedLen = (activeView?.composedText ?? activeComp.composedText).length;
    const committedText =
      engine === "singlish"
        ? resolveSinglishCommit(
            activeComp,
            text.value,
            target,
            getConversionOptions?.(),
            { fuzzyEnabled: Boolean(fuzzyEnabled.value), candidateIndex },
          )
        : resolveWijesekaraCommit(
            activeComp,
            text.value,
            target,
            getConversionOptions?.(),
            { fuzzyEnabled: Boolean(fuzzyEnabled.value), candidateIndex },
          );

    resetWijesekaraState(wijState);
    resetSinglishState(singlishState);
    overlay.value = null;
    composition.value = null;

    const replacement = `${committedText}${suffix}`;
    const mappedSelection = mapSelection
      ? {
          start: mapDomOffsetAfterCommit(
            mapSelection.start,
            anchor,
            composedLen,
            replacement.length,
          ),
          end: mapDomOffsetAfterCommit(
            mapSelection.end,
            anchor,
            composedLen,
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

    if (
      triggerNextWord &&
      !force &&
      !mapSelection &&
      committedText &&
      (!suffix || suffix === " ")
    ) {
      activateNextWordPrediction(anchor + replacement.length);
    }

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
    lastKeydownWasNumpad = false;
  }

  function announceMode(nextMode) {
    if (nextMode === "wijesekara") {
      announce(translate("sinhala.ime.wijesekaraAnnouncement"));
    } else if (nextMode === "singlish") {
      announce(translate("sinhala.ime.singlishAnnouncement"));
    } else {
      announce(translate("sinhala.ime.disabledAnnouncement"));
    }
  }

  function setMode(nextMode) {
    if (!VALID_MODES.has(nextMode) || nextMode === mode.value) return;
    commitComposition({ force: true });
    rawMode.value = nextMode;
    announceMode(nextMode);
  }

  function cycleMode() {
    if (!isEditable.value || disabled.value) return;
    const index = MODE_CYCLE_ORDER.indexOf(mode.value);
    const nextMode = MODE_CYCLE_ORDER[(index + 1) % MODE_CYCLE_ORDER.length];
    setMode(nextMode);
  }

  function handleShortcutKeydown(event) {
    if (
      !isEditable.value ||
      disabled.value ||
      event.repeat ||
      !hasPrimaryModifier(event) ||
      !event.shiftKey ||
      event.altKey ||
      event.code !== "Space"
    ) {
      return false;
    }

    event.preventDefault();
    cycleMode();
    return true;
  }

  function applyEngineResult(result, fallbackCaret, deleteInput = false) {
    if (!result.handled) {
      syncUiState(fallbackCaret);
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
        inputType: deleteInput ? "deleteContentBackward" : "insertText",
        immediateConvert: !deleteInput,
      });
      return true;
    }

    syncUiState(fallbackCaret);
    return true;
  }

  function runWijesekaraAction(selection, action, rawChar) {
    let activeSelection = selection;
    if (
      !wijState.composition &&
      activeSelection.start !== activeSelection.end &&
      isWijesekaraComposingAction(action)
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

    const result = applyWijesekaraAction(
      text.value,
      activeSelection,
      action,
      wijState,
      {
        target,
        rawChar,
        fuzzyEnabled: Boolean(fuzzyEnabled.value),
        conversionOptions: getConversionOptions?.(),
      },
    );
    return applyEngineResult(result, activeSelection.start);
  }

  function runSinglishChar(selection, char) {
    let activeSelection = selection;
    if (
      !singlishState.composition &&
      activeSelection.start !== activeSelection.end &&
      isSinglishComposingChar(char)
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

    const result = applySinglishChar(
      text.value,
      activeSelection,
      char,
      singlishState,
      {
        target,
        fuzzyEnabled: Boolean(fuzzyEnabled.value),
        conversionOptions: getConversionOptions?.(),
      },
    );
    return applyEngineResult(result, activeSelection.start);
  }

  function runBackspace(selection) {
    const conversionOptions = getConversionOptions?.();
    const result =
      mode.value === "singlish"
        ? applySinglishBackspace(text.value, selection, singlishState, {
            target,
            fuzzyEnabled: Boolean(fuzzyEnabled.value),
            conversionOptions,
          })
        : applyWijesekaraBackspace(text.value, selection, wijState, {
            target,
            fuzzyEnabled: Boolean(fuzzyEnabled.value),
            conversionOptions,
          });
    return applyEngineResult(result, selection.start, true);
  }

  function moveCandidate(delta) {
    if (mode.value === "singlish" && singlishState.composition) {
      const comp = singlishState.composition;
      if ((comp.candidates?.length ?? 0) <= 1) return false;
      const result = setSinglishCandidateIndex(
        singlishState,
        comp.activeIndex + delta,
      );
      return applyEngineResult(result, comp.anchor);
    }
    if (mode.value === "wijesekara" && wijState.composition) {
      const comp = wijState.composition;
      if ((comp.candidates?.length ?? 0) <= 1) return false;
      const result = setWijesekaraCandidateIndex(
        wijState,
        comp.activeIndex + delta,
      );
      return applyEngineResult(result, comp.anchor);
    }
    if (nextWordState && moveNextWordCandidate(nextWordState, delta)) {
      syncNextWordOverlay();
      return true;
    }
    return false;
  }

  function selectCandidate(index) {
    const engine = activeEngine();
    const activeComp =
      engine === "singlish" ? singlishState.composition : wijState.composition;
    if (activeComp) {
      if (index < 0 || index >= (activeComp.candidates?.length ?? 0)) return;
      commitComposition({ candidateIndex: index, triggerNextWord: true });
      return;
    }
    if (nextWordState) {
      if (index < 0 || index >= nextWordState.candidates.length) return;
      commitNextWordCandidate(index);
    }
  }

  function onKeydown(event) {
    lastKeydownWasNumpad = false;
    if (event.code === "AltRight") {
      rightAltDown = true;
      return;
    }

    if (!isActive.value || event.isComposing || event.keyCode === 229) return;

    flushDeferredCommit();
    clearPointerUpListener();

    const activeComp =
      mode.value === "singlish" ? singlishState.composition : wijState.composition;
    if (
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      !event.shiftKey &&
      event.key.toLowerCase() === "z"
    ) {
      if (activeComp) {
        event.preventDefault();
        const anchor = activeComp.anchor;
        clearPending();
        onCompositionCancel?.(anchor);
        return;
      }
      if (nextWordState) {
        clearNextWordState();
      }
    }

    if (event.metaKey) return;

    const hasAltGraph = event.getModifierState("AltGraph");
    const isAltGr =
      hasAltGraph ||
      (rightAltDown && event.altKey) ||
      (isMac.value && event.altKey && !event.ctrlKey);

    if (event.ctrlKey && !hasAltGraph) return;
    if (event.altKey && !isAltGr) return;

    if (event.code === "Enter" || event.code === "NumpadEnter") {
      if (hasTransientState()) {
        event.preventDefault();
        commitComposition({ triggerNextWord: true });
      } else if (nextWordState) {
        if (nextWordState.activeIndex >= 0) {
          event.preventDefault();
          commitNextWordCandidate(nextWordState.activeIndex);
        } else {
          clearNextWordState();
        }
      }
      return;
    }

    if (event.code === "Delete") {
      if (activeComp) {
        event.preventDefault();
        const committedText =
          mode.value === "singlish"
            ? resolveSinglishCommit(
                activeComp,
                text.value,
                target,
                getConversionOptions?.(),
                { fuzzyEnabled: Boolean(fuzzyEnabled.value) },
              )
            : resolveWijesekaraCommit(
                activeComp,
                text.value,
                target,
                getConversionOptions?.(),
                { fuzzyEnabled: Boolean(fuzzyEnabled.value) },
              );
        const anchor = activeComp.anchor;
        clearPending();
        applyTextEdit({
          start: anchor,
          end: Math.min(text.value.length, anchor + 1),
          replacement: committedText,
          nextCaret: anchor + committedText.length,
          inputType: "deleteContentForward",
          immediateConvert: true,
        });
      } else if (hasTransientState()) {
        clearPending();
      } else if (nextWordState) {
        clearNextWordState();
      }
      return;
    }

    const canMoveCandidates = nextWordState
      ? nextWordState.candidates.length > 0
      : (overlay.value?.candidates.length ?? 0) > 1;
    if (
      (event.code === "ArrowDown" || event.code === "ArrowUp") &&
      !event.shiftKey &&
      canMoveCandidates
    ) {
      if (moveCandidate(event.code === "ArrowDown" ? 1 : -1)) {
        event.preventDefault();
        return;
      }
    }

    if (NAVIGATION_KEYS.has(event.code)) {
      if (activeComp) {
        scheduleDeferredCommit();
      } else if (hasTransientState()) {
        clearPending();
      } else if (nextWordState) {
        clearNextWordState();
      }
      return;
    }

    const selection = getSelection();
    if (!selection) return;

    if (event.code === "Space" && !(mode.value === "wijesekara" && wijState.pendingAltGr)) {
      if (activeComp) {
        event.preventDefault();
        commitComposition({ suffix: " ", triggerNextWord: true });
      } else if (wijState.pendingJoin || wijState.pendingRepaya) {
        clearPending();
      } else if (nextWordState) {
        if (nextWordState.activeIndex >= 0) {
          event.preventDefault();
          commitNextWordCandidate(nextWordState.activeIndex);
        } else if (!nextWordState.hasTrailingSpace) {
          event.preventDefault();
          applyTextEdit({
            start: selection.start,
            end: selection.end,
            replacement: " ",
            nextCaret: selection.start + 1,
            inputType: "insertText",
            immediateConvert: true,
          });
          activateNextWordPrediction(selection.start + 1);
        } else {
          clearNextWordState();
        }
      }
      return;
    }

    if (event.code === "Backspace" && !event.shiftKey && !isAltGr) {
      clearNextWordState();
      if (runBackspace(selection)) {
        event.preventDefault();
      }
      return;
    }

    if (event.code === "Escape" && !hasTransientState() && nextWordState) {
      event.preventDefault();
      clearNextWordState();
      return;
    }

    if (isNumpadEvent(event) && event.key.length === 1) {
      lastKeydownWasNumpad = true;
      if (activeComp) {
        event.preventDefault();
        commitComposition({ suffix: event.key });
      } else if (hasTransientState()) {
        clearPending();
      } else if (nextWordState) {
        clearNextWordState();
      }
      return;
    }

    if (
      !isAltGr &&
      !event.shiftKey &&
      overlay.value?.showNumberKeys &&
      /^[1-5]$/u.test(event.key)
    ) {
      const index = Number(event.key) - 1;
      if (index < overlay.value.candidates.length) {
        event.preventDefault();
        selectCandidate(index);
        return;
      }
    }

    if (mode.value === "singlish") {
      if (isAltGr) return;
      if (event.code === "Escape") {
        const res = applySinglishEscape(text.value, singlishState, {
          target,
          fuzzyEnabled: Boolean(fuzzyEnabled.value),
          conversionOptions: getConversionOptions?.(),
        });
        if (applyEngineResult(res, selection.start)) {
          event.preventDefault();
        }
        return;
      }
      if (event.key.length === 1) {
        clearNextWordState();
        if (runSinglishChar(selection, event.key)) {
          event.preventDefault();
        }
      }
      return;
    }

    const action = resolveWijesekaraKey(
      {
        code: event.code,
        shiftKey: event.shiftKey,
        altGrKey: isAltGr,
      },
      wijState,
      target,
    );

    if (action.type === "passthrough") {
      if (action.clearAltGr) {
        wijState.pendingAltGr = false;
        syncUiState(selection.start);
      }
      if (event.key.length === 1) {
        clearNextWordState();
        if (wijState.composition) {
          event.preventDefault();
          commitComposition({ suffix: event.key });
        }
      }
      return;
    }

    clearNextWordState();
    const rawChar =
      !isAltGr &&
      !wijState.pendingAltGr &&
      event.key.length === 1 &&
      /^[\x20-\x7e]$/u.test(event.key)
        ? event.key
        : "";

    if (runWijesekaraAction(selection, action, rawChar)) {
      event.preventDefault();
    }
  }

  function onKeyup(event) {
    if (event.code === "AltRight") {
      rightAltDown = false;
    }
    if (isNumpadEvent(event)) {
      lastKeydownWasNumpad = false;
    }
  }

  function onBeforeInput(event) {
    if (!isActive.value || event.isComposing) return;
    if (lastKeydownWasNumpad) {
      lastKeydownWasNumpad = false;
      return;
    }

    flushDeferredCommit();
    clearPointerUpListener();

    if (
      event.inputType === "insertLineBreak" ||
      event.inputType === "insertParagraph"
    ) {
      if (hasTransientState()) {
        event.preventDefault();
        commitComposition({ triggerNextWord: true });
      } else if (nextWordState) {
        if (nextWordState.activeIndex >= 0) {
          event.preventDefault();
          commitNextWordCandidate(nextWordState.activeIndex);
        } else {
          clearNextWordState();
        }
      }
      return;
    }

    const activeComp =
      mode.value === "singlish" ? singlishState.composition : wijState.composition;
    if (event.inputType === "deleteContentBackward") {
      clearNextWordState();
      if (activeComp) {
        const selection = getSelection();
        if (selection && runBackspace(selection)) {
          event.preventDefault();
        }
        return;
      }
    }

    if (event.inputType !== "insertText" || !event.data) {
      return;
    }

    const selection = getSelection();
    if (!selection) return;

    if (
      event.data.length === 1 &&
      overlay.value?.showNumberKeys &&
      /^[1-5]$/u.test(event.data)
    ) {
      const index = Number(event.data) - 1;
      if (index < overlay.value.candidates.length) {
        event.preventDefault();
        selectCandidate(index);
        return;
      }
    }

    if (mode.value === "singlish") {
      let handledAny = false;
      for (const ch of Array.from(event.data)) {
        const currentSelection = getSelection() ?? selection;
        if (ch === " ") {
          if (singlishState.composition) {
            commitComposition({ suffix: " ", triggerNextWord: true });
            handledAny = true;
          } else if (nextWordState && nextWordState.activeIndex >= 0) {
            commitNextWordCandidate(nextWordState.activeIndex);
            handledAny = true;
          } else if (nextWordState && !nextWordState.hasTrailingSpace) {
            applyTextEdit({
              start: currentSelection.start,
              end: currentSelection.end,
              replacement: " ",
              nextCaret: currentSelection.start + 1,
              inputType: "insertText",
              immediateConvert: true,
            });
            activateNextWordPrediction(currentSelection.start + 1);
            handledAny = true;
          } else if (handledAny) {
            clearNextWordState();
            applyTextEdit({
              start: currentSelection.start,
              end: currentSelection.end,
              replacement: " ",
              inputType: "insertText",
              immediateConvert: true,
            });
          } else {
            clearNextWordState();
          }
          continue;
        }
        clearNextWordState();
        if (runSinglishChar(currentSelection, ch)) {
          handledAny = true;
        }
      }
      if (handledAny) {
        event.preventDefault();
      }
      return;
    }

    if (event.data.length !== 1) return;

    if (event.data === " " && !wijState.pendingAltGr) {
      if (wijState.composition) {
        event.preventDefault();
        commitComposition({ suffix: " ", triggerNextWord: true });
      } else if (wijState.pendingJoin || wijState.pendingRepaya) {
        clearPending();
      } else if (nextWordState) {
        if (nextWordState.activeIndex >= 0) {
          event.preventDefault();
          commitNextWordCandidate(nextWordState.activeIndex);
        } else if (!nextWordState.hasTrailingSpace) {
          event.preventDefault();
          applyTextEdit({
            start: selection.start,
            end: selection.end,
            replacement: " ",
            nextCaret: selection.start + 1,
            inputType: "insertText",
            immediateConvert: true,
          });
          activateNextWordPrediction(selection.start + 1);
        } else {
          clearNextWordState();
        }
      }
      return;
    }

    clearNextWordState();
    const keyEvent = resolveMobileCharToKeyEvent(event.data);
    if (!keyEvent) {
      if (wijState.composition) {
        event.preventDefault();
        commitComposition({ suffix: event.data });
      }
      return;
    }

    const action = resolveWijesekaraKey(keyEvent, wijState, target);
    if (action.type === "passthrough") return;

    const rawChar = wijState.pendingAltGr ? "" : event.data;
    if (runWijesekaraAction(selection, action, rawChar)) {
      event.preventDefault();
    }
  }

  function onPointerDown() {
    clearNextWordState();
    if (!hasTransientState() || waitingPointerUp) return;
    waitingPointerUp = true;
    window.addEventListener("pointerup", onWindowPointerUp);
    window.addEventListener("pointercancel", onWindowPointerUp);
  }

  watch(isActive, (active) => {
    if (!active) commitComposition({ force: true });
  });

  watch(fuzzyEnabled, () => {
    if (mode.value === "singlish" && singlishState.composition) {
      const result = refreshSinglishComposition(singlishState, text.value, {
        target,
        fuzzyEnabled: Boolean(fuzzyEnabled.value),
        conversionOptions: getConversionOptions?.(),
      });
      if (result.handled) {
        applyEngineResult(result, singlishState.composition.anchor);
      }
      return;
    }
    if (mode.value === "wijesekara" && wijState.composition) {
      const result = refreshWijesekaraComposition(wijState, text.value, {
        target,
        fuzzyEnabled: Boolean(fuzzyEnabled.value),
        conversionOptions: getConversionOptions?.(),
      });
      if (result.handled) {
        applyEngineResult(result, wijState.composition.anchor);
      }
    }
  });

  onMounted(() => {
    window.addEventListener("blur", clearModifierState);
  });

  onBeforeUnmount(() => {
    cancelDeferredCommit();
    clearPointerUpListener();
    window.removeEventListener("blur", clearModifierState);
  });

  return {
    mode,
    setMode,
    cycleMode,
    overlay,
    composition,
    clearPending,
    commitComposition,
    selectCandidate,
    handleShortcutKeydown,
    handlers: {
      keydown: onKeydown,
      keyup: onKeyup,
      beforeinput: onBeforeInput,
      pointerdown: onPointerDown,
    },
  };
}
