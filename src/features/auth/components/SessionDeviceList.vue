<template>
  <div class="space-y-4">
    <div
      v-if="showOauth && oauth"
      class="flex flex-wrap items-center justify-between gap-2 min-h-9 rounded-field bg-base-200/55 px-3 py-2 text-sm"
    >
      <div class="flex flex-wrap items-center gap-2">
        <span class="opacity-75">{{ t("auth.sessions.oauthStatus") }}</span>
        <span
          class="badge badge-soft badge-sm"
          :class="oauth.connected ? 'badge-success' : 'badge-ghost'"
        >
          {{
            t(
              oauth.connected
                ? "auth.sessions.oauthConnected"
                : "auth.sessions.oauthDisconnected",
            )
          }}
        </span>
      </div>
      <slot name="oauth-actions" />
    </div>

    <slot v-if="!sessions.length" name="empty">
      <p class="py-4 text-center text-sm opacity-60">
        {{ t("auth.sessions.empty") }}
      </p>
    </slot>

    <ul
      v-else
      class="list"
      :class="bordered ? 'rounded-box border border-base-300 bg-base-100' : ''"
    >
      <li
        v-for="session in parsedSessions"
        :key="session.family"
        class="list-row items-center"
        :class="bordered ? '' : 'px-0'"
      >
        <div class="avatar avatar-placeholder shrink-0" aria-hidden="true">
          <div class="bg-base-200 text-base-content/70 w-9 rounded-field">
            <i :class="session.parsed.icon" class="text-lg"></i>
          </div>
        </div>
        <div class="list-col-grow min-w-0">
          <div class="flex flex-wrap items-center gap-1.5">
            <span
              class="wrap-anywhere text-sm font-medium"
              :title="session.parsed.raw || undefined"
            >
              {{ session.parsed.label || t("auth.sessions.unknownDevice") }}
            </span>
            <span
              v-if="session.current"
              class="badge badge-soft badge-primary badge-xs"
              >{{ t("auth.sessions.currentSession") }}</span
            >
          </div>
          <p class="mt-0.5 text-xs tabular-nums opacity-60">
            <span class="md:hidden">{{
              t("auth.sessions.sessionDates", {
                created: formatDate(session.createdAt, "short"),
                expires: formatDate(session.expiresAt, "short"),
              })
            }}</span>
            <span class="hidden md:inline">{{
              t("auth.sessions.sessionDates", {
                created: formatDate(session.createdAt, "medium"),
                expires: formatDate(session.expiresAt, "medium"),
              })
            }}</span>
          </p>
        </div>
        <button
          v-if="!session.current"
          type="button"
          class="btn btn-ghost btn-sm"
          :disabled="busy"
          @click="emit('revoke', session.family)"
        >
          <i class="ri-logout-box-r-line text-sm" aria-hidden="true"></i
          >{{ t("auth.sessions.revokeDevice") }}
        </button>
      </li>
    </ul>
  </div>
</template>

<script setup>
import { computed } from "vue";
import { useLocale } from "@/i18n";
import { parseSessionDevice } from "@/features/auth/utils/session-device";

const props = defineProps({
  sessions: { type: Array, default: () => [] },
  oauth: { type: Object, default: null },
  busy: Boolean,
  showOauth: { type: Boolean, default: true },
  bordered: Boolean,
});
const emit = defineEmits(["revoke"]);

const { t, date: formatLocaleDate } = useLocale();
const parsedSessions = computed(() =>
  props.sessions.map((session) => ({
    ...session,
    parsed: parseSessionDevice(session.device),
  })),
);
const formatDate = (value, dateStyle = "medium") =>
  formatLocaleDate(value, {
    dateStyle,
    timeStyle: "short",
  });
</script>
