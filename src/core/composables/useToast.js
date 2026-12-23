// src/core/composables/useToast.js
import { computed, createApp, h, ref } from "vue";
import Toast from "@/ui/feedback/Toast.vue";
import { useLocale } from "@/i18n";
import {
  TOAST_POSITIONS,
  DEFAULT_POSITION,
  TOAST_ICONS,
} from "@/core/constants/toast";

const DESKTOP_MEDIA_QUERY = "(min-width: 64rem)";

const POSITION_ALIASES = {
  default: "default",
  [DEFAULT_POSITION]: "default",
  start: "start-bottom",
  "toast-start": "start-bottom",
  center: "center-bottom",
  "toast-center": "center-bottom",
  end: "end-bottom",
  "toast-end": "end-bottom",
};

for (const [key, className] of Object.entries(TOAST_POSITIONS)) {
  if (key.includes("-")) {
    POSITION_ALIASES[key] = key;
    POSITION_ALIASES[className] = key;
  }
}

const normalizePosition = (position) => {
  if (!position) return "default";
  return POSITION_ALIASES[position] || position;
};

// 响应式断点状态：使默认位置（移动端底部 / 桌面端顶部）与对应显式位置共用同一容器
const isDesktop = ref(true);
if (!import.meta.env.SSR && window.matchMedia) {
  const mediaQuery = window.matchMedia(DESKTOP_MEDIA_QUERY);
  isDesktop.value = mediaQuery.matches;
  mediaQuery.addEventListener("change", (event) => {
    isDesktop.value = event.matches;
  });
}

const resolveSlot = (position) =>
  position === "default"
    ? isDesktop.value
      ? "center-top"
      : "center-bottom"
    : position;

// 统一 Toast 层与状态管理
let toastLayerMounted = false;
let toastHost = null;
const allToasts = ref([]);
const dismissTimers = new Map();
const removalTimers = new Map();

const syncToastPopover = ({ bringToFront = false } = {}) => {
  if (!toastHost?.showPopover) return;
  const hasToasts = allToasts.value.length > 0;
  const isOpen = toastHost.matches(":popover-open");
  if (!hasToasts) {
    if (isOpen) toastHost.hidePopover();
    return;
  }
  if (bringToFront && isOpen && document.querySelector("dialog[open]")) {
    toastHost.hidePopover();
    toastHost.showPopover();
    return;
  }
  if (!isOpen) toastHost.showPopover();
};

const clearToastTimers = (id) => {
  clearTimeout(dismissTimers.get(id));
  clearTimeout(removalTimers.get(id));
  dismissTimers.delete(id);
  removalTimers.delete(id);
};

const groupedToasts = computed(() => {
  const groups = new Map();
  for (const toast of allToasts.value) {
    const slot = resolveSlot(toast.position);
    if (!groups.has(slot)) groups.set(slot, []);
    groups.get(slot).push(toast);
  }
  return Array.from(groups, ([slot, items]) => ({
    slot,
    className: TOAST_POSITIONS[slot] || slot,
    toasts: items.sort((a, b) => Number(b.pinned) - Number(a.pinned)),
  }));
});

export function useToast(defaultOptions = {}) {
  const localeService = useLocale();

  const ensureToastLayer = () => {
    if (import.meta.env.SSR || toastLayerMounted) return;
    toastLayerMounted = true;

    const host = document.createElement("div");
    host.dataset.toastLayer = "";
    host.setAttribute("popover", "manual");
    host.className =
      "pointer-events-none fixed inset-0 m-0 size-full max-h-none max-w-none overflow-visible border-0 bg-transparent p-0";
    document.body.appendChild(host);
    toastHost = host;

    const app = createApp({
      setup() {
        const onRemove = (id) => {
          const toast = allToasts.value.find((item) => item.id === id);
          if (!toast || toast.fading) return;
          removeToast(id);
          toast.onDismiss?.();
        };

        return () =>
          groupedToasts.value.map(({ slot, className, toasts }) =>
            h(
              "div",
              {
                key: slot,
                class: `toast pointer-events-none [&>*]:pointer-events-auto items-end [&.toast-start]:items-start [&.toast-center]:items-center [&.toast-top]:mt-(--toast-top-offset) z-toast mx-0 my-18 ${className}`,
              },
              [
                h(Toast, {
                  toasts,
                  position: slot,
                  onRemove,
                }),
              ],
            ),
          );
      },
    });

    localeService.provide(app);
    app.mount(host);
  };

  const resolveDefaultClosable = (type, actions) => {
    if (type === "loading") return false;
    if (actions.length > 0) return true;
    return defaultOptions.closable ?? false;
  };

  // 添加 Toast
  const addToast = (message, options = {}) => {
    const type = options.type ?? defaultOptions.type ?? "info";
    const actions = options.actions ?? defaultOptions.actions ?? [];
    // 合并选项优先级：调用时传入的 options > useToast(defaultOptions) > 内部默认值
    // 无操作默认触摸关闭，带 actions 时默认按钮关闭（仍可通过 options.closable 显式覆盖）
    const mergedOptions = {
      type,
      duration: 1500, // 最低优先级默认值
      position: DEFAULT_POSITION, // 最低优先级默认值
      soft: false, // 最低优先级默认值
      pinned: false, // 最低优先级默认值
      ...defaultOptions, // 中等优先级（useToast 传入的默认值）
      ...options, // 最高优先级（调用时传入的 options）
      actions,
      closable: options.closable ?? resolveDefaultClosable(type, actions),
    };

    const {
      duration,
      icon,
      closable,
      position,
      soft,
      pinned,
      onDismiss = null,
    } = mergedOptions;

    const normalizedPos = normalizePosition(position);

    ensureToastLayer();

    const id = Date.now() + Math.random().toString(36).slice(2, 9);

    allToasts.value.push({
      id,
      message: localeService.text(message),
      type,
      icon: icon || TOAST_ICONS[type],
      closable,
      soft,
      pinned: Boolean(pinned),
      position: normalizedPos,
      actions,
      onDismiss,
      duration,
      fading: false, // 初始状态为不淡出
    });
    syncToastPopover({ bringToFront: true });

    // 自动关闭
    if (duration > 0) {
      dismissTimers.set(id, setTimeout(() => removeToast(id), duration));
    }

    const handle = {
      id,
      position: normalizedPos,
      update: (nextMessage, nextOptions) => updateToast(id, normalizedPos, nextMessage, nextOptions),
    };
    for (const toastType of ["card", "info", "success", "error", "warning", "loading"]) {
      handle[toastType] = (nextMessage, nextOptions) =>
        handle.update(nextMessage, { ...nextOptions, type: toastType });
    }
    return handle;
  };

  // 保留同一条通知，在加载结束时恢复普通通知的关闭方式和停留时间。
  const updateToast = (id, _position, message, options = {}) => {
    const toast = allToasts.value.find((item) => item.id === id);
    if (!toast) return false;

    const type = options.type ?? toast.type;
    const actions = options.actions ?? toast.actions;
    const changedType = type !== toast.type;
    const changedActions = Boolean(actions.length) !== Boolean(toast.actions.length);
    const defaults = type === "loading"
      ? { duration: 0, closable: false }
      : {
          duration: defaultOptions.duration ?? 1500,
          closable: resolveDefaultClosable(type, actions),
        };

    clearToastTimers(id);
    Object.assign(toast, {
      message: localeService.text(message),
      type,
      icon: options.icon ?? (changedType ? defaultOptions.icon || TOAST_ICONS[type] : toast.icon),
      duration: options.duration ?? (changedType ? defaults.duration : toast.duration),
      closable: options.closable ?? (changedType || changedActions ? defaults.closable : toast.closable),
      soft: options.soft ?? toast.soft,
      pinned: options.pinned ?? toast.pinned,
      actions,
      onDismiss: Object.hasOwn(options, "onDismiss") ? options.onDismiss : toast.onDismiss,
      fading: false,
    });
    if (toast.duration > 0) {
      dismissTimers.set(id, setTimeout(() => removeToast(id), toast.duration));
    }
    return true;
  };

  // 移除 Toast
  const removeToast = (id) => {
    const toast = allToasts.value.find((item) => item.id === id);
    if (!toast || toast.fading) return;

    clearToastTimers(id);

    // 淡出动画
    toast.fading = true;

    // 完全移除
    removalTimers.set(id, setTimeout(() => {
      allToasts.value = allToasts.value.filter((item) => item.id !== id);
      removalTimers.delete(id);
      syncToastPopover();
    }, 300));
  };

  // 快捷方法
  return {
    add: addToast,
    remove: removeToast,
    card: (message, options) => addToast(message, { type: "card", ...options }),
    info: (message, options) => addToast(message, { type: "info", ...options }),
    success: (message, options) =>
      addToast(message, { type: "success", ...options }),
    error: (message, options) =>
      addToast(message, { type: "error", ...options }),
    warning: (message, options) =>
      addToast(message, { type: "warning", ...options }),
    loading: (message, options) =>
      addToast(message, {
        type: "loading",
        icon: TOAST_ICONS.loading,
        closable: false, // 显式启用关闭按钮后才允许手动关闭
        duration: 0,
        ...options, // 仍然允许覆盖其他选项
      }),
  };
}
