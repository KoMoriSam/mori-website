<template>
  <section class="space-y-3" role="alert">
    <div class="alert alert-warning alert-soft">
      <i class="ri-alert-line shrink-0 text-lg" aria-hidden="true"></i>
      <span class="min-w-0 flex-1">{{ message }}</span>
    </div>
    <template v-if="latest">
      <div class="grid gap-4 sm:grid-cols-2">
        <section
          v-for="version in versions"
          :key="version.label"
          class="min-w-0 rounded-box border border-base-300 bg-base-100"
        >
          <h3 class="border-b border-base-300/70 px-4 py-2.5 text-sm font-semibold">
            {{ version.label }}
          </h3>
          <dl class="list">
            <div v-for="field in diffRows" :key="field" class="list-row">
              <dt class="text-sm text-base-content/65">{{ fieldLabel(field) }}</dt>
              <dd class="min-w-0 whitespace-pre-wrap wrap-anywhere">
                {{ displayValue(version, field) }}
              </dd>
            </div>
          </dl>
        </section>
      </div>
      <div class="flex flex-wrap justify-end gap-2">
        <button type="button" class="btn btn-sm" @click="emit('resolve', 'latest')">
          {{ t("announcements.editor.useLatest") }}
        </button>
        <button type="button" class="btn btn-primary btn-sm" @click="emit('resolve', 'mine')">
          {{ t("announcements.editor.keepMine") }}
        </button>
      </div>
    </template>
    <div v-else class="flex flex-wrap justify-end gap-2">
      <button type="button" class="btn btn-ghost btn-sm" @click="emit('resolve', 'discard')">
        {{ t("announcements.editor.discard") }}
      </button>
      <button type="button" class="btn btn-primary btn-sm" @click="emit('resolve', 'recreate')">
        {{ t("announcements.editor.recreate") }}
      </button>
    </div>
  </section>
</template>

<script setup>
import { computed } from "vue";
import { useLocale } from "@/i18n";
import {
  createAnnouncementDraft,
  normalizeDraftAction,
  normalizeSingleLine,
  sameAnnouncementAction,
} from "../utils/draft";
import { announcementToneKey, formatAnnouncementDate } from "../utils/format";

const props = defineProps({
  latest: Object,
  original: Object,
  draft: { type: Object, required: true },
  message: { type: String, required: true },
});
const emit = defineEmits(["resolve"]);
const { t, locale } = useLocale();

const current = computed(() => createAnnouncementDraft(props.latest));
const normalizedDraft = computed(() => ({
  ...props.draft,
  title: normalizeSingleLine(props.draft.title).trim(),
  summary: String(props.draft.summary ?? "").trim(),
  body: String(props.draft.body ?? "").trim(),
}));
const currentAction = computed(() => props.latest?.action ?? null);
const draftAction = computed(() => normalizeDraftAction(props.draft));

const fields = computed(() => {
  const scalar = Object.keys(current.value).filter(
    (key) =>
      key !== "bumpRevision" &&
      key !== "actionHref" &&
      key !== "actionLabel" &&
      current.value[key] !== normalizedDraft.value[key],
  );
  if (!sameAnnouncementAction(currentAction.value, draftAction.value)) {
    scalar.push("action");
  }
  return scalar;
});

const diffRows = computed(() => {
  if (fields.value.length) return fields.value;
  if (props.latest && props.original && props.latest.revision !== props.original.revision) {
    return ["revision"];
  }
  return [];
});

const versions = computed(() => [
  {
    label: t("announcements.editor.latest"),
    item: current.value,
    action: currentAction.value,
    revision: props.latest?.revision,
  },
  {
    label: t("announcements.editor.draft"),
    item: normalizedDraft.value,
    action: draftAction.value,
    revision: props.original?.revision,
  },
]);

function fieldLabel(field) {
  if (field === "body") return t("announcements.editor.write");
  if (field === "pinned") return t("announcements.editor.pin");
  if (field === "revision") return t("announcements.editor.revision");
  return t("announcements.editor.fields." + field);
}

function displayValue(version, field) {
  if (field === "revision") {
    return version.revision != null ? `r${version.revision}` : "—";
  }
  if (field === "action") {
    if (!version.action) return "—";
    const label = version.action.label || t("announcements.actionDefaultLabel");
    return `${label} → ${version.action.href}`;
  }
  const value = version.item[field];
  if (field === "tone") return t(announcementToneKey[value] || announcementToneKey.info);
  if (field === "priority") return t("announcements.editor.priorities." + value);
  if (field === "pinned") {
    return t(value ? "common.searchContent.yes" : "common.searchContent.no");
  }
  if ((field === "startsAt" || field === "endsAt") && value) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed)
      ? formatAnnouncementDate(new Date(parsed).toISOString(), true, locale.value)
      : value;
  }
  return value || "—";
}
</script>
