<template>
  <div
    v-if="loading && !detail"
    class="flex items-center gap-2 py-4 text-xs text-base-content/65"
  >
    <span class="loading loading-spinner loading-xs"></span>
    {{ t("admin.loading") }}
  </div>
  <div v-else-if="error" class="alert alert-warning alert-soft">
    <span>{{ error }}</span>
  </div>
  <div v-else-if="detail" class="space-y-2.5 sm:space-y-3">
    <div
      class="flex flex-wrap items-center justify-between gap-2 text-xs text-base-content/70 sm:min-h-9"
    >
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span
          v-if="detail.phase"
          class="badge badge-ghost badge-xs font-mono"
        >
          {{ detail.phase }}
        </span>
        <span>
          {{ t("admin.games.createdAt") }} · {{ formatDate(detail.createdAt) }}
        </span>
        <span>{{ t("admin.games.playerLimit", detail.limits) }}</span>
      </div>
      <div class="flex flex-wrap items-center gap-1">
        <button
          type="button"
          class="btn btn-ghost btn-xs"
          @click="emit('copy-invite', detail)"
        >
          <i class="ri-link text-xs" aria-hidden="true"></i>
          {{ t("admin.games.copyInvite") }}
        </button>
        <RouterLink
          :to="{ name: detail.gameType, query: { room: detail.code } }"
          class="btn btn-ghost btn-xs"
        >
          <i class="ri-external-link-line text-xs" aria-hidden="true"></i>
          {{ t("admin.games.openRoom") }}
        </RouterLink>
        <button
          type="button"
          class="btn btn-ghost btn-square btn-xs"
          :aria-label="t('admin.refresh')"
          :disabled="loading"
          @click="emit('refresh', detail.code)"
        >
          <i class="ri-refresh-line text-sm" aria-hidden="true"></i>
        </button>
      </div>
    </div>

    <ul class="list rounded-box border border-base-300 bg-base-100">
      <li
        v-for="player in detail.players"
        :key="player.id"
        class="list-row items-center gap-2 sm:gap-3"
      >
        <span
          class="w-6 shrink-0 font-mono text-xs text-base-content/50 tabular-nums"
        >
          #{{ player.seat + 1 }}
        </span>
        <Avatar
          :src="player.avatarUrl"
          :icon="playerAvatarIcon(player)"
          :name="player.nickname"
          class="shrink-0"
        />
        <div class="list-col-grow min-w-0">
          <div class="flex flex-wrap items-center gap-1.5">
            <span
              class="max-w-44 truncate font-medium"
              :title="player.nickname"
            >
              {{ player.nickname }}
            </span>
            <span
              v-if="player.isHost"
              class="badge badge-soft badge-primary badge-xs"
            >
              {{ t("admin.games.host") }}
            </span>
            <span class="badge badge-ghost badge-xs">
              {{
                t(
                  player.profileSource === "account"
                    ? "admin.games.accountPlayer"
                    : "admin.games.anonymousPlayer",
                )
              }}
            </span>
            <span
              v-if="formatAccountTrace(player)"
              class="max-w-52 truncate font-mono text-xs text-base-content/60"
              :title="formatAccountTrace(player)"
            >
              {{ formatAccountTrace(player) }}
            </span>
            <span
              class="badge badge-soft badge-xs"
              :class="player.online ? 'badge-success' : 'badge-ghost'"
            >
              {{
                t(
                  player.online
                    ? "admin.games.online"
                    : "admin.games.offline",
                )
              }}
            </span>
            <span
              v-if="detail.status === 'lobby' && player.ready"
              class="badge badge-soft badge-info badge-xs"
            >
              {{ t("admin.games.ready") }}
            </span>
            <span
              v-if="player.departed"
              class="badge badge-soft badge-warning badge-xs"
            >
              {{ t("admin.games.departed") }}
            </span>
          </div>
        </div>
        <div class="flex shrink-0 items-center gap-1">
          <Tooltip
            v-if="!player.isHost"
            as="button"
            type="button"
            :text="t('admin.games.transferHost')"
            :aria-label="
              t('admin.games.transferHost') + ' · ' + player.nickname
            "
            :disabled="busy"
            trigger-class="btn btn-ghost btn-square btn-xs"
            placement="top"
            @click="emit('transfer-host', detail.code, player.id)"
          >
            <i class="ri-vip-crown-line text-sm" aria-hidden="true"></i>
          </Tooltip>
          <Tooltip
            v-if="detail.status !== 'playing'"
            as="button"
            type="button"
            :text="t('admin.games.kickPlayer')"
            :aria-label="
              t('admin.games.kickPlayer') + ' · ' + player.nickname
            "
            :disabled="busy"
            trigger-class="btn btn-ghost btn-square btn-xs text-error"
            placement="top"
            @click="emit('kick', detail.code, player)"
          >
            <i class="ri-user-unfollow-line text-sm" aria-hidden="true"></i>
          </Tooltip>
        </div>
      </li>
    </ul>
  </div>
</template>

<script setup>
import { useLocale } from "@/i18n";
import Avatar from "@/features/auth/components/Avatar.vue";
import Tooltip from "@/ui/display/Tooltip.vue";
import { playerAvatarIcon } from "../../../../shared/games/identity.js";
import { formatUid } from "../../../../shared/users.js";

defineProps({
  detail: { type: Object, default: null },
  loading: Boolean,
  error: { type: String, default: "" },
  busy: Boolean,
  formatDate: { type: Function, required: true },
});

const emit = defineEmits(["copy-invite", "refresh", "transfer-host", "kick"]);
const { t } = useLocale();

function formatAccountTrace(player) {
  const account = player?.account;
  if (!account) return "";
  const parts = [];
  const uidLabel = formatUid(account.uid);
  if (uidLabel) parts.push(uidLabel);
  if (account.username) {
    parts.push(`@${account.username}`);
  } else if (account.nickname && account.nickname !== player.nickname) {
    parts.push(account.nickname);
  }
  return parts.join(" · ");
}
</script>
