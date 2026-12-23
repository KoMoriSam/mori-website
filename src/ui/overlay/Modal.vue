<template>
  <dialog
    v-if="rendered"
    ref="dialogRef"
    class="modal"
    :class="placementClass"
    @cancel="handleNativeCancel"
    @keydown.esc.capture="handleEscapeKeydown"
  >
    <section
      ref="modalRef"
      class="modal-box relative scrollbar-thin"
      :class="[panelClass, {
        'flex flex-col overflow-hidden p-0': scrollContent,
        'max-h-[82dvh]': scrollContent && !isSidePlacement,
        'h-full': scrollContent && isSidePlacement,
      }]"
    >
      <slot v-if="$slots.default" />
      <template v-else>
        <header
          :class="{
            'mb-4': !scrollContent,
            'shrink-0 border-b border-base-300 px-5 py-4': scrollContent,
          }"
        >
          <div class="flex min-w-0 items-center gap-2">
            <button
              v-if="hasBack"
              type="button"
              class="btn btn-ghost btn-circle btn-sm shrink-0"
              :aria-label="resolvedBackLabel"
              @click="emit('back')"
            >
              <i class="ri-arrow-left-line text-lg" aria-hidden="true"></i>
            </button>

            <div class="min-w-0 flex-1">
              <slot name="title">
                <h3 class="font-serif text-lg font-bold">
                  {{ localizeText(displayed.title) }}
                </h3>
              </slot>
            </div>

            <button
              v-if="displayed.buttonMode === 'close'"
              class="btn btn-sm btn-circle btn-ghost shrink-0"
              type="button"
              :aria-label="translate('common.modal.close')"
              @click="close"
            >
              <i class="ri-close-line text-lg" aria-hidden="true"></i>
            </button>
          </div>

          <slot name="header-details"></slot>
        </header>
        <ScrollableContainer :class="{ 'flex-1': scrollContent }">
          <section
            :class="{
              'min-h-0 flex-1 p-5': scrollContent,
              'scrollbar-thin overflow-y-auto': scrollContent === true,
              'flex flex-col': scrollContent === 'nested',
            }"
          >
            <slot name="description">
              {{
                localizeText(displayed.description) ||
                translate("common.modal.defaultDescription")
              }}
            </slot>
          </section>
        </ScrollableContainer>
        <footer
          v-if="$slots.actions"
          class="modal-action flex-wrap"
          :class="{
            'm-0 shrink-0 border-t border-base-300 px-5 py-4': scrollContent,
          }"
        >
          <slot name="actions"></slot>
        </footer>
        <form
          v-else-if="isConfirm"
          method="dialog"
          class="modal-action"
          :class="{
            'm-0 shrink-0 border-t border-base-300 px-5 py-4': scrollContent,
          }"
        >
          <slot name="leading-action"></slot>
          <button class="btn btn-primary" type="button" @click="handleSubmit">
            {{ localizeText(displayed.buttonText) }}
          </button>
          <button
            v-if="hasCancel"
            class="btn"
            type="button"
            @click="handleCancel"
          >
            {{ resolvedCancelText }}
          </button>
        </form>
        <form
          v-else-if="displayed.buttonMode === 'footer'"
          method="dialog"
          class="modal-action flex-wrap"
          :class="{
            'm-0 shrink-0 border-t border-base-300 px-5 py-4': scrollContent,
          }"
        >
          <slot name="leading-action"></slot>
          <button class="btn" type="button" @click="handleSubmit">
            {{ localizeText(displayed.buttonText) }}
          </button>
        </form>
      </template>
    </section>
  </dialog>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from "vue";
import { onClickOutside } from "@vueuse/core";
import ScrollableContainer from "@/ui/display/ScrollableContainer.vue";
import { useModalClose } from "@/core/composables/useModalClose";
import { useLocale } from "@/i18n";
import {
  animateBlockedDismiss,
  cancelBlockedDismissAnimation,
} from "@/core/utils/layout/modal-history";

const MODAL_EXIT_DURATION_MS = 320;
const PLACEMENT_CLASSES = {
  default: "modal-bottom sm:modal-middle",
  top: "modal-top",
  middle: "modal-middle",
  bottom: "modal-bottom",
  start: "modal-start",
  end: "modal-end",
  "bottom-start": "modal-bottom lg:modal-start",
  "bottom-end": "modal-bottom lg:modal-end",
};
const SIDE_PLACEMENTS = new Set(["start", "end", "bottom-start", "bottom-end"]);
const { t: translate, text: localizeText } = useLocale();

const props = defineProps({
  title: {
    type: [String, Object],
    default: "Hello!",
  },
  description: {
    type: [String, Object],
    default: "",
  },
  buttonText: {
    type: String,
    default: "关闭",
  },
  cancelText: {
    type: [String, Boolean],
    default: "取消",
  },
  buttonMode: {
    type: String,
    default: "footer",
    validator: (value) =>
      ["none", "close", "footer", "confirm"].includes(value),
  },
  visible: {
    type: Boolean,
    default: false,
  },
  scrollContent: {
    type: [Boolean, String],
    default: false,
    validator: (value) => typeof value === "boolean" || value === "nested",
  },
  placement: {
    type: String,
    default: "default",
    validator: (value) =>
      [
        "default",
        "top",
        "middle",
        "bottom",
        "start",
        "end",
        "bottom-start",
        "bottom-end",
      ].includes(value),
  },
  panelClass: { type: [String, Array], default: undefined },
  showBack: {
    type: [Boolean, String],
    default: false,
  },
  onSubmit: {
    type: Function,
    default: () => {},
  },
});

const emit = defineEmits(["back", "cancel", "close"]);

const modalRef = ref(null);
const dialogRef = ref(null);
const rendered = ref(props.visible);
let closeTimer = 0;

// 关闭过渡期间冻结标题、正文与按钮快照，避免调用方在 @close 清空状态时提前破坏布局。
const displayed = reactive({
  title: props.title,
  description: props.description,
  buttonText: props.buttonText,
  cancelText: props.cancelText,
  buttonMode: props.buttonMode,
  showBack: props.showBack,
});

watch(
  () => [
    props.visible,
    props.title,
    props.description,
    props.buttonText,
    props.cancelText,
    props.buttonMode,
    props.showBack,
  ],
  ([visible, title, description, buttonText, cancelText, buttonMode, showBack]) => {
    if (!visible) return;
    displayed.title = title;
    displayed.description = description;
    displayed.buttonText = buttonText;
    displayed.cancelText = cancelText;
    displayed.buttonMode = buttonMode;
    displayed.showBack = showBack;
  },
  { immediate: true, flush: "sync" },
);

const placementClass = computed(
  () => PLACEMENT_CLASSES[props.placement] ?? PLACEMENT_CLASSES.default,
);
const isSidePlacement = computed(() => SIDE_PLACEMENTS.has(props.placement));
const isConfirm = computed(() => displayed.buttonMode === "confirm");
const hasBack = computed(() => Boolean(displayed.showBack));
const resolvedBackLabel = computed(() =>
  typeof displayed.showBack === "string"
    ? localizeText(displayed.showBack)
    : localizeText("返回"),
);
const hasCancel = computed(() => Boolean(displayed.cancelText));
const resolvedCancelText = computed(() =>
  typeof displayed.cancelText === "string"
    ? localizeText(displayed.cancelText)
    : localizeText("取消"),
);

const indicateBlockedDismiss = () => animateBlockedDismiss(modalRef.value);

const scheduleUnmount = () => {
  if (import.meta.env.SSR) {
    rendered.value = false;
    return;
  }
  window.clearTimeout(closeTimer);
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    rendered.value = false;
    return;
  }
  closeTimer = window.setTimeout(() => {
    closeTimer = 0;
    if (!props.visible && !dialogRef.value?.open) {
      rendered.value = false;
    }
  }, MODAL_EXIT_DURATION_MS);
};

onBeforeUnmount(() => {
  if (!import.meta.env.SSR) window.clearTimeout(closeTimer);
  cancelBlockedDismissAnimation(modalRef.value);
});

const closeImmediately = () => {
  if (dialogRef.value?.open) {
    dialogRef.value.close();
  }
  scheduleUnmount();
  emit("close");
};
const modalClose = useModalClose({
  onClose: closeImmediately,
  shouldCloseFromFallback: () => !isConfirm.value && !hasBack.value,
  onBlockedFallback: () => {
    if (isConfirm.value) indicateBlockedDismiss();
    else if (hasBack.value) emit("back");
  },
});

const open = async () => {
  if (!import.meta.env.SSR) window.clearTimeout(closeTimer);
  rendered.value = true;
  await nextTick();
  const dialog = dialogRef.value;
  if (!props.visible || !dialog || dialog.open) return;

  // 确保首次挂载的 <dialog> 先完成闭合态样式计算，再进入 [open] 触发入场过渡。
  void dialog.offsetWidth;
  modalClose.activate();
  dialog.showModal();
};

const close = () => modalClose.requestClose();

const handleSubmit = () => {
  if (props.onSubmit() !== false) close();
};

const handleDismiss = () => {
  if (!dialogRef.value?.open) return;
  const openDialogs = [...document.querySelectorAll("dialog[open]")];
  if (openDialogs.length && openDialogs.at(-1) !== dialogRef.value) return;
  if (isConfirm.value) return indicateBlockedDismiss();
  if (hasBack.value) return emit("back");
  close();
};

const handleCancel = () => {
  emit("cancel");
  close();
};

const handleEscapeKeydown = (event) => {
  if (
    event.isComposing ||
    event.keyCode === 229 ||
    (!isConfirm.value && !hasBack.value)
  ) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();

  if (isConfirm.value) indicateBlockedDismiss();
  else emit("back");
};

const handleNativeCancel = (event) => {
  event.preventDefault();
  if (isConfirm.value) return indicateBlockedDismiss();
  if (hasBack.value) return emit("back");
  modalClose.requestPlatformClose();
};

onClickOutside(modalRef, handleDismiss);

watch(
  () => props.visible,
  (visible) => {
    if (visible) {
      void open();
      return;
    }
    if (modalClose.isActive()) {
      modalClose.discard({ close: false });
    }
    if (dialogRef.value?.open) {
      dialogRef.value.close();
    }
    if (rendered.value) {
      scheduleUnmount();
    }
  },
  { immediate: true },
);

defineExpose({
  open,
  close,
});
</script>
