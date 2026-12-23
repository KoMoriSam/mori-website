<template>
  <div class="relative grid min-w-0 gap-3">
    <fieldset class="fieldset">
      <label class="label" :for="inputId">{{
        t("games.playerIdentity")
      }}</label>
      <div class="min-w-0">
        <div class="flex items-center gap-2">
          <Avatar
            :src="usingAccount ? profile.avatarUrl || '' : ''"
            :icon="usingAccount ? '' : anonymousAvatarIcon(presetId)"
            :name="displayName"
          />
          <div :class="usingAccount ? 'min-w-0 flex-1' : 'join min-w-0 flex-1'">
            <Tooltip
              overflow-only
              placement="bottom"
              align="start"
              as="div"
              trigger-class="block"
              data-entry-nickname
              class="min-w-0 flex-1"
              :text="displayName"
            >
              <input
                :id="inputId"
                type="text"
                class="input flex w-full"
                :class="{ 'join-item': !usingAccount }"
                :value="displayName"
                readonly
                :disabled="disabled"
                :aria-describedby="`${inputId}-hint`"
              />
            </Tooltip>
            <Tooltip
              v-if="!usingAccount"
              as="button"
              type="button"
              placement="top"
              :text="t('games.rerollAnonymous')"
              :aria-label="t('games.rerollAnonymous')"
              trigger-class="btn btn-square join-item shrink-0"
              :disabled="disabled"
              @click="emit('reroll')"
            >
              <i class="ri-shuffle-line text-base" aria-hidden="true"></i>
            </Tooltip>
          </div>
          <slot name="action"></slot>
        </div>
        <p
          :id="`${inputId}-hint`"
          class="mt-1 ml-11 text-xs leading-4 text-base-content/50"
          role="status"
        >
          {{ hintText }}
        </p>
      </div>
    </fieldset>
    <div
      data-entry-profile
      class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2"
    >
      <label class="label cursor-pointer whitespace-normal text-sm">
        <input
          type="checkbox"
          class="checkbox checkbox-sm"
          :checked="!usingAccount"
          :disabled="
            disabled || Boolean(restriction) || (state.authenticated && !profile)
          "
          @change="toggleAnonymous"
        />
        {{ t("games.anonymousMode") }}
      </label>
      <template v-if="state.error">
        <span class="text-xs text-base-content/60">{{
          t(`auth.errors.${state.error}`)
        }}</span>
        <button
          type="button"
          class="btn btn-ghost btn-xs"
          :disabled="disabled"
          @click="retry"
        >
          {{ t("auth.retry") }}
        </button>
      </template>
    </div>
    <div
      v-if="restriction"
      role="status"
      class="alert alert-warning alert-soft text-xs"
    >
      <i class="ri-time-line shrink-0 text-base" aria-hidden="true"></i>
      <span class="min-w-0 flex-1">
        {{
          remainingLabel
            ? t("games.tempDisabledHintWithRemaining", {
                duration: remainingLabel,
              })
            : t("games.tempDisabledHint")
        }}
      </span>
      <RouterLink to="/account" class="btn btn-ghost btn-xs shrink-0">
        {{ t("games.viewAccountRestriction") }}
      </RouterLink>
    </div>
    <slot></slot>
  </div>
</template>

<script setup>
import { computed, useId } from "vue";
import Avatar from "@/features/auth/components/Avatar.vue";
import Tooltip from "@/ui/display/Tooltip.vue";
import { useRemainingTime } from "@/core/composables/useRemainingTime";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { useLocale } from "@/i18n";
import { PROFILE_SOURCE_STORAGE_KEY } from "@/features/games/room/utils/validation";
import {
  anonymousAvatarIcon,
  anonymousPersonaName,
} from "../../../../../shared/games/identity.js";

const props = defineProps({
  anonymous: { type: Boolean, default: true },
  presetId: { type: String, default: "leaf" },
  disabled: Boolean,
});
const emit = defineEmits(["update:anonymous", "reroll"]);

const { profile, state, retry, login } = useMoriAuth();
const { t, locale } = useLocale();
const inputId = `player-identity-${useId()}`;

const restriction = computed(() =>
  state.authenticated ? state.restriction : null,
);
const { label: remainingLabel } = useRemainingTime(
  computed(() => restriction.value?.disabledUntil ?? null),
);
const usingAccount = computed(
  () => !props.anonymous && !!profile.value && !restriction.value,
);
const displayName = computed(() => {
  if (usingAccount.value) {
    return (
      profile.value.name ||
      profile.value.username ||
      (profile.value.uid ? `#${profile.value.uid}` : "")
    );
  }
  return anonymousPersonaName(props.presetId, locale.value);
});
const hintText = computed(() => {
  if (usingAccount.value) return t("games.accountHint");
  return state.authenticated
    ? t("games.anonymousHint")
    : t("games.anonymousLoginHint");
});

function toggleAnonymous(event) {
  if (restriction.value) {
    event.target.checked = true;
    return;
  }
  const checked = event.target.checked;
  if (!checked && !state.authenticated) {
    // 授权返回后保留“使用账号资料”的选择，包括从大厅编辑弹窗发起的登录。
    try {
      localStorage.setItem(PROFILE_SOURCE_STORAGE_KEY, "account");
    } catch {
      /* Storage can be unavailable. */
    }
    event.target.checked = true;
    login();
    return;
  }
  emit("update:anonymous", checked);
}
</script>
