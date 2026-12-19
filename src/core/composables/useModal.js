import { createApp, inject, ref, h } from "vue";
import { getActivePinia } from "pinia";
import { routerKey } from "vue-router";
import Modal from "@/ui/overlay/Modal.vue";
import { useLocale } from "@/i18n";

const modal = {
  show(options = {}) {
    const {
      title = "Hello!",
      description = "这是一个提示弹窗。",
      buttonText = "关闭",
      cancelText = "取消",
      localeService,
      router,
      buttonMode = "footer",
      variant = "default",
      scrollContent = false,
      panelClass,
      showBack = false,
      backLabel = "返回",
      leadingAction = null,
      onSubmit = () => {},
      onCancel = () => {},
      onBack = () => {},
      onClose = () => {},
    } = options;

    const resolvedButtonMode =
      variant === "confirm" ? "confirm" : buttonMode;
    const resolvedShowBack =
      typeof showBack === "string"
        ? localeService.text(showBack)
        : showBack
          ? localeService.text(backLabel) || true
          : false;
    const resolvedCancelText =
      cancelText === false ? false : localeService.text(cancelText);

    const container = document.createElement("div");
    document.body.appendChild(container);
    let requestClose = () => {};

    const modalApp = createApp({
      setup() {
        const visible = ref(true);
        const modalRef = ref(null);

        const cleanup = () => {
          if (!visible.value) return;
          visible.value = false;
          onClose();
          setTimeout(() => {
            modalApp.unmount();
            if (document.body.contains(container)) {
              document.body.removeChild(container);
            }
          }, 500);
        };
        requestClose = () => modalRef.value?.close();

        return () =>
          h(
            Modal,
            {
              ref: modalRef,
              title,
              description,
              buttonText: localeService.text(buttonText),
              cancelText: resolvedCancelText,
              buttonMode: resolvedButtonMode,
              scrollContent,
              panelClass,
              showBack: resolvedShowBack,
              onSubmit,
              onCancel,
              onBack,
              onClose: cleanup,
              visible: visible.value,
            },
            {
              title: () =>
                typeof title === "string"
                  ? h(
                      "h3",
                      { class: "text-lg font-serif font-bold" },
                      localeService.text(title),
                    )
                  : h(
                      "hgroup",
                      { class: "text-lg font-serif font-bold" },
                      title,
                    ),
              description: () =>
                typeof description === "string"
                  ? h("p", localeService.text(description))
                  : h(
                      "article",
                      {
                        class:
                          scrollContent === "nested"
                            ? "flex min-h-0 flex-1 flex-col"
                            : undefined,
                      },
                      description,
                    ),
              "leading-action": () => leadingAction,
            },
          );
      },
    });

    localeService.provide(modalApp);
    const pinia = getActivePinia();
    if (pinia) modalApp.use(pinia);
    if (router) modalApp.use(router);
    modalApp.mount(container);

    return {
      close: () => requestClose(),
    };
  },
};

export function useModal() {
  const localeService = useLocale();
  const router = inject(routerKey, null);
  return {
    show: (options) => modal.show({ ...options, localeService, router }),
    info: (title, description, options = {}) =>
      modal.show({ title, description, ...options, localeService, router }),
    confirm: (title, description, options = {}) =>
      modal.show({
        title,
        description,
        ...options,
        localeService,
        router,
        buttonMode: "confirm",
        buttonText: options.buttonText || "确认",
        cancelText: options.cancelText ?? "取消",
      }),
  };
}
