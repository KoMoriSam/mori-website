<template>
  <Modal
    :visible="visible"
    :title="t('account.avatar.cropTitle')"
    button-mode="close"
    panel-class="max-w-md"
    @close="handleClose"
  >
    <template #description>
      <div class="space-y-4">
        <div
          ref="stageRef"
          tabindex="0"
          role="application"
          :aria-label="t('account.avatar.cropStageLabel')"
          class="relative mx-auto aspect-square w-full max-w-72 overflow-hidden rounded-box bg-neutral select-none touch-none outline-none focus-visible:ring-2 focus-visible:ring-primary"
          :class="dragging ? 'cursor-grabbing' : 'cursor-grab'"
          @pointerdown="onPointerDown"
          @pointermove="onPointerMove"
          @pointerup="onPointerUp"
          @pointercancel="onPointerUp"
          @wheel.prevent="onWheel"
          @keydown="onKeydown"
        >
          <img
            v-if="objectUrl"
            ref="imageRef"
            :src="objectUrl"
            alt=""
            draggable="false"
            class="pointer-events-none absolute top-1/2 left-1/2 max-w-none will-change-transform"
            :style="stageImageStyle"
            @load="onImageLoad"
            @error="onImageError"
          />

          <svg
            class="pointer-events-none absolute inset-0 h-full w-full"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <mask :id="maskId">
                <rect width="100" height="100" fill="white" />
                <circle cx="50" cy="50" :r="CROP_RADIUS_PCT" fill="black" />
              </mask>
            </defs>
            <rect
              width="100"
              height="100"
              fill="rgba(0, 0, 0, 0.56)"
              :mask="`url(#${maskId})`"
            />
            <g
              v-if="dragging"
              stroke="rgba(255, 255, 255, 0.35)"
              stroke-width="0.35"
            >
              <line x1="35.67" y1="7" x2="35.67" y2="93" />
              <line x1="64.33" y1="7" x2="64.33" y2="93" />
              <line x1="7" y1="35.67" x2="93" y2="35.67" />
              <line x1="7" y1="64.33" x2="93" y2="64.33" />
            </g>
            <circle
              cx="50"
              cy="50"
              :r="CROP_RADIUS_PCT"
              fill="none"
              stroke="rgba(255, 255, 255, 0.85)"
              stroke-width="0.7"
            />
          </svg>

          <div
            v-if="!ready && !decodeError"
            class="absolute inset-0 grid place-items-center bg-neutral/80"
          >
            <span
              class="loading loading-spinner loading-md text-neutral-content"
              aria-hidden="true"
            ></span>
          </div>
        </div>

        <p
          v-if="decodeError"
          role="alert"
          class="text-center text-sm text-error"
        >
          {{ t("account.errors.mediaInvalidFile") }}
        </p>

        <div class="flex items-center gap-3">
          <i
            class="ri-zoom-out-line text-base text-base-content/60"
            aria-hidden="true"
          ></i>
          <input
            v-model.number="zoom"
            type="range"
            :min="MIN_ZOOM"
            :max="MAX_ZOOM"
            step="0.01"
            class="range range-xs range-primary flex-1"
            :aria-label="t('account.avatar.zoom')"
            :disabled="!ready || saving"
          />
          <i
            class="ri-zoom-in-line text-base text-base-content/60"
            aria-hidden="true"
          ></i>
          <span
            class="w-11 text-right font-mono text-xs tabular-nums text-base-content/70"
          >
            {{ Math.round(zoom * 100) }}%
          </span>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 min-h-9">
          <div class="flex items-center gap-2">
            <div
              class="relative size-10 shrink-0 overflow-hidden rounded-full border border-base-300 bg-base-200"
              aria-hidden="true"
            >
              <img
                v-if="ready && objectUrl"
                :src="objectUrl"
                alt=""
                draggable="false"
                class="pointer-events-none absolute top-1/2 left-1/2 max-w-none"
                :style="previewImageStyle"
              />
            </div>
            <div class="flex items-center gap-1">
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                :disabled="!ready || saving"
                @click="rotateRight"
              >
                <i class="ri-clockwise-line text-base" aria-hidden="true"></i>
                {{ t("account.avatar.rotate") }}
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                :disabled="!ready || saving || isDefaultTransform"
                @click="resetTransform"
              >
                <i class="ri-restart-line text-base" aria-hidden="true"></i>
                {{ t("account.avatar.resetCrop") }}
              </button>
            </div>
          </div>

          <button
            type="button"
            class="btn btn-ghost btn-sm"
            :disabled="saving"
            @click="emit('reselect')"
          >
            <i class="ri-image-add-line text-base" aria-hidden="true"></i>
            {{ t("account.avatar.reselect") }}
          </button>
        </div>
      </div>
    </template>

    <template #actions>
      <button type="button" class="btn" :disabled="saving" @click="handleClose">
        {{ t("common.modal.cancel") }}
      </button>
      <button
        type="button"
        class="btn btn-primary"
        :disabled="!ready || saving"
        @click="exportAndSave"
      >
        <span
          v-if="saving"
          class="loading loading-spinner loading-sm"
          aria-hidden="true"
        ></span>
        {{ t("account.avatar.apply") }}
      </button>
    </template>
  </Modal>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from "vue";
import Modal from "@/ui/overlay/Modal.vue";
import { useLocale } from "@/i18n";
import { AVATAR_MAX_BYTES, AVATAR_TARGET_SIZE } from "../../../../shared/media.js";

const CROP_RATIO = 0.86;
const CROP_RADIUS_PCT = (CROP_RATIO * 100) / 2;
const PREVIEW_PX = 40;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3;

const props = defineProps({
  visible: Boolean,
  file: { type: Object, default: null },
  saving: Boolean,
});
const emit = defineEmits(["close", "save", "reselect"]);

const { t } = useLocale();
const maskId = `avatar-crop-mask-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;

const stageRef = ref(null);
const imageRef = ref(null);
const objectUrl = ref("");
const ready = ref(false);
const decodeError = ref(false);
const naturalW = ref(0);
const naturalH = ref(0);
const stageSize = ref(288);
const zoom = ref(1);
const rotation = ref(0);
const offsetX = ref(0);
const offsetY = ref(0);
const dragging = ref(false);

const pointers = new Map();
let dragOrigin = null;
let pinchOrigin = null;
let resizeObserver = null;

function revokeUrl() {
  if (objectUrl.value) {
    URL.revokeObjectURL(objectUrl.value);
    objectUrl.value = "";
  }
}

function measureStage() {
  const width = stageRef.value?.clientWidth;
  if (width && width > 0) stageSize.value = width;
}

const cropDiameter = computed(() => stageSize.value * CROP_RATIO);
const effectiveW = computed(() =>
  rotation.value % 180 === 0 ? naturalW.value : naturalH.value,
);
const effectiveH = computed(() =>
  rotation.value % 180 === 0 ? naturalH.value : naturalW.value,
);
const baseScale = computed(() => {
  const shortest = Math.min(effectiveW.value, effectiveH.value);
  return shortest > 0 ? cropDiameter.value / shortest : 1;
});
const renderScale = computed(() => baseScale.value * zoom.value);

const isDefaultTransform = computed(
  () =>
    zoom.value === 1 &&
    rotation.value === 0 &&
    offsetX.value === 0 &&
    offsetY.value === 0,
);

function clampOffset(x, y) {
  const drawW = effectiveW.value * renderScale.value;
  const drawH = effectiveH.value * renderScale.value;
  const maxX = Math.max(0, (drawW - cropDiameter.value) / 2);
  const maxY = Math.max(0, (drawH - cropDiameter.value) / 2);
  return {
    x: Math.min(maxX, Math.max(-maxX, x)),
    y: Math.min(maxY, Math.max(-maxY, y)),
  };
}

function applyOffset(x, y) {
  const clamped = clampOffset(x, y);
  offsetX.value = clamped.x;
  offsetY.value = clamped.y;
}

const stageImageStyle = computed(() => {
  if (!ready.value) return { opacity: 0 };
  return {
    width: `${naturalW.value}px`,
    height: `${naturalH.value}px`,
    transform: `translate(-50%, -50%) translate(${offsetX.value}px, ${offsetY.value}px) rotate(${rotation.value}deg) scale(${renderScale.value})`,
  };
});

const previewImageStyle = computed(() => {
  const ratio = cropDiameter.value > 0 ? PREVIEW_PX / cropDiameter.value : 1;
  return {
    width: `${naturalW.value}px`,
    height: `${naturalH.value}px`,
    transform: `translate(-50%, -50%) translate(${offsetX.value * ratio}px, ${offsetY.value * ratio}px) rotate(${rotation.value}deg) scale(${renderScale.value * ratio})`,
  };
});

function resetTransform() {
  zoom.value = 1;
  rotation.value = 0;
  offsetX.value = 0;
  offsetY.value = 0;
}

function rotateRight() {
  rotation.value = (rotation.value + 90) % 360;
  const prevX = offsetX.value;
  const prevY = offsetY.value;
  applyOffset(-prevY, prevX);
}

watch(zoom, () => {
  if (ready.value) applyOffset(offsetX.value, offsetY.value);
});

watch(stageSize, () => {
  if (ready.value) applyOffset(offsetX.value, offsetY.value);
});

watch(
  () => props.file,
  (file) => {
    revokeUrl();
    ready.value = false;
    decodeError.value = false;
    naturalW.value = 0;
    naturalH.value = 0;
    resetTransform();
    if (file) {
      objectUrl.value = URL.createObjectURL(file);
    }
  },
  { immediate: true },
);

watch(
  () => props.visible,
  async (visible) => {
    resizeObserver?.disconnect();
    resizeObserver = null;
    if (!visible) return;
    await nextTick();
    measureStage();
    if (stageRef.value && typeof ResizeObserver === "function") {
      resizeObserver = new ResizeObserver(measureStage);
      resizeObserver.observe(stageRef.value);
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  revokeUrl();
});

function onImageLoad(event) {
  const img = event.target;
  naturalW.value = img.naturalWidth;
  naturalH.value = img.naturalHeight;
  measureStage();
  resetTransform();
  ready.value = true;
}

function onImageError() {
  ready.value = false;
  decodeError.value = true;
}

function pointerDistance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function onPointerDown(event) {
  if (!ready.value || props.saving) return;
  stageRef.value?.setPointerCapture?.(event.pointerId);
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  dragging.value = true;

  if (pointers.size === 1) {
    dragOrigin = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      offsetX: offsetX.value,
      offsetY: offsetY.value,
    };
    pinchOrigin = null;
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinchOrigin = {
      distance: Math.max(1, pointerDistance(a, b)),
      midX: (a.x + b.x) / 2,
      midY: (a.y + b.y) / 2,
      zoom: zoom.value,
      offsetX: offsetX.value,
      offsetY: offsetY.value,
    };
    dragOrigin = null;
  }
}

function onPointerMove(event) {
  if (!pointers.has(event.pointerId)) return;
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

  if (pointers.size === 1 && dragOrigin) {
    applyOffset(
      dragOrigin.offsetX + (event.clientX - dragOrigin.pointerX),
      dragOrigin.offsetY + (event.clientY - dragOrigin.pointerY),
    );
  } else if (pointers.size === 2 && pinchOrigin) {
    const [a, b] = [...pointers.values()];
    const nextDist = pointerDistance(a, b);
    const nextZoom = Math.min(
      MAX_ZOOM,
      Math.max(MIN_ZOOM, pinchOrigin.zoom * (nextDist / pinchOrigin.distance)),
    );
    const scaleFactor = nextZoom / pinchOrigin.zoom;
    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;
    zoom.value = Number(nextZoom.toFixed(3));
    applyOffset(
      pinchOrigin.offsetX * scaleFactor + (midX - pinchOrigin.midX),
      pinchOrigin.offsetY * scaleFactor + (midY - pinchOrigin.midY),
    );
  }
}

function onPointerUp(event) {
  pointers.delete(event.pointerId);
  if (pointers.size === 1) {
    const [remaining] = [...pointers.values()];
    dragOrigin = {
      pointerX: remaining.x,
      pointerY: remaining.y,
      offsetX: offsetX.value,
      offsetY: offsetY.value,
    };
    pinchOrigin = null;
  } else if (pointers.size === 0) {
    dragging.value = false;
    dragOrigin = null;
    pinchOrigin = null;
  }
}

function onWheel(event) {
  if (!ready.value || props.saving) return;
  const delta = -event.deltaY * 0.002;
  const prevZoom = zoom.value;
  const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prevZoom + delta));
  if (nextZoom === prevZoom) return;
  const factor = nextZoom / prevZoom;
  zoom.value = Number(nextZoom.toFixed(3));
  applyOffset(offsetX.value * factor, offsetY.value * factor);
}

function onKeydown(event) {
  if (!ready.value || props.saving) return;
  const step = 8;
  if (event.key === "ArrowLeft") {
    event.preventDefault();
    applyOffset(offsetX.value - step, offsetY.value);
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    applyOffset(offsetX.value + step, offsetY.value);
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    applyOffset(offsetX.value, offsetY.value - step);
  } else if (event.key === "ArrowDown") {
    event.preventDefault();
    applyOffset(offsetX.value, offsetY.value + step);
  } else if (event.key === "+" || event.key === "=") {
    event.preventDefault();
    zoom.value = Math.min(MAX_ZOOM, Number((zoom.value + 0.1).toFixed(2)));
  } else if (event.key === "-") {
    event.preventDefault();
    zoom.value = Math.max(MIN_ZOOM, Number((zoom.value - 0.1).toFixed(2)));
  } else if (event.key === "r" || event.key === "R") {
    event.preventDefault();
    rotateRight();
  }
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

async function encodeCroppedBlob() {
  const image = imageRef.value;
  if (!image || !ready.value) return null;
  const size = AVATAR_TARGET_SIZE;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const ratio = size / cropDiameter.value;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.translate(
    size / 2 + offsetX.value * ratio,
    size / 2 + offsetY.value * ratio,
  );
  ctx.rotate((rotation.value * Math.PI) / 180);
  ctx.scale(renderScale.value * ratio, renderScale.value * ratio);
  ctx.drawImage(
    image,
    -naturalW.value / 2,
    -naturalH.value / 2,
    naturalW.value,
    naturalH.value,
  );

  const candidates = [
    ["image/webp", 0.86, "avatar.webp"],
    ["image/webp", 0.72, "avatar.webp"],
    ["image/webp", 0.56, "avatar.webp"],
    ["image/jpeg", 0.84, "avatar.jpg"],
    ["image/jpeg", 0.68, "avatar.jpg"],
  ];

  for (const [mime, quality, name] of candidates) {
    const blob = await canvasToBlob(canvas, mime, quality);
    if (blob && blob.type === mime && blob.size <= AVATAR_MAX_BYTES) {
      return { blob, name };
    }
  }
  const fallback = await canvasToBlob(canvas, "image/png");
  return fallback && fallback.size <= AVATAR_MAX_BYTES
    ? { blob: fallback, name: "avatar.png" }
    : null;
}

async function exportAndSave() {
  if (!ready.value || props.saving) return;
  const encoded = await encodeCroppedBlob();
  if (!encoded) {
    decodeError.value = true;
    return;
  }
  emit("save", encoded);
}

function handleClose() {
  if (!props.saving) emit("close");
}
</script>
