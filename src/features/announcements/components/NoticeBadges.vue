<template>
  <aside
    v-if="hasBadges"
    class="flex flex-wrap items-center gap-1.5 sm:gap-2"
  >
    <span
      v-if="!read"
      class="status animate-bounce"
      :class="statusClass"
      aria-hidden="true"
    ></span>
    <span v-if="announcement.pinned" class="badge badge-primary" :class="badgeSize">
      <i class="ri-pushpin-line" aria-hidden="true"></i>
      {{ translate('common.badges.pinned') }}
    </span>
    <span
      v-if="announcement.priority === 'important'"
      class="badge badge-error font-bold"
      :class="[badgeSize, read ? 'badge-soft' : '']"
    >
      {{ translate('common.badges.important') }}
    </span>
    <span
      v-if="announcement.status === 'scheduled'"
      class="badge badge-soft badge-info"
      :class="badgeSize"
    >
      {{ translate('announcements.scheduled') }}
    </span>
    <span
      v-else-if="announcement.active === false || announcement.status === 'expired'"
      class="badge badge-ghost"
      :class="badgeSize"
    >
      {{ translate('common.badges.ended') }}
    </span>
    <span
      v-if="showTone"
      class="badge"
      :class="[
        badgeSize,
        {
          'badge-soft':
            ((announcement.pinned && read) ||
              announcement.priority === 'important') &&
            read,
          'badge-ghost': !announcement.pinned && read,
          'badge-outline': !read,
          [`badge-${announcement.tone}`]:
            (announcement.pinned && read) ||
            announcement.priority === 'important' ||
            !read,
        },
      ]"
    >
      {{ translate(announcementToneKey[announcement.tone] || announcementToneKey.info) }}
    </span>
    <span
      v-if="announcement.revision > 1"
      class="badge"
      :class="[badgeSize, read ? 'badge-soft' : 'badge-outline']"
    >
      {{ translate('common.badges.revised') }}
    </span>
  </aside>
</template>

<script setup>
import { computed } from "vue";
import { useLocale } from "@/i18n";
import { announcementToneKey } from "@/features/announcements/utils/format";

const { t: translate } = useLocale();

const props = defineProps({
  announcement: {
    type: Object,
    required: true,
  },
  read: {
    type: Boolean,
    default: false,
  },
  hideDefaultTone: Boolean,
  size: {
    type: String,
    default: "xs",
    validator: (value) => value === "xs" || value === "sm",
  },
});

const badgeSize = computed(() => (props.size === "sm" ? "badge-sm" : "badge-xs"));
const showTone = computed(() => !props.hideDefaultTone || props.announcement.tone !== "info");
const hasBadges = computed(() => {
  const { pinned, priority, active, status, revision } = props.announcement;
  return (
    showTone.value ||
    !props.read ||
    pinned ||
    priority === "important" ||
    status === "scheduled" ||
    status === "expired" ||
    active === false ||
    revision > 1
  );
});
const statusClass = computed(() => {
  if (props.announcement.pinned) return "status-primary";
  if (
    props.announcement.priority === "important" ||
    props.announcement.tone === "error"
  ) {
    return "status-error";
  }
  return props.announcement.tone === "info" ? "status-info" : "status-warning";
});
</script>
