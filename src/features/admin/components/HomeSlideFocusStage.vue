<template>
  <div class="space-y-3">
    <div
      ref="stageRef"
      class="relative mx-auto aspect-4/5 w-full max-w-70 overflow-hidden rounded-box border border-base-300 bg-base-200 select-none touch-none"
      :class="slide.src && !imageBroken ? 'cursor-crosshair' : ''"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
    >
      <ContentImage
        v-if="slide.src"
        :src="slide.src"
        :alt="description || location || slide.id"
        sizes="280px"
        layout="fill"
        class="size-full"
        :img-attrs="{
          style: slideImageStyle(slide),
          draggable: false,
          class: 'pointer-events-none',
        }"
        @load="handleImageLoad"
        @error="handleImageError"
      />
      <div
        v-else
        class="grid size-full place-items-center p-5 text-center text-xs text-base-content/55"
      >
        <div class="space-y-1.5">
          <i class="ri-image-2-line text-3xl opacity-60" aria-hidden="true"></i>
          <p>{{ t("admin.homeSlides.noImageYet") }}</p>
        </div>
      </div>

      <span
        v-if="slide.src && !imageBroken"
        aria-hidden="true"
        class="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 transition-transform duration-75"
        :class="dragging ? 'scale-110' : ''"
        :style="{ left: `${slide.focusX}%`, top: `${slide.focusY}%` }"
      >
        <span
          class="grid size-7 place-items-center rounded-full border-2 border-white bg-black/35 shadow-md ring-1 ring-black/45"
        >
          <span class="size-1.5 rounded-full bg-white shadow-xs"></span>
        </span>
      </span>

      <template v-if="slide.src && !imageBroken">
        <div
          aria-hidden="true"
          class="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-linear-to-t from-black/65 via-black/30 to-transparent"
        ></div>
        <div
          class="pointer-events-none absolute inset-x-2.5 bottom-2 text-right text-white drop-shadow-xs"
        >
          <p
            v-if="description"
            class="line-clamp-2 font-serif text-xs leading-snug text-white/95"
          >
            {{ description }}
          </p>
          <p
            v-if="location || year"
            class="mt-0.5 flex items-center justify-end gap-2 text-xs text-white/80"
          >
            <span v-if="location">{{ location }}</span>
            <span v-if="year" class="font-mono">{{ year }}</span>
          </p>
        </div>
      </template>
    </div>

    <div
      class="mx-auto max-w-70 space-y-2.5 rounded-box border border-base-300/80 bg-base-200/35 p-3"
    >
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs font-medium text-base-content/75">{{
          t("admin.homeSlides.scale")
        }}</span>
        <div class="flex items-center gap-2">
          <span class="font-mono text-xs tabular-nums text-base-content/75"
            >{{ slide.scale }}%</span
          >
          <button
            type="button"
            class="btn btn-ghost btn-xs"
            :disabled="
              slide.focusX === 43 && slide.focusY === 50 && slide.scale === 100
            "
            @click="resetFraming"
          >
            {{ t("admin.homeSlides.resetFocus") }}
          </button>
        </div>
      </div>
      <input
        v-model.number="slide.scale"
        type="range"
        :min="SLIDE_SCALE_MIN"
        :max="SLIDE_SCALE_MAX"
        class="range range-xs range-primary w-full"
        :aria-label="t('admin.homeSlides.scale')"
      />
      <div class="grid grid-cols-2 gap-2 pt-0.5">
        <label class="input input-xs validator bg-base-100">
          <span class="font-mono text-base-content/55">X</span>
          <input
            :value="slide.focusX"
            type="number"
            min="0"
            max="100"
            required
            class="min-w-0 grow text-right font-mono [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            :aria-label="t('admin.homeSlides.focusX')"
            @input="setCoordinate('focusX', $event.target.value)"
          />
          <span class="text-base-content/45">%</span>
        </label>
        <label class="input input-xs validator bg-base-100">
          <span class="font-mono text-base-content/55">Y</span>
          <input
            :value="slide.focusY"
            type="number"
            min="0"
            max="100"
            required
            class="min-w-0 grow text-right font-mono [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            :aria-label="t('admin.homeSlides.focusY')"
            @input="setCoordinate('focusY', $event.target.value)"
          />
          <span class="text-base-content/45">%</span>
        </label>
      </div>
      <div class="grid grid-cols-2 gap-2 pt-1">
        <button
          type="button"
          class="btn btn-outline btn-xs border-base-300 bg-base-100"
          :disabled="uploading"
          @click="emit('replace')"
        >
          <i class="ri-upload-line text-xs" aria-hidden="true"></i>
          {{ t("admin.homeSlides.replaceUpload") }}
        </button>
        <button
          type="button"
          class="btn btn-outline btn-xs border-base-300 bg-base-100"
          @click="emit('pick-library')"
        >
          <i class="ri-folder-image-line text-xs" aria-hidden="true"></i>
          {{ t("admin.homeSlides.pickFromLibrary") }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, watch } from "vue";
import ContentImage from "@/ui/display/ContentImage.vue";
import { useLocale } from "@/i18n";
import {
  SLIDE_SCALE_MAX,
  SLIDE_SCALE_MIN,
  slideImageStyle,
} from "../../../../shared/media.js";

const props = defineProps({
  slide: { type: Object, required: true },
  uploading: { type: Boolean, default: false },
  description: { type: String, default: "" },
  location: { type: String, default: "" },
  year: { type: String, default: null },
});

const emit = defineEmits(["replace", "pick-library"]);
const { t } = useLocale();
const stageRef = ref(null);
const dragging = ref(false);
const imageBroken = ref(false);

watch(
  () => props.slide?.src,
  () => {
    imageBroken.value = false;
  },
);

function handleImageLoad() {
  imageBroken.value = false;
}

function handleImageError() {
  imageBroken.value = true;
}

function updateFocus(event) {
  const rect = stageRef.value?.getBoundingClientRect();
  if (!rect?.width || !rect.height) return;
  const x = Math.round(((event.clientX - rect.left) / rect.width) * 100);
  const y = Math.round(((event.clientY - rect.top) / rect.height) * 100);
  props.slide.focusX = Math.min(100, Math.max(0, x));
  props.slide.focusY = Math.min(100, Math.max(0, y));
}

function onPointerDown(event) {
  if (!props.slide.src || imageBroken.value || event.button !== 0) return;
  event.currentTarget.setPointerCapture?.(event.pointerId);
  dragging.value = true;
  updateFocus(event);
}

function onPointerMove(event) {
  if (dragging.value) updateFocus(event);
}

function onPointerUp(event) {
  if (!dragging.value) return;
  dragging.value = false;
  event.currentTarget.releasePointerCapture?.(event.pointerId);
}

function setCoordinate(field, raw) {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return;
  props.slide[field] = Math.min(100, Math.max(0, Math.round(parsed)));
}

function resetFraming() {
  props.slide.focusX = 43;
  props.slide.focusY = 50;
  props.slide.scale = SLIDE_SCALE_MIN;
}
</script>
