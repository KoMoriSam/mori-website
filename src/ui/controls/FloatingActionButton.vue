<template>
  <client-only>
    <div
      class="pointer-events-none fixed inset-0 z-float isolate overflow-x-clip"
    >
      <div
        v-if="hasActions"
        data-fab-scrim
        aria-hidden="true"
        class="absolute inset-0 z-0 bg-base-100/75 backdrop-blur-xs transition-opacity duration-200 motion-reduce:transition-none lg:hidden"
        :class="
          menuOpen
            ? 'pointer-events-auto opacity-100'
            : 'pointer-events-none opacity-0'
        "
        @mousedown.prevent
        @click.stop="closeMenu()"
      />

      <div
        v-if="!hasActions && mainOnClick"
        ref="fabRef"
        class="fab fab-shell absolute! inset-e-(--fab-right) bottom-(--fab-bottom) z-10"
        :class="[fabClass, !mainVisible && 'opacity-0 pointer-events-none']"
        :data-fab-tucked="isTuckedAnchor ? 'true' : undefined"
        :data-fab-collapsed="isCollapsedIntoAnchor ? 'true' : undefined"
        :data-fab-dragging="isDragging ? 'true' : undefined"
        :data-fab-progress-active="showProgressText ? 'true' : undefined"
        :inert="!mainVisible || isCollapsedIntoAnchor"
        :aria-hidden="!mainVisible || isCollapsedIntoAnchor || undefined"
        :style="fabShellStyle"
        @pointerenter="handlePointerEnter"
        @pointerleave="handlePointerLeave"
      >
        <div class="fab-single-row">
          <span
            aria-hidden="true"
            class="fab-single-label cursor-pointer touch-pan-y lg:hidden"
            @pointerdown="handleTriggerPointerDown"
            @pointermove="handlePointerMove"
            @pointerup="handlePointerUp"
            @pointercancel="handlePointerCancel"
            @click="handleMainClick"
          >
            {{ resolvedMainLabel }}
          </span>
          <Tooltip
            as="div"
            trigger-class=""
            activation-class="tooltip"
            class="tooltip-left"
            :disabled="isCompactViewport"
            :text="resolvedTriggerLabel"
          >
            <button
              type="button"
              :class="triggerClasses"
              :disabled="!mainVisible"
              :aria-label="resolvedTriggerLabel"
              @focusin="handleSingleFocusIn"
              @pointerdown="handleTriggerPointerDown"
              @pointermove="handlePointerMove"
              @pointerup="handlePointerUp"
              @pointercancel="handlePointerCancel"
              @click="handleMainClick"
            >
              <span
                v-if="hasMainProgress"
                aria-hidden="true"
                class="fab-progress radial-progress pointer-events-none absolute"
                :class="normalizedMainProgress <= 0 && 'opacity-0'"
                :style="mainProgressStyle"
              ></span>
              <span class="grid place-items-center" aria-hidden="true">
                <i
                  :class="[
                    mainIcon,
                    'fab-icon fab-icon-main col-start-1 row-start-1 text-2xl leading-none',
                  ]"
                ></i>
                <span
                  v-if="hasMainProgress"
                  class="fab-icon fab-icon-progress col-start-1 row-start-1 text-xs font-semibold tabular-nums leading-none"
                >
                  {{ formattedMainProgress }}
                </span>
                <i
                  class="ri-arrow-left-wide-line fab-icon fab-icon-tuck col-start-1 row-start-1 text-xl leading-none"
                ></i>
              </span>
            </button>
          </Tooltip>
        </div>
      </div>

      <div
        v-else
        ref="fabRef"
        class="fab fab-shell absolute! inset-e-(--fab-right) bottom-(--fab-bottom) z-10"
        :class="[fabClass, !mainVisible && 'opacity-0 pointer-events-none']"
        :data-fab-tucked="isTuckedAnchor ? 'true' : undefined"
        :data-fab-collapsed="isCollapsedIntoAnchor ? 'true' : undefined"
        :data-fab-dragging="isDragging ? 'true' : undefined"
        :inert="!mainVisible || isCollapsedIntoAnchor"
        :aria-hidden="!mainVisible || isCollapsedIntoAnchor || undefined"
        :style="fabShellStyle"
        @pointerenter="handlePointerEnter"
        @pointerleave="handlePointerLeave"
        @focusin="handleFabFocusIn"
        @focusout="handleFabFocusOut"
      >
        <div
          ref="multiTriggerRef"
          tabindex="0"
          role="button"
          :class="triggerClasses"
          :aria-label="resolvedTriggerLabel"
          :aria-expanded="menuOpen"
          @mousedown="handleMultiTriggerMouseDown"
          @pointerdown="handleTriggerPointerDown"
          @pointermove="handlePointerMove"
          @pointerup="handlePointerUp"
          @pointercancel="handlePointerCancel"
          @click="handleMultiTriggerClick"
        >
          <span class="grid place-items-center" aria-hidden="true">
            <i
              :class="[
                mainIcon,
                'fab-icon fab-icon-main col-start-1 row-start-1 text-2xl leading-none',
              ]"
            ></i>
            <i
              class="ri-arrow-left-wide-line fab-icon fab-icon-tuck col-start-1 row-start-1 text-xl leading-none"
            ></i>
          </span>
        </div>

        <div class="fab-close">
          <span
            aria-hidden="true"
            class="cursor-pointer lg:hidden"
            @click.stop="closeMenu()"
          >
            {{ translate("common.modal.close") }}
          </span>
          <button
            type="button"
            class="btn btn-circle btn-lg btn-error shadow-sm"
            :aria-label="translate('common.modal.close')"
            @click.stop="closeMenu()"
          >
            <i class="ri-close-large-fill text-2xl" aria-hidden="true"></i>
          </button>
        </div>

        <div
          v-for="(action, index) in actions"
          :key="action.key ?? `${action.label}-${index}`"
        >
          <label
            v-if="action.for"
            :for="action.disabled ? undefined : action.for"
            aria-hidden="true"
            class="lg:hidden"
            :class="action.disabled ? 'opacity-50' : 'cursor-pointer'"
            @click="handleActionClick(action)"
          >
            {{ action.label }}
          </label>
          <span
            v-else
            aria-hidden="true"
            class="lg:hidden"
            :class="action.disabled ? 'opacity-50' : 'cursor-pointer'"
            @click="handleActionClick(action)"
          >
            {{ action.label }}
          </span>

          <Tooltip
            as="div"
            trigger-class=""
            activation-class="tooltip"
            class="tooltip-left"
            :disabled="isCompactViewport"
            :text="action.label"
          >
            <label
              v-if="action.for"
              :for="action.disabled ? undefined : action.for"
              :aria-disabled="action.disabled || undefined"
              :class="[
                'btn btn-lg btn-circle shadow-sm',
                action.buttonClass,
              ]"
              @click="handleActionClick(action)"
            >
              <i :class="[action.icon, 'text-2xl']" aria-hidden="true"></i>
            </label>

            <button
              v-else
              type="button"
              :disabled="action.disabled"
              :aria-label="action.label"
              :class="[
                'btn btn-lg btn-circle shadow-sm',
                action.buttonClass,
              ]"
              @click="handleActionClick(action)"
            >
              <i :class="[action.icon, 'text-2xl']" aria-hidden="true"></i>
            </button>
          </Tooltip>
        </div>
      </div>
    </div>
  </client-only>
</template>

<script setup>
import { computed, ref } from "vue";
import { useMediaQuery } from "@vueuse/core";

import Tooltip from "@/ui/display/Tooltip.vue";
import { useAutoTuckFab } from "@/core/composables/layout/useAutoTuckFab";
import { useLocale } from "@/i18n";

const { t: translate, text: localizeText } = useLocale();

const props = defineProps({
  actions: {
    type: Array,
    default: () => [],
  },
  mainIcon: {
    type: String,
    default: "ri-more-2-fill",
  },
  mainButtonClass: {
    type: String,
    default: "btn-primary btn-soft",
  },
  mainShapeClass: {
    type: String,
    default: "btn-circle",
  },
  mainLabel: {
    type: String,
    default: "",
  },
  mainOnClick: {
    type: Function,
    default: undefined,
  },
  mainVisible: {
    type: Boolean,
    default: true,
  },
  mainProgress: {
    type: [Number, Object],
    default: null,
  },
  fabClass: {
    type: String,
    default: "",
  },
  autoTuck: {
    type: Boolean,
    default: true,
  },
});

const fabRef = ref(null);
const multiTriggerRef = ref(null);
const isCompactViewport = useMediaQuery("(max-width: 1023px)");

const hasActions = computed(() => props.actions.length > 0);
const mainProgressRaw = computed(() =>
  typeof props.mainProgress === "object" && props.mainProgress !== null
    ? props.mainProgress.value
    : props.mainProgress,
);
const hasMainProgress = computed(
  () =>
    mainProgressRaw.value !== null &&
    mainProgressRaw.value !== undefined &&
    Number.isFinite(Number(mainProgressRaw.value)),
);
const normalizedMainProgress = computed(() =>
  hasMainProgress.value
    ? Math.min(100, Math.max(0, Number(mainProgressRaw.value)))
    : 0,
);
const mainProgressActive = computed(
  () =>
    typeof props.mainProgress === "object" &&
    props.mainProgress !== null &&
    Boolean(props.mainProgress.active),
);
const formattedMainProgress = computed(
  () => `${Math.round(normalizedMainProgress.value)}%`,
);
const mainProgressStyle = computed(() => ({
  "--value": normalizedMainProgress.value,
}));
const resolvedMainLabel = computed(() =>
  props.mainLabel
    ? localizeText(props.mainLabel)
    : translate("common.fab.actions"),
);

function focusMainTrigger() {
  multiTriggerRef.value?.focus({ preventScroll: true });
}

const {
  isTucked,
  isTuckedAnchor,
  isCollapsedIntoAnchor,
  menuOpen,
  isDragging,
  dragX,
  stackIndex,
  setMenuOpen,
  closeMenu,
  wake,
  handleScrollDelta,
  wakeAfterScroll,
  consumeSuppressedClick,
  handlePointerEnter,
  handlePointerLeave,
  handleTriggerPointerDown,
  handlePointerMove,
  handlePointerUp,
  handlePointerCancel,
} = useAutoTuckFab({
  enabled: () => props.autoTuck,
  hasActions,
  visible: () => props.mainVisible,
  fabRef,
  onRequestOpen: focusMainTrigger,
});

defineExpose({ handleScrollDelta, wakeAfterScroll });

const resolvedTriggerLabel = computed(() =>
  isTuckedAnchor.value
    ? translate("common.fab.actions")
    : resolvedMainLabel.value,
);
const showProgressText = computed(
  () => hasMainProgress.value && mainProgressActive.value && !isTucked.value,
);
const triggerClasses = computed(() => [
  "fab-trigger btn btn-lg relative touch-pan-y shadow-sm",
  isTuckedAnchor.value
    ? "btn-square btn-soft border-base-300"
    : [props.mainShapeClass, props.mainButtonClass],
]);
const fabShellStyle = computed(() => {
  const style = {};
  if (dragX.value) style["--fab-drag-x"] = `${dragX.value}px`;
  if (stackIndex.value > 0) style["--fab-stack-index"] = stackIndex.value;
  return Object.keys(style).length ? style : undefined;
});

function handleMainClick() {
  if (consumeSuppressedClick()) return;
  if (!props.mainVisible) return;
  if (isTucked.value) {
    wake({ open: false });
    return;
  }
  props.mainOnClick?.();
}

function handleSingleFocusIn(event) {
  if (!isTucked.value) return;
  if (
    event.target instanceof Element &&
    event.target.matches(":focus-visible")
  ) {
    wake({ open: false });
  }
}

function handleMultiTriggerMouseDown(event) {
  // 贴边态点击先走滑出还原动效，再聚焦展开菜单，避免未滑出就立刻切到展开态。
  if (isTucked.value) event.preventDefault();
}

function handleMultiTriggerClick() {
  if (consumeSuppressedClick()) return;
  if (!props.mainVisible) return;
  if (isTucked.value) {
    wake({ open: true });
    return;
  }
  focusMainTrigger();
}

function handleActionClick(action) {
  if (action.disabled) return;
  action.onClick?.();
  closeMenu();
}

function handleFabFocusIn() {
  if (!hasActions.value) return;
  setMenuOpen(true);
}

function handleFabFocusOut(event) {
  if (!hasActions.value) return;
  const nextTarget = event.relatedTarget;
  if (nextTarget instanceof Node && fabRef.value?.contains(nextTarget)) return;
  setMenuOpen(false);
}
</script>

<style scoped>
.fab-shell {
  --fab-right: 1rem;
  --fab-bottom: calc(2rem + env(safe-area-inset-bottom));
  --fab-stack-step: calc(var(--size-field, 0.25rem) * 12 + 0.5rem);
  --fab-offset-y: calc(var(--fab-stack-index, 0) * var(--fab-stack-step) * -1);
  transform-origin: right bottom;
  transform: translate(var(--fab-drag-x, 0px), var(--fab-offset-y));
  transition:
    transform 280ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

@media (width >= 64rem) {
  .fab-shell {
    --fab-right: 1.5rem;
    --fab-bottom: 3rem;
  }
}

.fab-shell[data-fab-tucked="true"] {
  transform: translate(
    calc(var(--fab-right) + var(--fab-drag-x, 0px)),
    var(--fab-offset-y)
  );
}

.fab-shell[data-fab-collapsed="true"] {
  transform: translate(calc(var(--fab-right) + var(--fab-drag-x, 0px)), 0px)
    scale(0.75);
  opacity: 0;
  pointer-events: none;
}

.fab-shell > :nth-child(7) {
  transition-delay: 150ms;
}

.fab-shell > :nth-child(8) {
  transition-delay: 180ms;
}

.fab-trigger {
  transition-property:
    width, border-radius, opacity, visibility, rotate, color, background-color,
    border-color, box-shadow;
  transition-duration: 280ms;
  transition-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
}

/* 覆盖 DaisyUI btn-circle 的无限大圆角值，确保圆形与贴边形态间圆角逐帧平滑插值 */
.fab-trigger.btn-circle {
  border-radius: 1.5rem;
}

.fab-shell[data-fab-tucked="true"] .fab-trigger {
  width: 1.75rem;
  border-start-end-radius: 0;
  border-end-end-radius: 0;
  border-inline-end-width: 0;
}

/* 贴边收窄时向左与上下扩展隐形触控热区，不影响视觉体积 */
.fab-shell[data-fab-tucked="true"] .fab-trigger::before {
  content: "";
  position: absolute;
  inset-block: -0.5rem;
  inset-inline-start: -1rem;
  inset-inline-end: 0;
}

.fab-progress {
  --thickness: 3px;
  --fab-ring-offset: calc((var(--thickness) + var(--border, 1px)) * -0.5);
  --size: calc(
    var(--size-field, 0.25rem) * 12 + var(--thickness) - var(--border, 1px)
  );
  position: absolute;
  top: var(--fab-ring-offset);
  inset-inline-end: var(--fab-ring-offset);
  transition: opacity 180ms cubic-bezier(0.22, 1, 0.36, 1);
}

.fab-progress::before {
  background: conic-gradient(currentColor var(--radialprogress), #0000 0);
}

.fab-progress::after {
  display: none;
}

.fab-shell[data-fab-tucked="true"] .fab-progress {
  opacity: 0;
}

.fab-single-row {
  pointer-events: none;
}

.fab-single-row > * {
  pointer-events: auto;
}

.fab-single-label {
  transition:
    opacity 200ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
}

.fab-shell[data-fab-tucked="true"] .fab-single-label {
  opacity: 0;
  transform: translateX(0.5rem);
  pointer-events: none;
}

.fab-icon {
  transition:
    opacity 200ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
}

.fab-icon-tuck {
  opacity: 0;
  transform: scale(0.7);
}

.fab-icon-progress {
  opacity: 0;
  transform: scale(0.75);
}

.fab-shell[data-fab-progress-active="true"] .fab-icon-main {
  opacity: 0;
  transform: scale(0.75);
}

.fab-shell[data-fab-progress-active="true"] .fab-icon-progress {
  opacity: 1;
  transform: scale(1);
}

.fab-shell[data-fab-tucked="true"] .fab-icon-main,
.fab-shell[data-fab-tucked="true"] .fab-icon-progress {
  opacity: 0;
  transform: scale(0.7);
}

.fab-shell[data-fab-tucked="true"] .fab-icon-tuck {
  opacity: 1;
  transform: scale(1);
}

.fab-shell[data-fab-dragging="true"],
.fab-shell[data-fab-dragging="true"] .fab-trigger,
.fab-shell[data-fab-dragging="true"] .fab-single-label {
  transition: none;
}

@media (prefers-reduced-motion: reduce) {
  .fab-shell,
  .fab-trigger,
  .fab-single-label,
  .fab-progress,
  .fab-icon {
    transition: none;
  }
}
</style>
