<template>
  <div class="space-y-3">
    <div class="space-y-1 text-xs">
      <div class="flex min-h-6 items-center justify-between gap-2">
        <div class="flex min-w-0 items-center gap-2">
          <span
            class="badge badge-sm shrink-0"
            :class="hasActiveLayer ? 'badge-primary' : 'badge-ghost'"
          >
            {{ activeLayerLabel }}
          </span>
          <button
            type="button"
            class="btn btn-ghost btn-xs shrink-0"
            :class="{ 'invisible pointer-events-none': !hasActiveLayer }"
            :tabindex="hasActiveLayer ? 0 : -1"
            :aria-hidden="!hasActiveLayer"
            @click="resetLayers"
          >
            {{ translate("sinhala.ime.help.resetLayer") }}
          </button>
        </div>

        <span class="shrink-0 text-base-content/55">
          {{ translate("sinhala.ime.help.layoutStandard") }}
        </span>
      </div>

      <p class="min-h-8 leading-4 text-base-content/65 sm:min-h-5">
        {{ activeLayerGuide }}
      </p>
    </div>

    <ScrollableContainer>
      <div class="overflow-x-auto scrollbar-thin pb-1">
        <div
          :class="isPortraitPhone ? 'relative mx-auto shrink-0' : 'w-full'"
          :style="
            isPortraitPhone
              ? {
                  width: `${KEYBOARD_PIXEL_HEIGHT}px`,
                  height: `${PORTRAIT_KEYBOARD_WIDTH}px`,
                }
              : undefined
          "
        >
          <div
            class="space-y-1.5 rounded-box border border-base-300/70 bg-base-200/20 p-1.5 select-none"
            :class="
              isPortraitPhone
                ? 'absolute top-0 left-full origin-top-left rotate-90'
                : 'w-full min-w-156'
            "
            :style="
              isPortraitPhone
                ? { width: `${PORTRAIT_KEYBOARD_WIDTH}px` }
                : undefined
            "
          >
            <div
              v-for="(row, rowIndex) in keyboardRows"
              :key="rowIndex"
              class="grid h-14"
              :style="ROW_GRID_STYLE"
            >
              <template v-for="keyItem in row" :key="keyItem.id">
                <button
                  v-if="keyItem.interactive"
                  type="button"
                  class="mx-0.5 flex h-14 min-w-0 flex-col rounded-field border px-1.5 py-1 text-left transition-colors motion-reduce:transition-none cursor-pointer"
                  :style="{ gridColumn: `span ${keyItem.span} / span ${keyItem.span}` }"
                  :class="modifierKeyClasses(keyItem)"
                  :aria-pressed="keyItem.pressed"
                  @click="handleKeyClick(keyItem)"
                >
                  <div class="flex h-4 w-full shrink-0 items-center justify-between gap-0.5 leading-none">
                    <span class="font-mono text-xs opacity-75">
                      {{ keyItem.keyLabel }}
                    </span>
                    <span class="shrink-0 font-mono text-xs opacity-70">
                      {{ keyItem.cornerHint || "\u00a0" }}
                    </span>
                  </div>
                  <div class="flex min-h-0 flex-1 w-full items-center justify-center">
                    <span class="whitespace-nowrap font-mono text-xs font-semibold leading-normal">
                      {{ keyItem.primary }}
                    </span>
                  </div>
                </button>

                <div
                  v-else
                  class="mx-0.5 flex h-14 min-w-0 flex-col rounded-field border px-1 py-1 transition-colors motion-reduce:transition-none"
                  :style="{ gridColumn: `span ${keyItem.span} / span ${keyItem.span}` }"
                  :class="staticKeyClasses(keyItem)"
                >
                  <div class="flex h-4 w-full shrink-0 items-center justify-between gap-0.5 leading-none">
                    <span class="font-mono text-xs text-base-content/50">
                      {{ keyItem.keyLabel }}
                    </span>
                    <span
                      class="shrink-0 font-abhaya text-xs leading-none text-base-content/45"
                      :lang="keyItem.secondary ? 'si' : undefined"
                    >
                      {{ keyItem.secondary || "\u00a0" }}
                    </span>
                  </div>
                  <div class="flex min-h-0 flex-1 w-full items-center justify-center">
                    <span
                      class="whitespace-nowrap leading-normal"
                      :class="
                        keyItem.isDecorative
                          ? 'font-mono text-xs text-base-content/45'
                          : keyItem.isSpecial
                            ? 'font-abhaya text-base font-semibold text-primary'
                            : 'font-abhaya text-base text-base-content'
                      "
                      :lang="
                        keyItem.isDecorative || keyItem.isSpecial
                          ? undefined
                          : 'si'
                      "
                    >
                      {{ keyItem.primary || "—" }}
                    </span>
                  </div>
                </div>
              </template>
            </div>
          </div>
        </div>
      </div>
    </ScrollableContainer>

    <div
      class="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-base-content/70"
    >
      <span class="inline-flex items-center gap-1">
        <kbd class="kbd kbd-xs">{{ keys.shift }}</kbd>
        <span>{{ translate("sinhala.ime.help.legendShift") }}</span>
      </span>
      <span class="inline-flex items-center gap-1">
        <kbd class="kbd kbd-xs">{{ keys.altGr }}</kbd>
        <span class="text-base-content/45">/</span>
        <kbd class="kbd kbd-xs">|</kbd>
        <span>{{ translate("sinhala.ime.help.legendAltGr") }}</span>
      </span>
      <span class="inline-flex items-center gap-1">
        <kbd class="kbd kbd-xs">\</kbd>
        <span>{{ translate("sinhala.ime.help.legendJoin") }}</span>
      </span>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import ScrollableContainer from "@/ui/display/ScrollableContainer.vue";
import { usePlatformKeys } from "@/core/composables/usePlatformKeys";
import { useLocale } from "@/i18n";
import {
  WIJESEKARA_KEYBOARD_ROWS,
  WIJESEKARA_KEYMAP,
} from "@/features/tools/sinhala/utils/wijesekara-keymap";

const props = defineProps({
  showUnicodeOnly: { type: Boolean, default: false },
});

// 5 rows * 56px (h-14) + 4 gaps * 6px (space-y-1.5) + 12px (p-1.5) + 2px (border) = 318px.
const KEYBOARD_PIXEL_HEIGHT = 318;
const PORTRAIT_KEYBOARD_WIDTH = 624;
// 60 columns = 15 ANSI units * 4 quarter-unit steps, zero grid gap for exact proportional keys.
const ROW_GRID_STYLE = Object.freeze({
  gridTemplateColumns: "repeat(60, minmax(0, 1fr))",
});
const SPECIAL_ACTION_TYPES = new Set(["join", "altgr-prefix"]);

const { t: translate } = useLocale();
const { isMac, keys } = usePlatformKeys();
const shiftActive = ref(false);
const altGrActive = ref(false);
const isPortraitPhone = ref(false);

const activeLayer = computed(() => {
  if (shiftActive.value && altGrActive.value) return "shiftAltGr";
  if (altGrActive.value) return "altGr";
  if (shiftActive.value) return "shift";
  return "normal";
});

const hasActiveLayer = computed(() => shiftActive.value || altGrActive.value);

const activeLayerLabel = computed(() => {
  if (activeLayer.value === "shiftAltGr") {
    return translate("sinhala.ime.help.layerShiftAltGr");
  }
  if (activeLayer.value === "altGr") {
    return translate("sinhala.ime.help.layerAltGr");
  }
  if (activeLayer.value === "shift") {
    return translate("sinhala.ime.help.layerShift");
  }
  return translate("sinhala.ime.help.layerNormal");
});

const activeLayerGuide = computed(() => {
  if (altGrActive.value) {
    return translate("sinhala.ime.help.altGrGuide");
  }
  if (shiftActive.value) {
    return translate("sinhala.ime.help.shiftGuide");
  }
  return translate("sinhala.ime.help.defaultGuide");
});

function resetLayers() {
  shiftActive.value = false;
  altGrActive.value = false;
}

function handleKeyClick(keyItem) {
  if (keyItem.role === "shift") {
    shiftActive.value = !shiftActive.value;
    return;
  }
  if (keyItem.role === "altgr") {
    altGrActive.value = !altGrActive.value;
    return;
  }
  if (keyItem.role === "pipe-prefix") {
    if (altGrActive.value) {
      altGrActive.value = false;
    } else {
      shiftActive.value = false;
      altGrActive.value = true;
    }
    return;
  }
  if (keyItem.role === "space") {
    resetLayers();
  }
}

function visibleDisplay(action) {
  if (!action || action.type === "noop") return "";
  if (action.unicodeOnly && !props.showUnicodeOnly) return "";
  return action.display;
}

function buildCharKey(code, span = 4) {
  const entry = WIJESEKARA_KEYMAP[code];
  const layer = activeLayer.value;

  if (code === "Backslash") {
    const isShiftOnly = layer === "shift";
    const isAltGrOnly = layer === "altGr";
    const isShiftAltGr = layer === "shiftAltGr";
    return {
      id: code,
      span,
      interactive: true,
      role: "pipe-prefix",
      keyLabel: "\\",
      cornerHint: "|",
      primary: isShiftAltGr
        ? "|"
        : isShiftOnly || isAltGrOnly
          ? "AltGr"
          : entry.normal.display,
      pressed: isAltGrOnly,
      emphasized: true,
    };
  }

  const activeAction = entry[layer];
  const secondaryAction =
    layer === "normal"
      ? entry.shift
      : layer === "shift"
        ? entry.normal
        : layer === "altGr"
          ? entry.shiftAltGr
          : entry.altGr;

  return {
    id: code,
    span,
    interactive: false,
    keyLabel: entry.keyLabel,
    primary: visibleDisplay(activeAction),
    secondary: visibleDisplay(secondaryAction),
    isSpecial: Boolean(
      activeAction &&
        (!activeAction.unicodeOnly || props.showUnicodeOnly) &&
        (SPECIAL_ACTION_TYPES.has(activeAction.type) ||
          activeAction.type === "reduced"),
    ),
    isDecorative: false,
  };
}

function buildDecorativeKey(id, label, span) {
  return {
    id,
    span,
    interactive: false,
    keyLabel: "",
    primary: label,
    secondary: "",
    isSpecial: false,
    isDecorative: true,
  };
}

const keyboardRows = computed(() => {
  const [row1Codes, row2Codes, row3Codes, row4Codes] = WIJESEKARA_KEYBOARD_ROWS;
  return [
    [
      ...row1Codes.map((code) => buildCharKey(code, 4)),
      buildDecorativeKey("Backspace", "⌫", 8),
    ],
    [
      buildDecorativeKey("Tab", "Tab", 6),
      ...row2Codes.slice(0, -1).map((code) => buildCharKey(code, 4)),
      buildCharKey("Backslash", 6),
    ],
    [
      buildDecorativeKey("CapsLock", "Caps", 7),
      ...row3Codes.map((code) => buildCharKey(code, 4)),
      buildDecorativeKey("Enter", "↵", 9),
    ],
    [
      {
        id: "ShiftLeft",
        span: 9,
        interactive: true,
        role: "shift",
        keyLabel: "⇧",
        cornerHint: "",
        primary: "Shift",
        pressed: shiftActive.value,
        emphasized: true,
      },
      ...row4Codes.map((code) => buildCharKey(code, 4)),
      {
        id: "ShiftRight",
        span: 11,
        interactive: true,
        role: "shift",
        keyLabel: "⇧",
        cornerHint: "",
        primary: "Shift",
        pressed: shiftActive.value,
        emphasized: true,
      },
    ],
    [
      buildDecorativeKey("ControlLeft", keys.value.ctrl, 6),
      buildDecorativeKey("AltLeft", keys.value.alt, 6),
      {
        id: "Space",
        span: 25,
        interactive: true,
        role: "space",
        keyLabel: "",
        cornerHint: "",
        primary: hasActiveLayer.value
          ? translate("sinhala.ime.help.spaceReset")
          : translate("sinhala.ime.help.spaceLabel"),
        pressed: false,
        emphasized: false,
      },
      {
        id: "AltRight",
        span: 13,
        interactive: true,
        role: "altgr",
        keyLabel: isMac.value ? "⌥" : "AltGr",
        cornerHint: "|",
        primary: isMac.value ? "Option" : "Right Alt / AltGr",
        pressed: altGrActive.value,
        emphasized: true,
      },
      buildDecorativeKey("ControlRight", keys.value.ctrl, 10),
    ],
  ];
});

function modifierKeyClasses(keyItem) {
  if (keyItem.pressed) {
    return "border-primary bg-primary text-primary-content";
  }
  if (keyItem.emphasized) {
    return "border-primary/45 bg-primary/10 text-primary hover:bg-primary/20";
  }
  return "border-base-300 bg-base-200/35 text-base-content/70 hover:bg-base-200/70";
}

function staticKeyClasses(keyItem) {
  if (keyItem.isDecorative) {
    return "border-base-300/70 bg-base-200/20";
  }
  if (!keyItem.primary) {
    return "border-base-300/60 bg-base-200/15 opacity-40";
  }
  if (keyItem.isSpecial) {
    return "border-primary/40 bg-primary/10";
  }
  return "border-base-300 bg-base-200/35";
}

function updateViewportMode() {
  isPortraitPhone.value =
    window.innerWidth < 640 && window.innerHeight > window.innerWidth;
}

onMounted(() => {
  updateViewportMode();
  window.addEventListener("resize", updateViewportMode);
});

onBeforeUnmount(() => {
  window.removeEventListener("resize", updateViewportMode);
});
</script>
