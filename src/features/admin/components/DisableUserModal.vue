<template>
  <Modal
    ref="modalRef"
    :visible="visible"
    :title="modalTitle"
    button-mode="close"
    panel-class="max-w-md"
    @close="emit('close')"
  >
    <template #description>
      <form :id="formId" class="space-y-4" @submit.prevent="submit">
        <div v-if="displayedTargets.length" class="space-y-1.5">
          <p
            v-if="displayedTargets.length > 1"
            class="text-xs font-medium text-base-content/65"
          >
            {{ t("admin.selectedCount", { count: displayedTargets.length }) }}
          </p>
          <AccountList
            :accounts="displayedTargets"
            :tone="targetTone"
            :icon="targetIcon"
            scrollable
          />
        </div>

        <div
          role="tablist"
          class="tabs tabs-box tabs-sm grid"
          :class="displayedEditing ? 'grid-cols-3' : 'grid-cols-2'"
          :aria-label="t('admin.disableModal.modeLabel')"
        >
          <button
            v-if="displayedEditing"
            type="button"
            role="tab"
            class="tab"
            :class="{ 'tab-active font-medium': mode === 'active' }"
            :aria-selected="mode === 'active'"
            :disabled="busy"
            @click="mode = 'active'"
          >
            <i class="ri-user-follow-line text-sm" aria-hidden="true"></i>
            {{ t("admin.disableModal.modeActive") }}
          </button>
          <button
            type="button"
            role="tab"
            class="tab"
            :class="{ 'tab-active font-medium': mode === 'timed' }"
            :aria-selected="mode === 'timed'"
            :disabled="busy"
            @click="mode = 'timed'"
          >
            <i class="ri-time-line text-sm" aria-hidden="true"></i>
            {{ t("admin.disableModal.modeTimed") }}
          </button>
          <button
            type="button"
            role="tab"
            class="tab"
            :class="{ 'tab-active font-medium': mode === 'permanent' }"
            :aria-selected="mode === 'permanent'"
            :disabled="busy"
            @click="mode = 'permanent'"
          >
            <i class="ri-user-forbid-line text-sm" aria-hidden="true"></i>
            {{ t("admin.disableModal.modePermanent") }}
          </button>
        </div>

        <template v-if="mode !== 'active'">
          <div v-if="mode === 'timed'" class="space-y-3">
            <fieldset class="fieldset">
              <legend class="fieldset-legend">
                {{ t("admin.disableModal.durationLabel") }}
              </legend>
              <div class="grid grid-cols-3 gap-2">
                <button
                  v-for="item in DISABLED_DURATION_PRESETS"
                  :key="item.id"
                  type="button"
                  class="btn btn-sm"
                  :class="
                    preset === item.id
                      ? 'btn-primary'
                      : 'btn-outline border-base-300'
                  "
                  :disabled="busy"
                  @click="selectPreset(item.id)"
                >
                  {{ t(`admin.disablePresets.${item.id}`) }}
                </button>
                <button
                  type="button"
                  class="btn btn-sm"
                  :class="
                    preset === 'custom'
                      ? 'btn-primary'
                      : 'btn-outline border-base-300'
                  "
                  :disabled="busy"
                  @click="selectPreset('custom')"
                >
                  {{ t("admin.disablePresets.custom") }}
                </button>
              </div>
            </fieldset>

            <fieldset v-if="preset === 'custom'" class="fieldset">
              <legend class="fieldset-legend">
                {{ t("admin.disableModal.customUntilLabel") }}
              </legend>
              <input
                v-model="customValue"
                type="datetime-local"
                class="input w-full font-mono"
                :min="minDateTime"
                :max="maxDateTime"
                required
                :disabled="busy"
              />
              <p
                v-if="customError"
                role="alert"
                class="label text-error whitespace-normal"
              >
                {{ customError }}
              </p>
            </fieldset>

            <p
              v-if="preset !== 'custom' && formattedPreviewUntil"
              role="status"
              class="flex items-center gap-1.5 text-xs text-base-content/70 tabular-nums"
            >
              <i class="ri-time-line shrink-0 text-sm" aria-hidden="true"></i>
              <span>{{
                t("admin.disableModal.timedPreview", {
                  date: formattedPreviewUntil,
                })
              }}</span>
            </p>
          </div>

          <p
            v-else
            role="alert"
            class="flex items-center gap-1.5 text-xs text-error"
          >
            <i
              class="ri-error-warning-line shrink-0 text-sm"
              aria-hidden="true"
            ></i>
            <span>{{ t("admin.disableModal.permanentWarning") }}</span>
          </p>

          <fieldset class="fieldset">
            <legend class="fieldset-legend">
              {{ t("admin.disabledReasonLabel") }}
            </legend>
            <textarea
              v-model="reason"
              class="textarea w-full"
              rows="2"
              :maxlength="DISABLED_REASON_MAX_LENGTH"
              :placeholder="t('admin.disabledReasonPlaceholder')"
              :disabled="busy"
            ></textarea>
          </fieldset>
        </template>
      </form>
    </template>

    <template #actions>
      <button type="button" class="btn" :disabled="busy" @click="requestClose">
        {{ t("admin.cancel") }}
      </button>
      <button
        type="submit"
        :form="formId"
        class="btn"
        :class="submitButtonClass"
        :disabled="busy || !canSubmit"
      >
        <span
          v-if="busy"
          class="loading loading-spinner loading-sm"
          aria-hidden="true"
        ></span>
        {{ submitLabel }}
      </button>
    </template>
  </Modal>
</template>

<script setup>
import { computed, ref, useId, watch } from "vue";
import { useNow } from "@vueuse/core";
import AccountList from "@/features/auth/components/AccountList.vue";
import Modal from "@/ui/overlay/Modal.vue";
import { useLocale } from "@/i18n";
import {
  DISABLED_DURATION_MAX_MS,
  DISABLED_DURATION_MIN_MS,
  DISABLED_DURATION_PRESETS,
  DISABLED_REASON_MAX_LENGTH,
  normalizeDisabledUntil,
} from "../../../../shared/users.js";

const DEFAULT_PRESET = "7d";

const props = defineProps({
  visible: Boolean,
  targets: { type: Array, default: () => [] },
  editing: Boolean,
  initialUntil: { type: Number, default: null },
  initialReason: { type: String, default: "" },
  busy: Boolean,
});

const emit = defineEmits(["close", "submit"]);

const { t, date } = useLocale();
const modalRef = ref(null);
const formId = `disable-user-${useId()}`;
const now = useNow({ interval: 15_000 });

const displayedTargets = ref(props.targets);
const displayedEditing = ref(props.editing);

const mode = ref("timed");
const preset = ref(DEFAULT_PRESET);
const customValue = ref("");
const reason = ref("");

function toLocalDatetimeValue(timestamp) {
  const dt = new Date(timestamp);
  const pad = (value) => String(value).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

function defaultPresetMs(id = DEFAULT_PRESET) {
  return (
    DISABLED_DURATION_PRESETS.find((item) => item.id === id)?.ms ??
    7 * 24 * 60 * 60 * 1000
  );
}

// 仅在打开态同步快照，关闭过渡期间保留原有表单与文案，避免布局跳动。
watch(
  () => [props.visible, props.targets, props.editing],
  ([visible, targets, editing]) => {
    if (!visible) return;
    displayedTargets.value = targets;
    displayedEditing.value = editing;
  },
  { immediate: true, flush: "sync" },
);

watch(
  () => props.visible,
  (visible) => {
    if (!visible) return;
    const nowMs = Date.now();
    reason.value = props.initialReason || "";
    if (props.editing) {
      if (
        typeof props.initialUntil === "number" &&
        props.initialUntil > nowMs
      ) {
        mode.value = "timed";
        preset.value = "custom";
        customValue.value = toLocalDatetimeValue(props.initialUntil);
      } else {
        mode.value = "permanent";
        preset.value = DEFAULT_PRESET;
        customValue.value = toLocalDatetimeValue(nowMs + defaultPresetMs());
      }
      return;
    }
    mode.value = "timed";
    preset.value = DEFAULT_PRESET;
    customValue.value = toLocalDatetimeValue(nowMs + defaultPresetMs());
  },
);

const minDateTime = computed(() =>
  toLocalDatetimeValue(now.value.getTime() + DISABLED_DURATION_MIN_MS),
);
const maxDateTime = computed(() =>
  toLocalDatetimeValue(now.value.getTime() + DISABLED_DURATION_MAX_MS),
);

function selectPreset(id) {
  preset.value = id;
  if (id === "custom" && !customValue.value) {
    customValue.value = toLocalDatetimeValue(Date.now() + defaultPresetMs());
  }
}

const previewUntil = computed(() => {
  if (mode.value !== "timed") return null;
  const nowMs = now.value.getTime();
  if (preset.value === "custom") {
    if (!customValue.value) return null;
    const parsed = new Date(customValue.value).getTime();
    return Number.isFinite(parsed) ? parsed : null;
  }
  return nowMs + defaultPresetMs(preset.value);
});

const customCheck = computed(() => {
  if (mode.value !== "timed" || preset.value !== "custom") {
    return { ok: true, value: previewUntil.value };
  }
  if (!customValue.value) return { ok: false, reason: "missing" };
  const parsed = new Date(customValue.value).getTime();
  return normalizeDisabledUntil(parsed, now.value.getTime());
});

const customError = computed(() => {
  if (mode.value !== "timed" || preset.value !== "custom") return "";
  if (customCheck.value.ok) return "";
  if (customCheck.value.reason === "too_soon") {
    return t("admin.disableModal.errorTooSoon");
  }
  if (customCheck.value.reason === "too_far") {
    return t("admin.disableModal.errorTooFar");
  }
  return t("admin.invalidDisabledUntil");
});

const formattedPreviewUntil = computed(() => {
  if (mode.value !== "timed" || !customCheck.value.ok || !previewUntil.value) {
    return "";
  }
  return date(previewUntil.value, { dateStyle: "medium", timeStyle: "short" });
});

const canSubmit = computed(() =>
  mode.value === "timed" ? customCheck.value.ok : true,
);

const modalTitle = computed(() =>
  t(displayedEditing.value ? "admin.disableSettings" : "admin.disable"),
);

const submitLabel = computed(() =>
  t(displayedEditing.value ? "admin.save" : "admin.confirm"),
);

const submitButtonClass = computed(() => {
  if (mode.value === "active") return "btn-primary";
  return mode.value === "permanent" ? "btn-error" : "btn-warning";
});

const targetTone = computed(() => {
  if (mode.value === "active") return "success";
  return mode.value === "permanent" ? "error" : "warning";
});

const targetIcon = computed(() => {
  if (mode.value === "active") return "ri-user-follow-line";
  return mode.value === "permanent" ? "ri-user-forbid-line" : "ri-time-line";
});

function requestClose() {
  if (!props.busy) modalRef.value?.close();
}

function submit() {
  if (props.busy) return;
  if (mode.value === "active") {
    emit("submit", { status: "active" });
    return;
  }
  const disabledReason = reason.value.trim();
  if (mode.value === "permanent") {
    emit("submit", {
      status: "disabled",
      disabledUntil: null,
      disabledReason,
    });
    return;
  }
  const nowMs = Date.now();
  const targetUntil =
    preset.value === "custom"
      ? new Date(customValue.value).getTime()
      : nowMs + defaultPresetMs(preset.value);
  const check = normalizeDisabledUntil(targetUntil, nowMs);
  if (!check.ok || check.value === null) return;
  emit("submit", {
    status: "disabled",
    disabledUntil: check.value,
    disabledReason,
  });
}
</script>
