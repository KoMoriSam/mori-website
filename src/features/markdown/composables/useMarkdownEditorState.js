import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
} from "vue";
import { useHydratedStorage } from "@/core/composables/storage/useHydratedStorage";

let cachedCodeMirror = null;
let codeMirrorPromise = null;
let cachedRenderer = null;
let rendererPromise = null;

function loadMarkdownCodeMirror() {
  if (cachedCodeMirror) return Promise.resolve(cachedCodeMirror);
  if (!codeMirrorPromise) {
    codeMirrorPromise = import("../components/CodeMirror.vue").then(
      (mod) => {
        cachedCodeMirror = mod.default;
        return cachedCodeMirror;
      },
    );
  }
  return codeMirrorPromise;
}

function loadMarkdownRenderer() {
  if (cachedRenderer) return Promise.resolve(cachedRenderer);
  if (!rendererPromise) {
    rendererPromise = import("../components/Renderer.vue").then((mod) => {
      cachedRenderer = mod.default;
      return cachedRenderer;
    });
  }
  return rendererPromise;
}

export function useMarkdownEditorState({
  isReadonly,
  previewDisabled,
  hasReadonlySlot,
}) {
  const { storage: prefs } = useHydratedStorage("mori:markdown-editor", {
    mode: "live",
    monospace: false,
  });

  const activeMode = ref("live");
  const codeMirrorComponent = shallowRef(cachedCodeMirror);
  const rendererComponent = shallowRef(cachedRenderer);
  const editorVisible = ref(false);
  const fadeEditorIn = ref(false);
  const previewActivated = ref(false);
  const showSlowLoader = ref(false);
  const wasReadonly = ref(isReadonly.value);

  let slowLoaderTimer = null;
  let revealFrame = null;
  let waitedForChunk = false;

  const hasReadonlyLayer = computed(
    () => hasReadonlySlot.value || wasReadonly.value,
  );
  const showReadonlyLayer = computed(
    () =>
      isReadonly.value ||
      (hasReadonlyLayer.value &&
        !editorVisible.value &&
        activeMode.value !== "preview"),
  );

  const monospace = computed({
    get: () => Boolean(prefs.value?.monospace),
    set: (value) => {
      prefs.value = {
        mode: prefs.value?.mode === "source" ? "source" : "live",
        monospace: Boolean(value),
      };
    },
  });

  function clearTimers() {
    if (slowLoaderTimer != null) {
      clearTimeout(slowLoaderTimer);
      slowLoaderTimer = null;
    }
    if (revealFrame != null) {
      cancelAnimationFrame(revealFrame);
      revealFrame = null;
    }
    showSlowLoader.value = false;
  }

  function ensureCodeMirror() {
    if (codeMirrorComponent.value) return;
    if (!isReadonly.value) {
      waitedForChunk = true;
      if (slowLoaderTimer == null) {
        slowLoaderTimer = setTimeout(() => {
          showSlowLoader.value = true;
        }, 120);
      }
    }
    void loadMarkdownCodeMirror().then((comp) => {
      codeMirrorComponent.value = comp;
    });
  }

  function ensureRenderer() {
    if (rendererComponent.value) return;
    void loadMarkdownRenderer().then((comp) => {
      rendererComponent.value = comp;
    });
  }

  function onEditorReady() {
    clearTimers();
    if (waitedForChunk) {
      waitedForChunk = false;
      fadeEditorIn.value = true;
      revealFrame = requestAnimationFrame(() => {
        revealFrame = null;
        editorVisible.value = true;
      });
    } else {
      fadeEditorIn.value = false;
      editorVisible.value = true;
    }
  }

  function setMode(nextMode) {
    if (nextMode === "preview" && previewDisabled.value) return false;
    activeMode.value = nextMode;
    if (nextMode === "preview") {
      previewActivated.value = true;
      ensureRenderer();
      return false;
    }
    if (nextMode === "live" || nextMode === "source") {
      prefs.value = { mode: nextMode, monospace: monospace.value };
      ensureCodeMirror();
      return true;
    }
    return false;
  }

  function togglePreview() {
    if (activeMode.value === "preview") {
      return setMode(prefs.value?.mode === "source" ? "source" : "live");
    }
    return setMode("preview");
  }

  onMounted(() => {
    ensureCodeMirror();
    if (isReadonly.value && !hasReadonlySlot.value) ensureRenderer();
  });

  onBeforeUnmount(clearTimers);

  watch(isReadonly, (readonly) => {
    if (readonly) {
      wasReadonly.value = true;
      clearTimers();
      editorVisible.value = false;
      fadeEditorIn.value = false;
      previewActivated.value = false;
      waitedForChunk = false;
      if (activeMode.value === "preview") {
        activeMode.value = prefs.value?.mode === "source" ? "source" : "live";
      }
      if (!hasReadonlySlot.value) ensureRenderer();
    } else {
      ensureCodeMirror();
    }
  });

  watch(
    () => activeMode.value === "preview",
    (previewing) => {
      if (previewing) {
        previewActivated.value = true;
        ensureRenderer();
      }
    },
  );

  watch(
    () => prefs.value?.mode,
    (saved) => {
      if (
        activeMode.value !== "preview" &&
        (saved === "live" || saved === "source")
      ) {
        activeMode.value = saved;
      }
    },
    { immediate: true },
  );

  watch(previewDisabled, (blocked) => {
    if (blocked && activeMode.value === "preview") {
      activeMode.value = prefs.value?.mode === "source" ? "source" : "live";
    }
  });

  return {
    activeMode,
    monospace,
    codeMirrorComponent,
    rendererComponent,
    editorVisible,
    fadeEditorIn,
    previewActivated,
    showSlowLoader,
    hasReadonlyLayer,
    showReadonlyLayer,
    onEditorReady,
    setMode,
    togglePreview,
  };
}
