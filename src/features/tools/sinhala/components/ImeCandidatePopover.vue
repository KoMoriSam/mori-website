<template>
  <Popover
    ref="popoverRef"
    :label="translate('sinhala.ime.candidatesLabel')"
    placement="bottom"
    align="start"
    :gap="6"
    preserve-selection
    panel-class="p-1.5 max-w-[min(34rem,calc(100vw-1rem))] select-none"
  >
    <div
      v-if="renderedOverlay"
      class="flex flex-col"
      :class="{ 'min-w-36': renderedOverlay.candidates.length > 0 }"
    >
      <div
        v-if="renderedOverlay.label || renderedOverlay.badge"
        class="flex min-h-5 items-center gap-1.5"
        :class="{
          'mb-1 border-b border-base-300/70 pb-1':
            renderedOverlay.candidates.length > 0,
        }"
      >
        <span
          v-if="renderedOverlay.label"
          class="leading-5 text-base-content/70"
          :class="
            renderedOverlay.labelKind === 'sinhala'
              ? 'font-mono text-xs'
              : 'font-mono text-sm'
          "
        >
          {{ renderedOverlay.label }}
        </span>
        <span
          v-if="renderedOverlay.badge"
          class="leading-5 text-xs"
          :class="
            renderedOverlay.badgeVariant === 'muted'
              ? 'text-base-content/50'
              : 'font-mono text-base-content/70'
          "
        >
          {{ renderedOverlay.badge }}
        </span>
      </div>

      <div
        v-if="renderedOverlay.candidates.length > 0"
        role="listbox"
        :aria-label="translate('sinhala.ime.candidatesLabel')"
        class="flex flex-nowrap items-center gap-1 overflow-x-auto"
      >
        <button
          v-for="(candidate, index) in renderedOverlay.candidates"
          :key="candidate.id"
          type="button"
          role="option"
          :aria-selected="index === renderedOverlay.activeIndex"
          class="btn btn-sm shrink-0"
          :class="
            index === renderedOverlay.activeIndex
              ? 'btn-soft btn-primary'
              : 'btn-ghost font-normal'
          "
          @pointerdown.prevent
          @click="emit('select', index)"
        >
          <span
            v-if="renderedOverlay.showNumberKeys"
            class="font-mono text-xs opacity-60"
          >
            {{ index + 1 }}
          </span>
          <span
            :class="
              candidate.kind === 'latin'
                ? 'font-abhaya text-base'
                : 'font-abhaya text-base font-normal'
            "
          >
            {{ candidate.display }}
          </span>
        </button>
      </div>
    </div>
  </Popover>
</template>

<script setup>
import { nextTick, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import Popover from "@/ui/display/Popover.vue";
import { editableCaretRect } from "@/features/tools/sinhala/utils/editor";
import { useLocale } from "@/i18n";

const props = defineProps({
  overlay: { type: Object, default: null },
  editorEl: { type: Object, default: null },
  viewportEl: { type: Object, default: null },
});

const emit = defineEmits(["select"]);

const { t: translate } = useLocale();
const popoverRef = ref(null);
const renderedOverlay = shallowRef(null);

let positionToken = 0;
let scrollRaf = 0;
let scrollController = null;

function detachScrollListeners() {
  if (scrollRaf) {
    window.cancelAnimationFrame(scrollRaf);
    scrollRaf = 0;
  }
  scrollController?.abort();
  scrollController = null;
}

function scheduleReposition() {
  if (scrollRaf || !props.overlay || !props.editorEl) return;
  scrollRaf = window.requestAnimationFrame(() => {
    scrollRaf = 0;
    if (!props.overlay || !props.editorEl || !popoverRef.value?.isOpen()) {
      return;
    }
    const rect = editableCaretRect(props.editorEl, props.viewportEl);
    if (rect) {
      void popoverRef.value.show(rect, props.editorEl);
    }
  });
}

function attachScrollListeners() {
  detachScrollListeners();
  scrollController = new AbortController();
  const options = { passive: true, signal: scrollController.signal };
  window.addEventListener("scroll", scheduleReposition, options);
  props.viewportEl?.addEventListener("scroll", scheduleReposition, options);
}

async function syncPopover() {
  const token = ++positionToken;
  if (!props.overlay || !props.editorEl) {
    detachScrollListeners();
    popoverRef.value?.close({ restoreFocus: false });
    return;
  }

  renderedOverlay.value = props.overlay;
  await nextTick();
  if (token !== positionToken || !props.overlay || !props.editorEl) return;

  const rect = editableCaretRect(props.editorEl, props.viewportEl);
  if (!rect) {
    detachScrollListeners();
    popoverRef.value?.close({ restoreFocus: false });
    return;
  }

  attachScrollListeners();
  await popoverRef.value?.show(rect, props.editorEl);
}

watch(
  () => [props.overlay, props.editorEl, props.viewportEl],
  () => {
    void syncPopover();
  },
  { flush: "post" },
);

onBeforeUnmount(() => {
  detachScrollListeners();
});
</script>
