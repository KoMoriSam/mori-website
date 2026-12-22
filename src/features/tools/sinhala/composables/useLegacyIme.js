import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useHydratedStorage } from "@/core/composables/storage/useHydratedStorage";
import { useLocale } from "@/i18n";
import {
  applyLegacyImeAction,
  applyLegacyImeBackspace,
  createLegacyImeState,
  describePendingImeState,
  resetLegacyImeState,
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
  "Enter",
  "Tab",
  "Delete",
]);

export function useLegacyIme({
  fmText,
  isEditable,
  showSource,
  getSelection,
  applyTextEdit,
  announce,
}) {
  const { t: translate } = useLocale();
  const { storage: enabled } = useHydratedStorage(IME_STORAGE_KEY, true);
  const pendingBadge = ref(null);

  const imeState = createLegacyImeState();
  let rightAltDown = false;
  let isMac = false;

  const isActive = computed(
    () => isEditable.value && !showSource.value && Boolean(enabled.value),
  );

  function syncPendingBadge(caret = null) {
    pendingBadge.value = isActive.value
      ? describePendingImeState(imeState, caret)
      : null;
  }

  function clearPending() {
    resetLegacyImeState(imeState);
    pendingBadge.value = null;
  }

  function clearModifierState() {
    rightAltDown = false;
  }

  function toggleEnabled() {
    if (!isEditable.value || showSource.value) return;
    enabled.value = !enabled.value;
    clearPending();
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

  function onKeydown(event) {
    if (event.code === "AltRight") {
      rightAltDown = true;
      return;
    }

    if (!isActive.value || event.isComposing || event.keyCode === 229) return;
    if (event.metaKey) return;

    const hasAltGraph = event.getModifierState("AltGraph");
    const isAltGr =
      hasAltGraph ||
      (rightAltDown && event.altKey) ||
      (isMac && event.altKey && !event.ctrlKey);

    if (event.ctrlKey && !hasAltGraph) return;
    if (event.altKey && !isAltGr) return;

    if (NAVIGATION_KEYS.has(event.code)) {
      clearPending();
      return;
    }

    const selection = getSelection();
    if (!selection) return;

    if (event.code === "Backspace" && !event.shiftKey && !isAltGr) {
      const result = applyLegacyImeBackspace(fmText.value, selection, imeState);
      if (!result.handled) {
        syncPendingBadge(null);
        return;
      }
      event.preventDefault();
      if (result.edit) {
        applyTextEdit({
          ...result.edit,
          inputType: "deleteContentBackward",
        });
        syncPendingBadge(result.edit.nextCaret);
      } else {
        syncPendingBadge(selection.start);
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
        syncPendingBadge(selection.start);
      }
      return;
    }

    const result = applyLegacyImeAction(
      fmText.value,
      selection,
      action,
      imeState,
    );
    if (!result.handled) {
      syncPendingBadge(selection.start);
      return;
    }

    event.preventDefault();
    if (result.edit) {
      applyTextEdit({
        ...result.edit,
        inputType: "insertText",
      });
      syncPendingBadge(result.edit.nextCaret);
    } else {
      syncPendingBadge(selection.start);
    }
  }

  function onKeyup(event) {
    if (event.code === "AltRight") {
      rightAltDown = false;
    }
  }

  function onBeforeInput(event) {
    if (
      !isActive.value ||
      event.isComposing ||
      event.inputType !== "insertText" ||
      !event.data ||
      event.data.length !== 1
    ) {
      return;
    }

    const keyEvent = resolveMobileCharToKeyEvent(event.data);
    if (!keyEvent) return;

    const selection = getSelection();
    if (!selection) return;

    const action = resolveLegacyImeKey(keyEvent, imeState);
    if (action.type === "passthrough") return;

    const result = applyLegacyImeAction(
      fmText.value,
      selection,
      action,
      imeState,
    );
    if (!result.handled) return;

    event.preventDefault();
    if (result.edit) {
      applyTextEdit({
        ...result.edit,
        inputType: "insertText",
      });
      syncPendingBadge(result.edit.nextCaret);
    } else {
      syncPendingBadge(selection.start);
    }
  }

  function onPointerDown() {
    clearPending();
  }

  watch(isActive, (active) => {
    if (!active) clearPending();
  });

  onMounted(() => {
    isMac = /Mac|iPhone|iPad|iPod/iu.test(
      navigator.platform || navigator.userAgent,
    );
    window.addEventListener("blur", clearModifierState);
  });

  onBeforeUnmount(() => {
    window.removeEventListener("blur", clearModifierState);
  });

  return {
    enabled,
    isActive,
    pendingBadge,
    clearPending,
    toggleEnabled,
    handleShortcutKeydown,
    handlers: {
      keydown: onKeydown,
      keyup: onKeyup,
      beforeinput: onBeforeInput,
      pointerdown: onPointerDown,
    },
  };
}
