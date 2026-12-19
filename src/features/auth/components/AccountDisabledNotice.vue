<template>
  <div
    v-if="compact"
    role="status"
    class="alert alert-soft"
    :class="isTemporary ? 'alert-warning' : 'alert-error'"
  >
    <i
      :class="isTemporary ? 'ri-time-line' : 'ri-user-forbid-line'"
      class="shrink-0 self-start text-lg"
      aria-hidden="true"
    ></i>
    <div class="min-w-0 flex-1 space-y-1.5">
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span class="font-semibold">{{ summaryText }}</span>
      </div>
      <p
        v-if="formattedDisabledUntil"
        class="flex flex-wrap text-xs text-base-content/75 font-mono"
      >
        <span>
          {{ t("auth.disabledNotice.disabledUntil") }}
        </span>
        <time :datetime="disabledUntilIso">{{ formattedDisabledUntil }}</time>
        <span v-if="isTemporary && remainingLabel" class="badge badge-xs ms-1">
          {{
            t("auth.disabledNotice.remainingBadge", {
              duration: remainingLabel,
            })
          }}
        </span>
      </p>
      <p
        v-if="trimmedReason"
        class="flex flex-wrap text-xs text-base-content/75 leading-relaxed whitespace-pre-line wrap-anywhere"
      >
        {{ t("auth.disabledNotice.reason") }}
        <span class="font-mono">
          {{ trimmedReason }}
        </span>
      </p>
    </div>
    <div v-if="$slots.actions" class="flex flex-wrap items-center gap-2 pt-1">
      <slot name="actions" />
    </div>
  </div>

  <div v-else class="space-y-4">
    <AccountList
      v-if="account"
      :accounts="[account]"
      :tone="isTemporary ? 'warning' : 'error'"
      :icon="isTemporary ? 'ri-time-line' : 'ri-user-forbid-line'"
    />

    <p class="text-sm leading-relaxed text-base-content/85">
      {{ summaryText }}
    </p>

    <div class="space-y-1.5">
      <dl
        v-if="formattedDisabledUntil"
        class="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-base-content"
      >
        <dt class="text-base-content/65">
          {{ t("auth.disabledNotice.disabledUntil") }}
        </dt>
        <dd class="flex flex-wrap items-center gap-2 font-mono">
          <time :datetime="disabledUntilIso">{{ formattedDisabledUntil }}</time>
          <span
            v-if="remainingLabel"
            class="badge badge-soft badge-warning badge-sm"
          >
            {{
              t("auth.disabledNotice.remainingBadge", {
                duration: remainingLabel,
              })
            }}
          </span>
        </dd>
      </dl>
      <dl
        v-if="formattedDisabledAt"
        class="flex flex-wrap gap-x-1.5 text-sm text-base-content font-mono"
      >
        <dt class="text-base-content/65">
          {{ t("auth.disabledNotice.disabledAt") }}
        </dt>
        <dd>
          <time :datetime="disabledIso">{{ formattedDisabledAt }}</time>
        </dd>
      </dl>
      <dl
        v-if="trimmedReason"
        class="flex flex-wrap gap-x-1.5 text-sm text-base-content font-mono"
      >
        <dt class="text-base-content/65">
          {{ t("auth.disabledNotice.reason") }}
        </dt>
        <dd class="whitespace-pre-line wrap-anywhere">
          {{ trimmedReason }}
        </dd>
      </dl>
    </div>

    <p
      v-if="showAppealHint"
      class="text-sm leading-relaxed text-base-content/75"
    >
      {{ t("auth.disabledNotice.appeal") }}
    </p>

    <div v-if="$slots.actions" class="space-y-2 pt-1">
      <slot name="actions" />
    </div>
  </div>
</template>

<script setup>
import { computed } from "vue";
import AccountList from "@/features/auth/components/AccountList.vue";
import { useRemainingTime } from "@/core/composables/useRemainingTime";
import { useLocale } from "@/i18n";

const props = defineProps({
  context: {
    type: String,
    default: "login",
    validator: (value) => value === "login" || value === "session",
  },
  scope: {
    type: String,
    default: "",
  },
  compact: {
    type: Boolean,
    default: false,
  },
  account: { type: Object, default: null },
  disabledAt: { type: Number, default: null },
  disabledUntil: { type: Number, default: null },
  reason: { type: String, default: "" },
  showAppealHint: { type: Boolean, default: false },
});

const { t, date } = useLocale();

const validDisabledUntil = computed(() =>
  typeof props.disabledUntil === "number" &&
  Number.isFinite(props.disabledUntil) &&
  props.disabledUntil > 0
    ? props.disabledUntil
    : null,
);
const isTemporary = computed(() => validDisabledUntil.value !== null);
const { label: remainingLabel } = useRemainingTime(validDisabledUntil);

const summaryText = computed(() => {
  if (isTemporary.value) {
    if (props.scope) {
      return t(`auth.disabledNotice.scopes.${props.scope}`);
    }
    return t(
      props.context === "session"
        ? "auth.disabledNotice.temporarySessionSummary"
        : "auth.disabledNotice.temporaryLoginSummary",
    );
  }
  return t(
    props.context === "session"
      ? "auth.disabledNotice.sessionSummary"
      : "auth.disabledNotice.loginSummary",
  );
});

const validDisabledAt = computed(() =>
  typeof props.disabledAt === "number" &&
  Number.isFinite(props.disabledAt) &&
  props.disabledAt > 0
    ? props.disabledAt
    : null,
);

const formattedDisabledAt = computed(() =>
  validDisabledAt.value
    ? date(validDisabledAt.value, { dateStyle: "medium", timeStyle: "short" })
    : "",
);

const formattedDisabledUntil = computed(() =>
  validDisabledUntil.value
    ? date(validDisabledUntil.value, {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "",
);

const disabledIso = computed(() =>
  validDisabledAt.value ? new Date(validDisabledAt.value).toISOString() : "",
);

const disabledUntilIso = computed(() =>
  validDisabledUntil.value
    ? new Date(validDisabledUntil.value).toISOString()
    : "",
);

const trimmedReason = computed(() =>
  typeof props.reason === "string" ? props.reason.trim() : "",
);
</script>
