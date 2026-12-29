import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { useAnnouncementStore } from "@/features/announcements/store";
import {
  AUTH_STATE_PRESETS,
  NOTICE_CENTER_MODES,
  TRANSITION_SEQUENCES,
  buildPermanentDisabledSample,
  buildTemporaryDisabledSample,
} from "../fixtures/auth-state-presets";

const RESTRICTION_SEEN_KEY = "mori:restriction-seen";
const presetMap = new Map(AUTH_STATE_PRESETS.map((item) => [item.id, item]));
const sequenceMap = new Map(TRANSITION_SEQUENCES.map((item) => [item.id, item]));
const noticeModeMap = new Map(NOTICE_CENTER_MODES.map((item) => [item.id, item]));

export function useAuthStateSimulator() {
  const auth = useMoriAuth();
  const announcements = useAnnouncementStore();

  const activePresetId = ref("");
  const activeSequenceId = ref(TRANSITION_SEQUENCES[0].id);
  const intervalMs = ref(1200);
  const isPlaying = ref(false);
  const sequenceStepIndex = ref(0);
  const noticeModeId = ref("real");

  let cycleTimer = 0;

  const activePreset = computed(() => presetMap.get(activePresetId.value) ?? null);
  const activeSequence = computed(
    () => sequenceMap.get(activeSequenceId.value) ?? TRANSITION_SEQUENCES[0],
  );
  const hasAnyOverride = computed(
    () => auth.devOverrideActive.value || noticeModeId.value !== "real",
  );

  function markRestrictionSeen(profileId, restriction) {
    if (!profileId || !restriction) return;
    const seenKey = `${profileId}:${restriction.disabledAt || ""}:${restriction.disabledUntil || ""}`;
    try {
      sessionStorage.setItem(RESTRICTION_SEEN_KEY, seenKey);
    } catch {
      /* Storage can be unavailable. */
    }
  }

  function stopPlayback() {
    window.clearInterval(cycleTimer);
    cycleTimer = 0;
    isPlaying.value = false;
  }

  function applyPreset(presetId, { suppressRestrictionModal = true } = {}) {
    const preset = presetMap.get(presetId);
    if (!preset) return;
    const payload = preset.build();
    if (suppressRestrictionModal && payload.profile?.id && payload.restriction) {
      markRestrictionSeen(payload.profile.id, payload.restriction);
    }
    activePresetId.value = preset.id;
    auth.setDevOverride(payload);
  }

  function selectPreset(presetId) {
    stopPlayback();
    applyPreset(presetId);
  }

  function stepNext() {
    const steps = activeSequence.value.steps;
    const nextIndex = (sequenceStepIndex.value + 1) % steps.length;
    sequenceStepIndex.value = nextIndex;
    applyPreset(steps[nextIndex]);
  }

  function startPlayback() {
    stopPlayback();
    const steps = activeSequence.value.steps;
    const currentIndex = steps.indexOf(activePresetId.value);
    sequenceStepIndex.value = currentIndex >= 0 ? currentIndex : 0;
    applyPreset(steps[sequenceStepIndex.value]);
    isPlaying.value = true;
    cycleTimer = window.setInterval(() => {
      stepNext();
    }, intervalMs.value);
  }

  function togglePlayback() {
    if (isPlaying.value) stopPlayback();
    else startPlayback();
  }

  function setSequence(sequenceId) {
    activeSequenceId.value = sequenceId;
    sequenceStepIndex.value = 0;
    if (isPlaying.value) startPlayback();
  }

  function setIntervalMs(ms) {
    intervalMs.value = ms;
    if (isPlaying.value) startPlayback();
  }

  function applyNoticeMode(modeId) {
    noticeModeId.value = modeId;
    if (modeId === "real") {
      announcements.clearDevStateOverride();
      return;
    }
    const mode = noticeModeMap.get(modeId);
    if (mode?.patch) announcements.setDevStateOverride(mode.patch);
  }

  function triggerPermanentDisabledModal() {
    stopPlayback();
    activePresetId.value = "";
    auth.setDevOverride({
      authenticated: false,
      hasSession: false,
      checking: false,
      status: "disabled",
      error: "account-disabled",
      profile: null,
      restriction: null,
      disabledInfo: buildPermanentDisabledSample(),
    });
  }

  function triggerTemporaryDisabledModal() {
    stopPlayback();
    activePresetId.value = "temp-restricted";
    try {
      sessionStorage.removeItem(RESTRICTION_SEEN_KEY);
    } catch {
      /* Storage can be unavailable. */
    }
    auth.setDevOverride(buildTemporaryDisabledSample());
  }

  function restoreReal() {
    stopPlayback();
    activePresetId.value = "";
    noticeModeId.value = "real";
    auth.clearDevOverride();
    announcements.clearDevStateOverride();
  }

  function handleKeydown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      target.matches("input, textarea, select, [contenteditable='true']")
    ) {
      return;
    }
    if (event.key === "0") {
      event.preventDefault();
      restoreReal();
      return;
    }
    if (event.code === "Space") {
      event.preventDefault();
      togglePlayback();
      return;
    }
    const index = Number(event.key) - 1;
    if (Number.isInteger(index) && index >= 0 && index < Math.min(9, AUTH_STATE_PRESETS.length)) {
      event.preventDefault();
      selectPreset(AUTH_STATE_PRESETS[index].id);
    }
  }

  onMounted(() => {
    window.addEventListener("keydown", handleKeydown);
  });

  onBeforeUnmount(() => {
    window.removeEventListener("keydown", handleKeydown);
    restoreReal();
  });

  return {
    auth,
    activePresetId,
    activePreset,
    activeSequenceId,
    activeSequence,
    intervalMs,
    isPlaying,
    noticeModeId,
    hasAnyOverride,
    selectPreset,
    togglePlayback,
    stepNext,
    setSequence,
    setIntervalMs,
    applyNoticeMode,
    triggerPermanentDisabledModal,
    triggerTemporaryDisabledModal,
    restoreReal,
  };
}
