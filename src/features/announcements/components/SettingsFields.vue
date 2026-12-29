<template>
  <div class="grid gap-4 sm:grid-cols-2">
    <fieldset v-if="showId && !item" class="fieldset sm:col-span-2">
      <legend class="fieldset-legend">{{ t("announcements.editor.fields.id") }}</legend>
      <input
        v-model.trim="draft.id"
        class="input validator w-full"
        pattern="(?!backups$)(?!batch$)(?!\.\.?$)[^\/\\]+"
        :placeholder="t('announcements.editor.autoId')"
        :maxlength="limits.id"
      />
      <p class="validator-hint hidden">{{ announcementIdHint }}</p>
    </fieldset>

    <fieldset class="fieldset">
      <legend class="fieldset-legend">
        {{ t("announcements.editor.fields.tone") }}
      </legend>
      <div
        class="join w-full"
        role="radiogroup"
        :aria-label="t('announcements.editor.fields.tone')"
      >
        <button
          v-for="tone in ANNOUNCEMENT_TONES"
          :key="tone"
          type="button"
          role="radio"
          :aria-checked="draft.tone === tone"
          class="btn join-item flex-1"
          :class="
            draft.tone === tone
              ? toneActive[tone]
              : 'btn-outline border-base-300'
          "
          @click="draft.tone = tone"
        >
          <i :class="toneIcons[tone]" class="text-base" aria-hidden="true"></i
          >{{ t(announcementToneKey[tone]) }}
        </button>
      </div>
    </fieldset>

    <fieldset class="fieldset">
      <legend class="fieldset-legend">
        {{ t("announcements.editor.fields.priority") }}
      </legend>
      <div
        class="join w-full"
        role="radiogroup"
        :aria-label="t('announcements.editor.fields.priority')"
      >
        <button
          v-for="priority in ANNOUNCEMENT_PRIORITIES"
          :key="priority"
          type="button"
          role="radio"
          :aria-checked="draft.priority === priority"
          class="btn join-item flex-1"
          :class="
            draft.priority === priority
              ? priority === 'important'
                ? 'btn-warning'
                : 'btn-neutral'
              : 'btn-outline border-base-300'
          "
          @click="draft.priority = priority"
        >
          <i
            :class="
              priority === 'important'
                ? 'ri-notification-badge-line'
                : 'ri-file-list-line'
            "
            class="text-base"
            aria-hidden="true"
          ></i>
          {{ t("announcements.editor.priorities." + priority) }}
        </button>
      </div>
    </fieldset>

    <fieldset class="fieldset">
      <legend class="fieldset-legend">
        {{ t("announcements.editor.fields.startsAt") }}
      </legend>
      <input
        v-model="draft.startsAt"
        type="datetime-local"
        step="60"
        class="input validator w-full"
        required
      />
      <p class="validator-hint hidden">{{ t("announcements.editor.requiredHint") }}</p>
    </fieldset>

    <fieldset class="fieldset">
      <legend class="fieldset-legend flex w-full items-center justify-between gap-2">
        <span>{{ t("announcements.editor.fields.endsAt") }}</span>
        <span class="flex items-center gap-1 font-normal">
          <button type="button" class="btn btn-ghost btn-xs" @click="applyDuration(0)">
            {{ t("announcements.editor.durationPermanent") }}
          </button>
          <button type="button" class="btn btn-ghost btn-xs" @click="applyDuration(7)">
            {{ t("announcements.editor.durationDays", { count: 7 }) }}
          </button>
          <button type="button" class="btn btn-ghost btn-xs" @click="applyDuration(30)">
            {{ t("announcements.editor.durationDays", { count: 30 }) }}
          </button>
        </span>
      </legend>
      <input
        ref="endsAtInput"
        v-model="draft.endsAt"
        type="datetime-local"
        step="60"
        :min="draft.startsAt || undefined"
        :aria-invalid="endsBeforeStart ? 'true' : undefined"
        class="input validator w-full"
      />
      <p class="validator-hint hidden">{{ t("announcements.editor.endsAtHint") }}</p>
    </fieldset>

    <div class="space-y-3 border-t border-base-300/60 pt-4 sm:col-span-2">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="text-xs font-semibold text-base-content/80">
          {{ t("announcements.editor.fields.action") }}
        </span>
        <div
          class="tabs tabs-box tabs-sm"
          role="radiogroup"
          :aria-label="t('announcements.editor.fields.action')"
        >
          <button
            v-for="mode in actionModes"
            :key="mode.id"
            type="button"
            role="radio"
            :aria-checked="actionMode === mode.id"
            class="tab gap-1"
            :class="{ 'tab-active font-medium': actionMode === mode.id }"
            @click="setActionMode(mode.id)"
          >
            <i v-if="mode.icon" :class="mode.icon" aria-hidden="true"></i>
            {{ t("announcements.editor.actionTypes." + mode.id) }}
          </button>
        </div>
      </div>

      <div v-if="actionMode !== 'none'" class="grid gap-3 sm:grid-cols-2">
        <fieldset class="fieldset">
          <legend class="fieldset-legend">
            {{ t("announcements.editor.actionTypes." + actionMode) }}
          </legend>
          <label v-if="actionMode === 'internal'" class="input validator w-full">
            <span class="label font-mono">/</span>
            <input
              ref="actionInput"
              :value="stripLeadingSlash(draft.actionHref)"
              type="text"
              class="font-mono"
              :maxlength="limits.actionPath"
              required
              pattern="(?!/)[^\s\\]*"
              :placeholder="t('announcements.editor.actionPathPlaceholder')"
              :aria-label="t('announcements.editor.actionTypes.internal')"
              :aria-invalid="actionInvalid ? 'true' : undefined"
              @input="onInternalHrefInput($event.target.value)"
            />
          </label>
          <label v-else class="input validator w-full">
            <span class="label font-mono">https://</span>
            <input
              ref="actionInput"
              :value="stripHttpsPrefix(draft.actionHref)"
              type="text"
              inputmode="url"
              class="font-mono"
              :maxlength="limits.actionUrl"
              required
              :pattern="HTTPS_HOST_PATTERN"
              :placeholder="t('announcements.editor.actionUrlPlaceholder')"
              :aria-label="t('announcements.editor.actionTypes.external')"
              :aria-invalid="actionInvalid ? 'true' : undefined"
              @input="onExternalHrefInput($event.target.value)"
            />
          </label>
          <p class="validator-hint hidden">{{ actionHint }}</p>
        </fieldset>

        <fieldset class="fieldset">
          <legend class="fieldset-legend">
            {{ t("announcements.editor.fields.actionLabel") }}
          </legend>
          <input
            v-model="draft.actionLabel"
            type="text"
            class="input w-full"
            :maxlength="limits.actionLabel"
            :placeholder="t('announcements.actionDefaultLabel')"
            :aria-label="t('announcements.editor.fields.actionLabel')"
            @input="onActionLabelInput"
            @keydown.enter.prevent
          />
        </fieldset>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-base-300/60 pt-4 sm:col-span-2">
      <label class="inline-flex cursor-pointer items-center gap-2 text-sm">
        <input
          v-model="draft.pinned"
          type="checkbox"
          class="toggle toggle-primary"
        />{{ t("announcements.editor.pin") }}
      </label>
      <label v-if="item" class="inline-flex cursor-pointer items-center gap-2 text-sm">
        <input
          v-model="draft.bumpRevision"
          type="checkbox"
          class="toggle toggle-warning"
        />{{ t("announcements.editor.bump", { revision: item.revision }) }}
      </label>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import { useLocale } from "@/i18n";
import {
  HTTPS_HOST_PATTERN,
  applyHttpsPrefix,
  applyLeadingSlash,
  stripHttpsPrefix,
  stripLeadingSlash,
} from "@/core/utils/prefix-input";
import {
  ANNOUNCEMENT_PRIORITIES,
  ANNOUNCEMENT_TEXT_LIMITS as limits,
  ANNOUNCEMENT_TONES,
  isExternalAnnouncementHref,
} from "../../../../shared/announcements.js";
import { localDate, normalizeSingleLine } from "../utils/draft";
import { announcementToneKey } from "../utils/format";

const props = defineProps({
  item: Object,
  endsBeforeStart: Boolean,
  actionInvalid: Boolean,
  showId: Boolean,
});
const draft = defineModel({ type: Object, required: true });
const { t } = useLocale();
const endsAtInput = ref(null);
const actionInput = ref(null);

const toneIcons = {
  info: "ri-information-line",
  warning: "ri-alert-line",
  error: "ri-error-warning-line",
};
const toneActive = {
  info: "btn-info",
  warning: "btn-warning",
  error: "btn-error",
};
const actionModes = [
  { id: "none", icon: "" },
  { id: "internal", icon: "ri-links-line" },
  { id: "external", icon: "ri-external-link-line" },
];

function resolveActionMode(href) {
  const trimmed = String(href ?? "").trim();
  if (!trimmed) return "none";
  return isExternalAnnouncementHref(trimmed) ? "external" : "internal";
}

const actionMode = ref(resolveActionMode(draft.value.actionHref));

watch(
  () => draft.value,
  (next) => {
    actionMode.value = resolveActionMode(next?.actionHref);
  },
);

const announcementIdHint = computed(() => {
  const value = draft.value.id.trim();
  if (value === "backups" || value === "batch") {
    return t("announcements.editor.announcementIdUnavailableHint");
  }
  return t("announcements.editor.announcementIdFormatHint");
});

const actionHint = computed(() => {
  if (!String(draft.value.actionHref ?? "").trim()) {
    return t("announcements.editor.requiredHint");
  }
  return t(
    actionMode.value === "internal"
      ? "announcements.editor.actionPathHint"
      : "announcements.editor.actionUrlHint",
  );
});

watch(
  [() => props.endsBeforeStart, () => t("announcements.editor.endsAtHint")],
  ([invalid, hint]) => {
    endsAtInput.value?.setCustomValidity(invalid ? hint : "");
  },
  { flush: "post", immediate: true },
);

watch(
  [() => props.actionInvalid, actionMode, actionHint],
  ([invalid, mode, hint]) => {
    if (mode === "none") return;
    actionInput.value?.setCustomValidity(invalid ? hint : "");
  },
  { flush: "post", immediate: true },
);

function setActionMode(mode) {
  if (actionMode.value === mode) return;
  actionMode.value = mode;
  draft.value.actionHref = "";
  if (mode === "none") draft.value.actionLabel = "";
}

function onInternalHrefInput(value) {
  draft.value.actionHref = applyLeadingSlash(value);
  actionInput.value?.setCustomValidity("");
}

function onExternalHrefInput(value) {
  draft.value.actionHref = applyHttpsPrefix(value);
  actionInput.value?.setCustomValidity("");
}

function onActionLabelInput() {
  const normalized = normalizeSingleLine(draft.value.actionLabel);
  if (normalized !== draft.value.actionLabel) {
    draft.value.actionLabel = normalized;
  }
}

function applyDuration(days) {
  if (!days) {
    draft.value.endsAt = "";
    return;
  }
  const base = draft.value.startsAt
    ? Date.parse(draft.value.startsAt)
    : Date.now();
  const origin = Number.isFinite(base) ? base : Date.now();
  draft.value.endsAt = localDate(
    new Date(origin + days * 86_400_000).toISOString(),
  );
}
</script>
