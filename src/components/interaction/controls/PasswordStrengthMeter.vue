<template>
  <div class="mt-2 space-y-2" aria-live="polite">
    <div class="flex items-center justify-between gap-2 text-xs">
      <div class="grid flex-1 grid-cols-4 gap-1" role="presentation">
        <span
          v-for="segment in 4"
          :key="segment"
          class="h-1.5 rounded-full transition-colors"
          :class="segment <= strength.score ? barColorClass : 'bg-base-300'"
        ></span>
      </div>
      <span
        v-if="strength.score > 0"
        class="shrink-0 font-medium"
        :class="textColorClass"
      >
        {{ t(`common.password.levels.${strength.level}`) }}
      </span>
    </div>

    <ul class="space-y-1 text-xs">
      <li
        v-for="item in criteria"
        :key="item.key"
        class="flex items-center gap-1.5"
        :class="item.ok ? 'text-success' : 'text-base-content/60'"
      >
        <i
          :class="item.ok ? 'ri-checkbox-circle-fill' : 'ri-checkbox-blank-circle-line opacity-50'"
          class="shrink-0 text-sm"
          aria-hidden="true"
        ></i>
        <span>{{ item.label }}</span>
      </li>
    </ul>
  </div>
</template>

<script setup>
import { computed } from "vue";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  evaluatePasswordStrength,
} from "../../../../shared/password.js";
import { useLocale } from "@/i18n";

const props = defineProps({
  password: { type: String, default: "" },
  email: { type: String, default: "" },
  username: { type: String, default: "" },
  nickname: { type: String, default: "" },
  login: { type: String, default: "" },
});

const { t } = useLocale();

const strength = computed(() =>
  evaluatePasswordStrength(props.password, {
    email: props.email,
    username: props.username,
    nickname: props.nickname,
    login: props.login,
  }),
);

const barColorClass = computed(() => {
  if (strength.value.score <= 1) return "bg-error";
  if (strength.value.score === 2) return "bg-warning";
  if (strength.value.score === 3) return "bg-info";
  return "bg-success";
});

const textColorClass = computed(() => {
  if (strength.value.score <= 1) return "text-error";
  if (strength.value.score === 2) return "text-warning";
  if (strength.value.score === 3) return "text-info";
  return "text-success";
});

const criteria = computed(() => [
  {
    key: "length",
    ok: strength.value.checks.length,
    label: t("common.password.ruleLength", {
      min: PASSWORD_MIN_LENGTH,
      max: PASSWORD_MAX_LENGTH,
    }),
  },
  {
    key: "variety",
    ok: strength.value.checks.variety,
    label: t("common.password.ruleVariety"),
  },
  {
    key: "notWeak",
    ok: Boolean(props.password) && strength.value.checks.notWeak,
    label: t("common.password.ruleNotWeak"),
  },
]);
</script>
