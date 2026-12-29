// Self-contained inline function serialized into <head> via Vite transformIndexHtml.
// Provides immediate visual feedback and replays a safe UI click if a user interacts
// with pure-JS chrome buttons before Vue hydration finishes on slow networks.
export function installPreHydrationBridge() {
  if (window.__MORI_HYDRATED__) return;
  let pending = null;
  const clearWaiting = () => {
    if (pending?.el) delete pending.el.dataset.hydrateWaiting;
    delete document.documentElement.dataset.hydratingPending;
  };
  const onClick = (event) => {
    if (window.__MORI_HYDRATED__) return;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    const target = event.target?.closest?.("button[type='button'], [data-hydrate-replay]");
    if (!target || target.disabled || target.closest("a[href]")) return;
    if (!target.hasAttribute("data-hydrate-replay") && !target.closest("header.navbar")) {
      return;
    }
    if (pending?.el && pending.el !== target) {
      delete pending.el.dataset.hydrateWaiting;
    }
    target.dataset.hydrateWaiting = "true";
    document.documentElement.dataset.hydratingPending = "true";
    pending = { el: target, at: Date.now() };
  };
  document.addEventListener("click", onClick, true);
  window.__MORI_HYDRATION_BRIDGE__ = {
    consume() {
      window.__MORI_HYDRATED__ = true;
      document.removeEventListener("click", onClick, true);
      const item = pending;
      pending = null;
      clearWaiting();
      return item;
    },
  };
}

let appHydrated = false;

export function isAppHydrated() {
  return appHydrated;
}

export function completeHydrationBridge() {
  if (import.meta.env.SSR) return;
  appHydrated = true;
  const bridge = window.__MORI_HYDRATION_BRIDGE__;
  window.__MORI_HYDRATED__ = true;
  if (!bridge) return;
  delete window.__MORI_HYDRATION_BRIDGE__;
  const item = bridge.consume();
  if (!item?.el?.isConnected || item.el.disabled) return;
  if (Date.now() - item.at > 6000) return;
  window.requestAnimationFrame(() => {
    if (item.el.isConnected && !item.el.disabled) {
      item.el.click();
    }
  });
}
