<template>
  <Teleport to="body">
    <div
      v-if="mounted"
      ref="hostRef"
      data-toast-layer
      popover="manual"
      class="pointer-events-none fixed inset-0 m-0 size-full max-h-none max-w-none overflow-visible border-0 bg-transparent p-0"
    >
      <div
        v-for="group in groupedToasts"
        :key="group.slot"
        :class="[
          'toast pointer-events-none *:pointer-events-auto items-end [&.toast-start]:items-start [&.toast-center]:items-center [&.toast-top]:mt-(--toast-top-offset) [&.toast-bottom]:mb-18 lg:[&.toast-bottom]:mb-2 lg:[&.toast-end]:me-2 z-toast mx-0 my-0',
          group.className,
        ]"
      >
        <TransitionGroup
          move-class="transition-transform duration-250 ease-out motion-reduce:transition-none"
        >
          <template v-for="toast in group.toasts">
            <aside
              v-if="toast.layout === 'card'"
              :key="toast.id"
              :role="toast.role || 'region'"
              :aria-label="toast.ariaLabel || toast.title || undefined"
              :class="[
                'card card-border card-sm w-md max-w-full border-base-300 bg-base-100/95 text-base-content shadow-md backdrop-blur-md transition-[opacity,scale] duration-300 ease-out motion-reduce:transition-none',
                { 'opacity-0 scale-95': toast.fading },
              ]"
            >
              <div class="card-body gap-3">
                <div class="flex items-start gap-2.5">
                  <i
                    v-if="toast.icon"
                    :class="[
                      toast.icon,
                      'mt-0.5 shrink-0 text-lg leading-none',
                      toast.iconClass || iconColors[toast.type] || 'text-primary',
                    ]"
                    aria-hidden="true"
                  ></i>
                  <div class="min-w-0 flex-1 space-y-1">
                    <h2 v-if="toast.title" class="text-sm font-semibold">
                      {{ toast.title }}
                    </h2>
                    <component :is="toast.body" v-if="toast.body" />
                    <p
                      v-else-if="toast.message"
                      class="text-xs leading-relaxed text-base-content/75 wrap-anywhere"
                    >
                      {{ toast.message }}
                    </p>
                  </div>
                  <button
                    v-if="toast.closable"
                    type="button"
                    :aria-label="localizeText('关闭')"
                    class="btn btn-circle btn-ghost btn-xs shrink-0 text-current"
                    @click="dismissToast(toast.id)"
                  >
                    <i class="ri-close-line" aria-hidden="true"></i>
                  </button>
                </div>

                <div
                  v-if="toast.actions?.length"
                  class="card-actions justify-end"
                >
                  <template
                    v-for="(action, index) in toast.actions"
                    :key="action.key ?? `${action.label}-${index}`"
                  >
                    <Tooltip
                      v-if="action.description"
                      trigger-class="inline-flex"
                      :as="action.to ? RouterLink : action.href ? 'a' : 'button'"
                      :to="action.to || undefined"
                      :href="action.href || undefined"
                      :text="action.description"
                      :aria-label="action.description"
                      :type="!action.to && !action.href ? 'button' : undefined"
                      :class="cardActionClass(action)"
                      @click="action.onClick?.()"
                    >
                      {{ action.label }}
                    </Tooltip>
                    <RouterLink
                      v-else-if="action.to"
                      :to="action.to"
                      :class="cardActionClass(action)"
                      @click="action.onClick?.()"
                    >
                      {{ action.label }}
                    </RouterLink>
                    <a
                      v-else-if="action.href"
                      :href="action.href"
                      :class="cardActionClass(action)"
                      @click="action.onClick?.()"
                    >
                      {{ action.label }}
                    </a>
                    <button
                      v-else
                      type="button"
                      :class="cardActionClass(action)"
                      @click="action.onClick?.()"
                    >
                      {{ action.label }}
                    </button>
                  </template>
                </div>
              </div>
            </aside>

            <div
              v-else
              :key="toast.id"
              v-toast-size
              :role="toast.role || 'alert'"
              :tabindex="canDismissBody(toast) ? 0 : undefined"
              @click="dismissBody($event, toast)"
              @keydown="dismissKey($event, toast)"
              :class="[
                'flex w-fit max-w-full items-center gap-1 overflow-hidden rounded-box border border-base-300 bg-base-100 px-3 py-2 text-sm text-base-content shadow-sm transition-[opacity,scale] duration-300 ease-out motion-reduce:transition-none sm:gap-2 sm:px-4 sm:py-3',
                {
                  'opacity-0 scale-95': toast.fading,
                  'cursor-pointer hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2':
                    canDismissBody(toast),
                  'pr-1.5 sm:pr-2': toast.closable,
                },
              ]"
            >
              <span
                v-if="toast.icon"
                class="grid size-4 shrink-0 place-items-center"
                aria-hidden="true"
              >
                <Transition
                  enter-active-class="transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none"
                  enter-from-class="scale-50 -rotate-45 opacity-0"
                  leave-active-class="transition-[opacity,transform] duration-150 ease-out motion-reduce:transition-none"
                  leave-to-class="scale-75 rotate-45 opacity-0"
                >
                  <i
                    :key="`${toast.type}:${toast.icon}`"
                    :class="[
                      toast.icon,
                      'col-start-1 row-start-1 inline-flex size-4 items-center justify-center text-base leading-none',
                      toast.iconClass || iconColors[toast.type],
                    ]"
                  ></i>
                </Transition>
              </span>
              <span
                data-toast-message
                class="min-w-0 flex-1 wrap-anywhere leading-6"
              >
                {{ toast.message }}
              </span>
              <div
                v-if="toast.actions?.length"
                class="flex shrink-0 flex-wrap items-center gap-1"
              >
                <Tooltip
                  v-for="(action, index) in toast.actions"
                  :key="action.key ?? `${action.label}-${index}`"
                  trigger-class="inline-flex"
                  :as="action.href ? 'a' : 'button'"
                  :href="action.href || undefined"
                  :text="action.description"
                  :aria-label="action.description"
                  :type="action.href ? undefined : 'button'"
                  class="btn btn-ghost btn-xs shrink-0"
                  @click="action.onClick?.()"
                >
                  {{ action.label }}
                </Tooltip>
              </div>
              <button
                v-if="toast.closable"
                type="button"
                :aria-label="localizeText('关闭')"
                class="btn btn-circle btn-ghost btn-xs shrink-0 text-current"
                @click="dismissToast(toast.id)"
              >
                <i class="ri-close-line" aria-hidden="true"></i>
              </button>
            </div>
          </template>
        </TransitionGroup>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { onMounted, ref, watch } from "vue";
import { RouterLink } from "vue-router";
import Tooltip from "@/ui/display/Tooltip.vue";
import { useToastState } from "@/core/composables/useToast";
import { useLocale } from "@/i18n";

const { text: localizeText } = useLocale();
const { allToasts, groupedToasts, frontSignal, dismissToast } = useToastState();

const mounted = ref(false);
const hostRef = ref(null);

onMounted(() => {
  mounted.value = true;
});

watch(
  [hostRef, () => allToasts.value.length, frontSignal],
  ([host, count, signal], [, , prevSignal]) => {
    if (!host?.showPopover) return;
    const isOpen = host.matches(":popover-open");
    if (count === 0) {
      if (isOpen) host.hidePopover();
      return;
    }
    if (
      signal !== prevSignal &&
      isOpen &&
      document.querySelector("dialog[open]")
    ) {
      host.hidePopover();
      host.showPopover();
      return;
    }
    if (!isOpen) host.showPopover();
  },
  { flush: "post" },
);

const iconColors = {
  info: "text-info",
  loading: "text-info",
  success: "text-success",
  error: "text-error",
  warning: "text-warning",
};

const actionVariants = {
  primary: "btn-primary",
  secondary: "btn-secondary",
  accent: "btn-accent",
  info: "btn-info",
  success: "btn-success",
  warning: "btn-warning",
  error: "btn-error",
  ghost: "btn-ghost",
  soft: "btn-soft",
  outline: "btn-outline",
};

const cardActionClass = (action) => [
  "btn btn-sm",
  actionVariants[action.variant],
  action.class,
];

// daisyUI 入场动画会缩放 toast，布局尺寸不能使用缩放后的几何边界。
const measureToast = (element) => {
  const style = getComputedStyle(element);
  return { width: parseFloat(style.width), height: parseFloat(style.height) };
};
const sizeTransitions = new WeakMap();
const vToastSize = {
  beforeUpdate(element) {
    const previous = sizeTransitions.get(element);
    const { width, height } = measureToast(element);
    previous?.animation?.cancel();
    previous?.restore?.();
    sizeTransitions.set(element, { width, height });
  },
  updated(element) {
    const previous = sizeTransitions.get(element);
    if (
      !previous ||
      !element.animate ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;

    const { width, height } = measureToast(element);
    if (
      Math.abs(width - previous.width) < 0.5 &&
      Math.abs(height - previous.height) < 0.5
    )
      return;

    // 按最终可用宽度排版文字，外壳伸缩时只裁切，不挤压内容。
    const message = element.querySelector("[data-toast-message]");
    if (!message) return;
    const messageWidth = getComputedStyle(message).width;
    const originalWidth = message.style.width;
    const originalFlex = message.style.flex;
    message.style.width = messageWidth;
    message.style.flex = "none";
    previous.restore = () => {
      message.style.width = originalWidth;
      message.style.flex = originalFlex;
    };

    previous.animation = element.animate(
      [
        { width: `${previous.width}px`, height: `${previous.height}px` },
        { width: `${width}px`, height: `${height}px` },
      ],
      { duration: 300, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
    previous.animation.onfinish = () => {
      previous.restore();
      previous.restore = null;
      previous.animation = null;
    };
  },
  beforeUnmount(element) {
    sizeTransitions.get(element)?.animation?.cancel();
    sizeTransitions.get(element)?.restore?.();
    sizeTransitions.delete(element);
  },
};

const interactive =
  'a,button,input,select,textarea,label,summary,[role],[tabindex],[contenteditable]:not([contenteditable="false"]),[data-toast-interactive]';
const canDismissBody = (toast) => !toast.closable && toast.type !== "loading";
const dismissBody = (event, toast) => {
  if (!canDismissBody(toast) || event.defaultPrevented) return;
  const path = event.composedPath();
  for (const element of path) {
    if (element === event.currentTarget) break;
    if (element.matches?.(interactive)) return;
  }
  dismissToast(toast.id);
};
const dismissKey = (event, toast) => {
  if (
    !canDismissBody(toast) ||
    event.defaultPrevented ||
    event.target !== event.currentTarget ||
    !["Enter", " "].includes(event.key)
  )
    return;
  event.preventDefault();
  dismissToast(toast.id);
};
</script>
