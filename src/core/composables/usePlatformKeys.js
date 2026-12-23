import { computed, onMounted, readonly, ref } from "vue";

const APPLE_PLATFORM_RE = /Mac|iPhone|iPad|iPod/iu;

const STANDARD_KEYS = Object.freeze({
  mod: "Ctrl",
  ctrl: "Ctrl",
  shift: "Shift",
  alt: "Alt",
  altGr: "Right Alt",
  enter: "Enter",
  esc: "Esc",
  space: "Space",
});

const MAC_KEYS = Object.freeze({
  mod: "⌘",
  ctrl: "⌃",
  shift: "⇧",
  alt: "⌥",
  altGr: "⌥",
  enter: "↩",
  esc: "Esc",
  space: "Space",
});

const isMacRef = ref(false);
let detected = false;

function detectApplePlatform() {
  const platform =
    navigator.userAgentData?.platform ||
    navigator.platform ||
    navigator.userAgent;
  return APPLE_PLATFORM_RE.test(platform);
}

export function hasPrimaryModifier(event) {
  return (
    Boolean(event.ctrlKey || event.metaKey) &&
    !(event.ctrlKey && event.metaKey)
  );
}

// SSR-safe reactive platform key labels (`keys.mod`, `keys.shift`, `keys.altGr`, ...).
// Renders standard Ctrl/Shift/Alt labels during SSR and initial hydration, then
// detects Apple platforms once on mount across all consumers.
export function usePlatformKeys() {
  onMounted(() => {
    if (detected) return;
    detected = true;
    isMacRef.value = detectApplePlatform();
  });

  const keys = computed(() => (isMacRef.value ? MAC_KEYS : STANDARD_KEYS));

  return {
    isMac: readonly(isMacRef),
    keys,
  };
}
