<template>
  <div
    class="alert alert-soft alert-horizontal leading-6 text-start"
    :class="[tone.alert, banner.dismissible ? 'grid-cols-[minmax(0,1fr)_auto]' : 'grid-cols-1']"
  >
    <div
      ref="collapse"
      class="grid min-w-0 grid-cols-[1rem_minmax(0,1fr)] gap-x-3 rounded-none"
      :class="foldable ? 'collapse collapse-arrow' : 'grid-rows-[1lh]'"
    >
      <input
        v-if="foldable"
        v-model="expanded"
        type="checkbox"
        class="col-span-full h-lh p-0"
        :aria-controls="bodyId"
        :aria-expanded="expanded"
        :aria-label="t(expanded ? 'common.banner.collapse' : 'common.banner.expand')"
      />
      <div
        ref="title"
        class="col-span-full row-start-1 flex h-lh items-center p-0"
        :class="{ 'collapse-title after:end-1': foldable }"
        :style="{ maxWidth: titleWidth }"
      >
        <i :class="tone.icon" class="text-base" aria-hidden="true"></i>
      </div>
      <div
        :id="bodyId"
        class="col-start-2 row-span-full min-h-0 min-w-0 overflow-clip p-0"
        :class="{ 'collapse-content me-6 pointer-events-none relative z-2 [content-visibility:visible]': foldable }"
        :inert="preview"
      >
        <div ref="content" class="flow-root [&_:is(a,button,input,summary)]:pointer-events-auto">
          <SiteMessage
            :markdown="banner.markdown"
            class="banner-copy"
            :class="{ 'single-line': singleLine }"
            @ready="onReady"
          />
        </div>
      </div>
    </div>
    <div v-if="banner.dismissible" class="flex h-lh items-center self-start">
      <button
        type="button"
        class="btn btn-ghost btn-circle btn-xs"
        :aria-label="t('common.modal.close')"
        :disabled="preview"
        @click="emit('dismiss')"
      >
        <i class="ri-close-line text-base" aria-hidden="true"></i>
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, ref, useId, watch } from "vue";
import { useResizeObserver } from "@vueuse/core";
import { useLayoutMotion } from "@/core/composables/layout/useLayoutMotion";
import { useLocale } from "@/i18n";
import SiteMessage from "./SiteMessage.vue";

const props = defineProps({
  banner: { type: Object, required: true },
  preview: Boolean,
});
const emit = defineEmits(["ready", "dismiss"]);
const { t } = useLocale();
const tones = {
  info: { alert: "alert-info", icon: "ri-information-line" },
  warning: { alert: "alert-warning", icon: "ri-alert-line" },
  error: { alert: "alert-error", icon: "ri-error-warning-line" },
};
const tone = computed(() => tones[props.banner.tone]);
const bodyId = useId();
const collapse = ref(null);
const title = ref(null);
const content = ref(null);
const expanded = ref(false);
const singleLine = ref(true);
const foldable = ref(false);
const titleWidth = ref("");
let clippedControls = [];
const motion = useLayoutMotion({ pauseEffects: false });

function measure() {
  const firstRowHeight = title.value.offsetHeight;
  const bounds = content.value.getBoundingClientRect();
  const first = content.value.querySelector(".banner-copy > :first-child");
  foldable.value = bounds.height > firstRowHeight + 1 ||
    Boolean(first && first.scrollWidth > first.clientWidth);
  if (!foldable.value) expanded.value = false;
  // 原生箭头跟随标题末端，标题只占首段所需的宽度。
  const end = first?.getBoundingClientRect().right ?? bounds.right;
  titleWidth.value = foldable.value
    ? `calc(${end - title.value.getBoundingClientRect().left}px + 1.5rem)`
    : "";
  const controls = content.value.querySelectorAll("a, button, input, summary, [tabindex]");
  clippedControls = Array.from(controls).filter((control) => {
    const rect = control.getBoundingClientRect();
    return rect.top >= bounds.top + firstRowHeight || rect.left >= bounds.right || rect.right <= bounds.left;
  });
  for (const control of controls) control.inert = false;
  updateFocus();
}

function updateFocus() {
  for (const control of clippedControls) control.inert = !expanded.value;
}

function onReady() {
  measure();
  emit("ready");
}

useResizeObserver(content, measure);
watch(expanded, async (open, _previous, onCleanup) => {
  let current = true;
  onCleanup(() => { current = false; });
  updateFocus();
  // 收起时保留全文排版，让 DaisyUI 先完成网格高度过渡。
  if (open) singleLine.value = false;
  await nextTick();
  if (!current) return;
  const transition = collapse.value.getAnimations?.().find(
    (animation) => animation.transitionProperty === "grid-template-rows",
  );
  const settle = () => {
    if (current) singleLine.value = !open;
  };
  if (transition) motion.track(transition, settle);
  else settle();
});
watch(() => props.banner.reminderId, () => { expanded.value = false; });
</script>

<style scoped>
.banner-copy > :deep(:first-child) {
  width: fit-content;
  max-width: 100%;
}

.single-line > :deep(:first-child) {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
</style>

