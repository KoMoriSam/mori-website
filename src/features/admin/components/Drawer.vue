<template>
  <div class="drawer drawer-end">
    <input
      :id="drawerId"
      ref="toggleRef"
      type="checkbox"
      class="drawer-toggle"
      :checked="visible"
      :aria-label="title"
      @change="onToggleChange"
    />
    <div class="drawer-content min-w-0">
      <slot name="content" />
    </div>
    <div ref="sideRef" class="drawer-side z-drawer">
      <label
        :for="drawerId"
        class="drawer-overlay"
        :aria-label="t('common.modal.close')"
      ></label>
      <aside
        :aria-label="title"
        class="flex min-h-full w-full flex-col bg-base-100 text-base-content"
        :class="panelClass"
      >
        <header
          v-if="title || $slots.title || $slots['header-details']"
          class="sticky top-0 z-10 border-b border-base-300 bg-base-100 px-4 py-3 sm:px-5 sm:py-4"
        >
          <div class="flex min-w-0 items-start gap-2">
            <div class="min-w-0 flex-1">
              <slot name="title">
                <h2 class="font-serif text-lg leading-snug font-bold wrap-anywhere">
                  {{ title }}
                </h2>
              </slot>
            </div>
            <div class="flex shrink-0 items-center gap-0.5">
              <slot name="header-actions" />
              <label
                :for="drawerId"
                role="button"
                tabindex="0"
                class="btn btn-ghost btn-square btn-sm"
                :aria-label="t('common.modal.close')"
                @keydown.enter.prevent="requestClose"
                @keydown.space.prevent="requestClose"
              >
                <i class="ri-close-line text-base" aria-hidden="true"></i>
              </label>
            </div>
          </div>
          <slot name="header-details" />
        </header>

        <div class="flex-1" :class="bodyClass">
          <slot />
        </div>

        <footer
          v-if="$slots.footer"
          class="sticky bottom-0 z-10 border-t border-base-300 bg-base-100 px-4 py-2.5 sm:px-5 sm:py-3.5"
        >
          <slot name="footer" />
        </footer>
      </aside>
    </div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, useId, watch } from "vue";
import { useLocale } from "@/i18n";

const props = defineProps({
  visible: Boolean,
  title: { type: String, default: "" },
  busy: Boolean,
  panelClass: { type: [String, Array], default: "max-w-md" },
  bodyClass: { type: [String, Array], default: "p-4 sm:p-5" },
  scrollKey: { type: [String, Number], default: "" },
});
const emit = defineEmits(["close"]);

const { t } = useLocale();
const drawerId = useId();
const toggleRef = ref(null);
const sideRef = ref(null);

function requestClose() {
  if (props.busy) return;
  emit("close");
}

function onToggleChange(event) {
  if (event.target.checked) return;
  if (props.busy) {
    event.target.checked = true;
    return;
  }
  emit("close");
}

function onKeydown(event) {
  if (
    !props.visible ||
    props.busy ||
    event.key !== "Escape" ||
    event.isComposing ||
    event.keyCode === 229
  ) {
    return;
  }
  if (document.querySelector("dialog[open]")) return;
  emit("close");
}

watch(
  () => props.visible,
  (visible) => {
    if (toggleRef.value) toggleRef.value.checked = visible;
    if (visible && sideRef.value) sideRef.value.scrollTop = 0;
  },
);

watch(
  () => props.scrollKey,
  () => {
    if (sideRef.value) sideRef.value.scrollTop = 0;
  },
);

onMounted(() => {
  window.addEventListener("keydown", onKeydown);
});
onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKeydown);
});
</script>
