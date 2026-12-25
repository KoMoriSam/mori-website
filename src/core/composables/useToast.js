// src/core/composables/useToast.js
import { computed, markRaw, ref } from "vue";
import { useLocale } from "@/i18n";
import {
  TOAST_POSITIONS,
  DEFAULT_POSITION,
  CORNER_POSITION,
  TOAST_ICONS,
} from "@/core/constants/toast";

const DESKTOP_MEDIA_QUERY = "(min-width: 64rem)";
const INLINE_TYPES = ["plain", "info", "success", "error", "warning", "loading"];

const POSITION_ALIASES = {
  default: "default",
  [DEFAULT_POSITION]: "default",
  corner: "corner",
  [CORNER_POSITION]: "corner",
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

// 响应式断点状态：使默认位置与角落位置在各断点下与显式位置共用同一容器
const isDesktop = ref(true);
if (!import.meta.env.SSR && window.matchMedia) {
  const mediaQuery = window.matchMedia(DESKTOP_MEDIA_QUERY);
  isDesktop.value = mediaQuery.matches;
  mediaQuery.addEventListener("change", (event) => {
    isDesktop.value = event.matches;
  });
}

const resolveSlot = (position) => {
  if (position === "default") {
    return isDesktop.value ? "center-top" : "center-bottom";
  }
  if (position === "corner") {
    return isDesktop.value ? "end-bottom" : "center-bottom";
  }
  return position;
};

const isLocalizedDescriptor = (value) =>
  Boolean(
    value &&
      typeof value === "object" &&
      typeof value.key === "string" &&
      !("title" in value) &&
      !("layout" in value) &&
      !("body" in value) &&
      !("actions" in value),
  );

const rawBody = (body) =>
  body && (typeof body === "function" || typeof body === "object")
    ? markRaw(body)
    : null;

// 统一 Toast 队列与计时器管理（由根应用挂载的 Toast.vue 渲染）
const allToasts = ref([]);
const frontSignal = ref(0);
const dismissTimers = new Map();
const removalTimers = new Map();

const clearToastTimers = (id) => {
  clearTimeout(dismissTimers.get(id));
  clearTimeout(removalTimers.get(id));
  dismissTimers.delete(id);
  removalTimers.delete(id);
};

const removeToast = (id) => {
  const toast = allToasts.value.find((item) => item.id === id);
  if (!toast || toast.fading) return;

  clearToastTimers(id);
  toast.fading = true;

  removalTimers.set(
    id,
    setTimeout(() => {
      allToasts.value = allToasts.value.filter((item) => item.id !== id);
      removalTimers.delete(id);
    }, 300),
  );
};

const dismissToast = (id) => {
  const toast = allToasts.value.find((item) => item.id === id);
  if (!toast || toast.fading) return;
  removeToast(id);
  toast.onDismiss?.();
};

const groupedToasts = computed(() => {
  const groups = new Map();
  for (const toast of allToasts.value) {
    const slot = resolveSlot(toast.position);
    if (!groups.has(slot)) groups.set(slot, []);
    groups.get(slot).push(toast);
  }
  return Array.from(groups, ([slot, items]) => {
    const isBottom = slot.endsWith("-bottom");
    return {
      slot,
      className: TOAST_POSITIONS[slot] || slot,
      toasts: items.sort((a, b) =>
        isBottom
          ? Number(a.pinned) - Number(b.pinned)
          : Number(b.pinned) - Number(a.pinned),
      ),
    };
  });
});

export function useToastState() {
  return {
    allToasts,
    groupedToasts,
    frontSignal,
    dismissToast,
  };
}

export function useToast(defaultOptions = {}) {
  const localeService = useLocale();

  const localizeOptional = (value) =>
    value ? localeService.text(value) : "";

  const resolveDefaultClosable = (type, actions, layout) => {
    if (layout === "card") return actions.length === 0;
    if (type === "loading") return false;
    if (actions.length > 0) return true;
    return defaultOptions.closable ?? false;
  };

  const createHandle = (id, position) => {
    const handle = {
      id,
      position,
      close: () => removeToast(id),
      update: (nextMessage, nextOptions) => {
        if (
          nextOptions === undefined &&
          typeof nextMessage === "object" &&
          nextMessage !== null &&
          !isLocalizedDescriptor(nextMessage)
        ) {
          return updateToast(id, nextMessage.message, nextMessage);
        }
        return updateToast(id, nextMessage, nextOptions);
      },
    };
    for (const toastType of INLINE_TYPES) {
      handle[toastType] = (nextMessage, nextOptions) =>
        handle.update(nextMessage, { ...nextOptions, type: toastType });
    }
    return handle;
  };

  const addToast = (message, options = {}) => {
    if (import.meta.env.SSR) {
      return createHandle("", normalizePosition(options.position ?? defaultOptions.position));
    }

    const layout =
      options.layout ??
      defaultOptions.layout ??
      (options.title || options.body ? "card" : "inline");
    const type = options.type ?? defaultOptions.type ?? "info";
    const actions = options.actions ?? defaultOptions.actions ?? [];
    const mergedOptions = {
      type,
      layout,
      duration: layout === "card" ? 0 : 1500,
      position: layout === "card" ? CORNER_POSITION : DEFAULT_POSITION,
      soft: false,
      pinned: layout === "card",
      promoteOverModal: layout !== "card",
      role: layout === "card" ? "region" : "alert",
      ...defaultOptions,
      ...options,
      actions,
      closable:
        options.closable ?? resolveDefaultClosable(type, actions, layout),
    };

    const {
      duration,
      icon,
      iconClass = "",
      title = "",
      body = null,
      closable,
      soft,
      pinned,
      position,
      role,
      ariaLabel = "",
      key,
      promoteOverModal,
      onDismiss = null,
    } = mergedOptions;

    const normalizedPos = normalizePosition(position);

    if (key !== undefined) {
      const existing = allToasts.value.find((item) => item.key === key);
      if (existing) {
        updateToast(existing.id, message, {
          ...mergedOptions,
          position: normalizedPos,
        });
        if (promoteOverModal) frontSignal.value += 1;
        return createHandle(existing.id, normalizedPos);
      }
    }

    const id = Date.now() + Math.random().toString(36).slice(2, 9);

    allToasts.value.push({
      id,
      key,
      layout,
      title: localizeOptional(title),
      message: localizeOptional(message),
      body: rawBody(body),
      type,
      icon: icon === false ? "" : icon || TOAST_ICONS[type],
      iconClass,
      closable,
      soft,
      pinned: Boolean(pinned),
      position: normalizedPos,
      actions,
      role,
      ariaLabel: localizeOptional(ariaLabel),
      onDismiss,
      duration,
      fading: false,
    });

    if (promoteOverModal) frontSignal.value += 1;

    if (duration > 0) {
      dismissTimers.set(id, setTimeout(() => removeToast(id), duration));
    }

    return createHandle(id, normalizedPos);
  };

  // 保留同一条通知，在加载结束或卡片内容刷新时原地更新状态与停留时间
  const updateToast = (id, message, options = {}) => {
    const toast = allToasts.value.find((item) => item.id === id);
    if (!toast) return false;

    const layout = options.layout ?? toast.layout;
    const type = options.type ?? toast.type;
    const actions = options.actions ?? toast.actions;
    const changedType = type !== toast.type;
    const changedActions =
      Boolean(actions.length) !== Boolean(toast.actions.length);
    const defaults =
      type === "loading"
        ? { duration: 0, closable: false }
        : {
            duration:
              layout === "card" ? 0 : (defaultOptions.duration ?? 1500),
            closable: resolveDefaultClosable(type, actions, layout),
          };

    clearToastTimers(id);
    Object.assign(toast, {
      layout,
      title:
        Object.hasOwn(options, "title")
          ? localizeOptional(options.title)
          : toast.title,
      message:
        message !== undefined ? localizeOptional(message) : toast.message,
      body: Object.hasOwn(options, "body") ? rawBody(options.body) : toast.body,
      type,
      icon:
        Object.hasOwn(options, "icon")
          ? options.icon === false
            ? ""
            : options.icon || TOAST_ICONS[type]
          : changedType
            ? defaultOptions.icon || TOAST_ICONS[type]
            : toast.icon,
      iconClass:
        Object.hasOwn(options, "iconClass")
          ? options.iconClass
          : toast.iconClass,
      position:
        options.position !== undefined
          ? normalizePosition(options.position)
          : toast.position,
      duration:
        options.duration ?? (changedType ? defaults.duration : toast.duration),
      closable:
        options.closable ??
        (changedType || changedActions ? defaults.closable : toast.closable),
      soft: options.soft ?? toast.soft,
      pinned: options.pinned ?? toast.pinned,
      role: options.role ?? toast.role,
      ariaLabel: Object.hasOwn(options, "ariaLabel")
        ? localizeOptional(options.ariaLabel)
        : toast.ariaLabel,
      actions,
      onDismiss: Object.hasOwn(options, "onDismiss")
        ? options.onDismiss
        : toast.onDismiss,
      fading: false,
    });
    if (toast.duration > 0) {
      dismissTimers.set(id, setTimeout(() => removeToast(id), toast.duration));
    }
    return true;
  };

  return {
    add: addToast,
    remove: removeToast,
    plain: (message, options) => addToast(message, { type: "plain", ...options }),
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
        closable: false,
        duration: 0,
        ...options,
      }),
    notice: (options = {}) =>
      addToast(options.message ?? "", {
        type: "plain",
        layout: "card",
        position: CORNER_POSITION,
        duration: 0,
        pinned: true,
        promoteOverModal: false,
        role: "region",
        ...options,
      }),
  };
}
