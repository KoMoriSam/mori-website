import { onBeforeUnmount } from "vue";
import {
  captureTrackedPosition,
  restoreTrackedPosition,
} from "@/core/utils/layout/position-tracker-registry";
import {
  beginModalFallback,
  createModalHistoryFallback,
  endModalFallback,
  finishModalFallbackRestore,
} from "@/core/utils/layout/modal-history";

const createHistoryFallback = (onBack, options = {}) =>
  createModalHistoryFallback(onBack, {
    ...options,
    capturePosition: captureTrackedPosition,
    restorePosition: restoreTrackedPosition,
  });

export function useModalClose({
  onClose = () => {},
  shouldCloseFromFallback = () => true,
  onBlockedFallback = () => {},
} = {}) {
  let active = false;
  let historyFallback = null;
  let platformCloseTimer = 0;

  const clearPlatformClose = ({ retireFallback = false } = {}) => {
    if (retireFallback) historyFallback?.retire();
    else historyFallback?.release();
    historyFallback = null;
  };

  const closeImmediately = ({
    retireFallback = false,
    close = true,
  } = {}) => {
    if (!active) return;
    active = false;
    endModalFallback();
    window.clearTimeout(platformCloseTimer);
    clearPlatformClose({ retireFallback });
    if (close) onClose();
  };

  const closeFromFallback = () => {
    if (!shouldCloseFromFallback()) {
      const fallback = historyFallback;
      historyFallback = createHistoryFallback(closeFromFallback, {
        snapshot: fallback?.snapshot,
        scrollRestoration: fallback?.scrollRestoration,
      });
      onBlockedFallback();
      return;
    }

    const wasActive = active;
    active = false;
    window.clearTimeout(platformCloseTimer);
    historyFallback = null;
    if (wasActive) {
      endModalFallback();
      onClose();
    }
  };

  const activate = () => {
    if (active || import.meta.env.SSR) return;
    active = true;
    beginModalFallback();

    // 无法可靠探测宿主是否把系统返回接入原生 dialog；始终建立同 URL 的回退拦截项。
    historyFallback = createHistoryFallback(closeFromFallback);
  };

  // 主动关闭不执行 history.back，只把本次拦截项标记为待跳过。
  const requestClose = () => closeImmediately({ retireFallback: true });

  const requestPlatformClose = () => {
    if (!active) return;

    const fallback = historyFallback;
    const restorePosition = () =>
      restoreTrackedPosition({
        snapshot: fallback?.snapshot,
        suppressNavigationRestore: true,
      });
    active = false;
    endModalFallback();
    onClose();
    finishModalFallbackRestore(
      restorePosition,
      fallback?.scrollRestoration || "auto",
      fallback?.snapshot,
    );

    window.clearTimeout(platformCloseTimer);
    platformCloseTimer = window.setTimeout(() => {
      if (historyFallback !== fallback) return;
      fallback?.retire();
      historyFallback = null;
    }, 250);
  };

  const discard = ({ close = true } = {}) =>
    closeImmediately({ retireFallback: true, close });

  const isActive = () => active;

  onBeforeUnmount(() => discard({ close: false }));

  return {
    activate,
    requestClose,
    requestPlatformClose,
    discard,
    isActive,
  };
}
