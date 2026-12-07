<template>
  <section class="space-y-5" aria-labelledby="admin-games-title">
    <header class="flex flex-wrap items-end justify-between gap-4">
      <div class="min-w-0">
        <p
          lang="en"
          class="mb-1.5 text-xs font-semibold tracking-widest text-base-content/60 uppercase"
        >
          Multiplayer Rooms
        </p>
        <div class="flex flex-wrap items-center gap-2.5">
          <h1
            id="admin-games-title"
            class="font-serif text-2xl font-bold tracking-tight sm:text-3xl"
          >
            {{ t("admin.sections.games") }}
          </h1>
          <template v-for="paused in pausedModules" :key="paused">
            <RouterLink
              v-if="can('admin.siteConfig')"
              :to="{ name: 'admin-site-config', hash: '#modules' }"
              class="badge badge-soft badge-warning badge-sm gap-1 hover:badge-warning"
            >
              <i class="ri-tools-line text-xs" aria-hidden="true"></i>
              {{ t("admin.moduleNames." + paused) }} ·
              {{ t("common.moduleMaintenance.badge") }}
            </RouterLink>
            <span v-else class="badge badge-soft badge-warning badge-sm gap-1">
              <i class="ri-tools-line text-xs" aria-hidden="true"></i>
              {{ t("admin.moduleNames." + paused) }} ·
              {{ t("common.moduleMaintenance.badge") }}
            </span>
          </template>
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="btn btn-outline border-base-300"
          :disabled="busy || !stats.idleRooms"
          @click="openConfirm({ kind: 'cleanup-idle' })"
        >
          <i class="ri-brush-2-line text-base" aria-hidden="true"></i>
          {{ t("admin.games.cleanupIdle") }}
          <span
            v-if="stats.idleRooms"
            class="badge badge-soft badge-xs tabular-nums"
            >{{ stats.idleRooms }}</span
          >
        </button>
        <button
          type="button"
          class="btn btn-outline border-base-300"
          :disabled="busy"
          @click="load"
        >
          <i class="ri-refresh-line text-base" aria-hidden="true"></i
          >{{ t("admin.refresh") }}
        </button>
      </div>
    </header>

    <div
      v-if="result"
      class="stats stats-vertical w-full border border-base-300 bg-base-100 sm:stats-horizontal"
    >
      <div class="stat">
        <div class="stat-figure text-base-content/50">
          <i class="ri-door-open-line text-xl" aria-hidden="true"></i>
        </div>
        <div class="stat-title">{{ t("admin.games.activeRooms") }}</div>
        <div class="stat-value tabular-nums">
          {{ number(stats.activeRooms) }}
        </div>
      </div>
      <div class="stat">
        <div class="stat-figure text-base-content/50">
          <i class="ri-sword-line text-xl" aria-hidden="true"></i>
        </div>
        <div class="stat-title">{{ t("admin.games.statuses.playing") }}</div>
        <div class="stat-value tabular-nums">
          {{ number(stats.playingRooms) }}
        </div>
      </div>
      <div class="stat">
        <div class="stat-figure text-base-content/50">
          <i class="ri-group-line text-xl" aria-hidden="true"></i>
        </div>
        <div class="stat-title">{{ t("admin.games.onlinePlayers") }}</div>
        <div class="stat-value tabular-nums">
          {{ number(stats.onlinePlayers) }}
          <span class="text-sm font-normal text-base-content/55"
            >/ {{ number(stats.totalPlayers) }}</span
          >
        </div>
      </div>
      <div class="stat">
        <div class="stat-figure text-base-content/50">
          <i class="ri-moon-line text-xl" aria-hidden="true"></i>
        </div>
        <div class="stat-title">{{ t("admin.games.idleRooms") }}</div>
        <div class="stat-value tabular-nums">{{ number(stats.idleRooms) }}</div>
      </div>
    </div>

    <StateNotice :error="error" :loading="busy && !result" />

    <div v-if="result">
      <div
        class="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-base-300"
      >
        <div
          class="-mb-px flex max-w-full min-w-0 items-center overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <div
            class="tabs tabs-border flex-nowrap"
            role="group"
            :aria-label="t('admin.status')"
          >
            <button
              v-for="option in adminGameStatuses"
              :key="option"
              type="button"
              class="tab shrink-0 gap-1.5 whitespace-nowrap"
              :class="{ 'tab-active': status === option }"
              :aria-pressed="status === option"
              @click="
                status = option;
                load();
              "
            >
              {{ t("admin.games.statuses." + option) }}
              <span class="tabular-nums text-base-content/65">{{
                result.counts[option]
              }}</span>
            </button>
          </div>
        </div>
        <div
          class="flex w-full flex-wrap items-center justify-end gap-2 pb-2 sm:w-auto"
        >
          <label class="select select-sm w-44">
            <span class="label">{{ t("admin.games.gameFilter") }}</span>
            <select
              v-model="game"
              :aria-label="t('admin.games.gameFilter')"
              @change="load"
            >
              <option value="all">{{ t("admin.games.allGames") }}</option>
              <option value="avalon">
                {{ t("admin.moduleNames.avalon") }} ({{ result.byGame.avalon }})
              </option>
              <option value="fogport">
                {{ t("admin.moduleNames.fogport") }} ({{
                  result.byGame.fogport
                }})
              </option>
            </select>
          </label>
          <form
            class="flex min-w-0 flex-1 items-center gap-2 sm:w-auto sm:flex-initial"
            @submit.prevent="load"
          >
            <label class="input input-sm min-w-0 flex-1 sm:w-52">
              <i
                class="ri-search-line text-sm text-base-content/60"
                aria-hidden="true"
              ></i>
              <input
                v-model.trim="query"
                type="search"
                :placeholder="t('admin.games.searchPlaceholder')"
                :aria-label="t('admin.games.searchPlaceholder')"
                @search="load"
              />
            </label>
            <button
              type="submit"
              class="btn btn-outline btn-sm border-base-300"
            >
              {{ t("admin.search") }}
            </button>
          </form>
        </div>
      </div>

      <StateNotice :empty="!rooms.length" />

      <table v-if="rooms.length" class="table table-sm max-md:block">
        <thead class="max-md:hidden">
          <tr>
            <th class="w-px">
              <input
                type="checkbox"
                class="checkbox checkbox-xs"
                :aria-label="t('admin.selectAll')"
                :checked="selection.allSelected.value"
                :indeterminate="selection.someSelected.value"
                @change="selection.toggleAll($event.target.checked)"
              />
            </th>
            <SortHeader
              :sort="sort"
              column="code"
              :label="t('admin.games.room')"
            />
            <SortHeader
              :sort="sort"
              column="status"
              :label="t('admin.status')"
              class="whitespace-nowrap"
            />
            <SortHeader
              :sort="sort"
              column="players"
              :label="t('admin.games.players')"
              class="whitespace-nowrap"
            />
            <SortHeader
              :sort="sort"
              column="hostName"
              :label="t('admin.games.host')"
            />
            <SortHeader
              :sort="sort"
              column="lastActivityAt"
              :label="t('admin.lastActive')"
              class="whitespace-nowrap"
            />
            <th class="w-px whitespace-nowrap text-end">
              {{ t("admin.actions") }}
            </th>
          </tr>
        </thead>
        <tbody class="max-md:block max-md:divide-y max-md:divide-base-300/70">
          <template v-for="room in rooms" :key="room.code">
            <tr
              class="hover:bg-base-200/45 max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-3 max-md:gap-y-1.5 max-md:py-3"
            >
              <td class="md:w-px max-md:hidden">
                <input
                  type="checkbox"
                  class="checkbox checkbox-xs"
                  :checked="selection.isSelected(room.code)"
                  :disabled="busy"
                  :aria-label="t('admin.selectItem') + ' · ' + room.code"
                  @change="selection.toggle(room.code, $event.target.checked)"
                />
              </td>
              <th scope="row" class="min-w-0 max-md:w-full max-md:p-0">
                <div class="flex items-center gap-2">
                  <input
                    type="checkbox"
                    class="checkbox checkbox-xs shrink-0 md:hidden"
                    :checked="selection.isSelected(room.code)"
                    :disabled="busy"
                    :aria-label="t('admin.selectItem') + ' · ' + room.code"
                    @change="selection.toggle(room.code, $event.target.checked)"
                  />
                  <button
                    type="button"
                    class="link link-hover font-mono text-sm font-semibold tracking-wider"
                    @click="toggleExpand(room.code)"
                  >
                    {{ room.code }}
                  </button>
                  <span class="badge badge-soft badge-xs gap-1">
                    <i :class="gameIcons[room.gameType]" aria-hidden="true"></i>
                    {{ t("admin.moduleNames." + room.gameType) }}
                  </span>
                  <span
                    v-if="room.onlineCount === 0"
                    class="badge badge-ghost badge-xs"
                  >
                    {{ t("admin.games.allOffline") }}
                  </span>
                </div>
              </th>
              <td class="max-md:p-0">
                <span
                  class="badge badge-soft badge-sm"
                  :class="statusStyle[room.status]"
                >
                  {{ t("admin.games.statuses." + room.status) }}
                  <template v-if="room.round > 0">
                    · #{{ room.round }}</template
                  >
                </span>
              </td>
              <td class="tabular-nums max-md:p-0 max-md:text-xs">
                <span class="inline-flex items-center gap-1.5">
                  <span
                    class="status status-xs"
                    :class="
                      room.onlineCount > 0 ? 'status-success' : 'status-neutral'
                    "
                  ></span>
                  <span>{{ room.onlineCount }} / {{ room.playerCount }}</span>
                </span>
              </td>
              <td
                class="max-w-36 truncate text-sm max-md:p-0 max-md:text-xs max-md:text-base-content/75"
                :title="room.hostName"
              >
                {{ room.hostName || "—" }}
              </td>
              <td
                class="whitespace-nowrap text-xs text-base-content/70 max-md:p-0"
              >
                <span>{{ formatDate(room.lastActivityAt) }}</span>
                <span class="block text-xs text-base-content/55">{{
                  formatExpiry(room.expiresAt)
                }}</span>
              </td>
              <td
                class="whitespace-nowrap text-end md:w-px max-md:ms-auto max-md:p-0"
              >
                <div class="inline-flex justify-end gap-1">
                  <button
                    type="button"
                    class="btn btn-ghost btn-sm"
                    @click="toggleExpand(room.code)"
                  >
                    <i
                      :class="
                        expanded.has(room.code)
                          ? 'ri-arrow-up-s-line'
                          : 'ri-group-line'
                      "
                      class="text-sm"
                      aria-hidden="true"
                    ></i>
                    {{ t("admin.games.members") }}
                  </button>
                  <ActionMenu
                    :label="t('admin.actions') + ' · ' + room.code"
                    :disabled="busy"
                    :groups="roomActionGroups(room)"
                    trigger-class="btn btn-ghost btn-square btn-sm"
                    @select="(action) => chooseRoomAction(action, room)"
                  >
                    <template #trigger
                      ><i
                        class="ri-more-2-fill text-base"
                        aria-hidden="true"
                      ></i
                    ></template>
                  </ActionMenu>
                </div>
              </td>
            </tr>

            <tr
              v-if="expanded.has(room.code)"
              class="bg-base-200/45 max-md:block"
            >
              <td colspan="7" class="p-3 md:ps-10 max-md:block">
                <div
                  v-if="detailLoading.has(room.code) && !details[room.code]"
                  class="flex items-center gap-2 py-4 text-xs text-base-content/65"
                >
                  <span class="loading loading-spinner loading-xs"></span
                  >{{ t("admin.loading") }}
                </div>
                <div
                  v-else-if="detailErrors[room.code]"
                  class="alert alert-warning alert-soft"
                >
                  <span>{{ detailErrors[room.code] }}</span>
                </div>
                <div v-else-if="details[room.code]" class="space-y-3">
                  <div
                    class="flex flex-wrap items-center justify-between gap-2 min-h-9 text-xs text-base-content/70"
                  >
                    <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span
                        v-if="details[room.code].phase"
                        class="badge badge-ghost badge-xs font-mono"
                      >
                        {{ details[room.code].phase }}
                      </span>
                      <span
                        >{{ t("admin.games.createdAt") }} ·
                        {{ formatDate(details[room.code].createdAt) }}</span
                      >
                      <span>{{
                        t("admin.games.playerLimit", details[room.code].limits)
                      }}</span>
                    </div>
                    <div class="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        class="btn btn-ghost btn-xs"
                        @click="copyInvite(details[room.code])"
                      >
                        <i class="ri-link text-xs" aria-hidden="true"></i
                        >{{ t("admin.games.copyInvite") }}
                      </button>
                      <RouterLink
                        :to="{
                          name: details[room.code].gameType,
                          query: { room: details[room.code].code },
                        }"
                        class="btn btn-ghost btn-xs"
                      >
                        <i
                          class="ri-external-link-line text-xs"
                          aria-hidden="true"
                        ></i
                        >{{ t("admin.games.openRoom") }}
                      </RouterLink>
                      <button
                        type="button"
                        class="btn btn-ghost btn-square btn-xs"
                        :aria-label="t('admin.refresh')"
                        :disabled="detailLoading.has(room.code)"
                        @click="inspectRoom(room.code)"
                      >
                        <i
                          class="ri-refresh-line text-sm"
                          aria-hidden="true"
                        ></i>
                      </button>
                    </div>
                  </div>

                  <ul
                    class="list rounded-box border border-base-300 bg-base-100"
                  >
                    <li
                      v-for="player in details[room.code].players"
                      :key="player.id"
                      class="list-row items-center gap-3"
                    >
                      <span
                        class="w-6 shrink-0 font-mono text-xs text-base-content/50 tabular-nums"
                        >#{{ player.seat + 1 }}</span
                      >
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
                            >{{ player.nickname }}</span
                          >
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
                            :class="
                              player.online ? 'badge-success' : 'badge-ghost'
                            "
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
                            v-if="
                              details[room.code].status === 'lobby' &&
                              player.ready
                            "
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
                            t('admin.games.transferHost') +
                            ' · ' +
                            player.nickname
                          "
                          :disabled="busy"
                          trigger-class="btn btn-ghost btn-square btn-xs"
                          placement="top"
                          @click="
                            runRoomAction(room.code, 'transfer-host', {
                              playerId: player.id,
                            })
                          "
                        >
                          <i
                            class="ri-vip-crown-line text-sm"
                            aria-hidden="true"
                          ></i>
                        </Tooltip>
                        <Tooltip
                          v-if="details[room.code].status !== 'playing'"
                          as="button"
                          type="button"
                          :text="t('admin.games.kickPlayer')"
                          :aria-label="
                            t('admin.games.kickPlayer') +
                            ' · ' +
                            player.nickname
                          "
                          :disabled="busy"
                          trigger-class="btn btn-ghost btn-square btn-xs text-error"
                          placement="top"
                          @click="
                            openConfirm({
                              kind: 'kick',
                              code: room.code,
                              player,
                            })
                          "
                        >
                          <i
                            class="ri-user-unfollow-line text-sm"
                            aria-hidden="true"
                          ></i>
                        </Tooltip>
                      </div>
                    </li>
                  </ul>
                </div>
              </td>
            </tr>
          </template>
        </tbody>
      </table>

      <BatchBar
        :count="selection.count.value"
        :busy="busy"
        @clear="selection.clear()"
      >
        <button
          type="button"
          class="btn btn-outline btn-sm border-base-300 text-error"
          :disabled="busy"
          @click="
            openConfirm({
              kind: 'batch-dissolve',
              rooms: [...selection.selectedItems.value],
            })
          "
        >
          <i class="ri-delete-bin-line text-sm" aria-hidden="true"></i
          >{{ t("admin.games.dissolve") }}
        </button>
      </BatchBar>
    </div>

    <Modal
      :visible="Boolean(pending)"
      :title="confirmTitle"
      :description="confirmDescription"
      button-mode="confirm"
      :button-text="t('admin.confirm')"
      :cancel-text="t('admin.cancel')"
      :on-submit="executeConfirm"
      @close="pending = null"
    />
  </section>
</template>

<script setup>
import { computed, onMounted, reactive, ref, shallowRef } from "vue";
import { useRouter } from "vue-router";
import { useLocale } from "@/i18n";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import { useAdminRequest } from "@/features/admin/composables/useAdminRequest";
import { useBatchSelection } from "@/features/admin/composables/useBatchSelection";
import { useTableSort } from "@/features/admin/composables/useTableSort";
import { useToast } from "@/core/composables/useToast";
import { fetchJson } from "@/core/api/http";
import Avatar from "@/features/auth/components/Avatar.vue";
import Tooltip from "@/ui/display/Tooltip.vue";
import ActionMenu from "@/ui/display/ActionMenu.vue";
import Modal from "@/ui/overlay/Modal.vue";
import { adminGameStatuses, adminPath } from "../../../../shared/admin.js";
import { playerAvatarIcon } from "../../../../shared/games/identity.js";
import { formatUid } from "../../../../shared/users.js";
import BatchBar from "@/features/admin/components/BatchBar.vue";
import SortHeader from "@/features/admin/components/SortHeader.vue";
import StateNotice from "@/features/admin/components/StateNotice.vue";

const { t, number, locale } = useLocale();
const { can } = useMoriAuth();
const router = useRouter();
const toast = useToast({ soft: true });
const { busy, error, result, run } = useAdminRequest();

const status = ref("all");
const game = ref("all");
const query = ref("");
const expanded = reactive(new Set());
const details = reactive({});
const detailLoading = reactive(new Set());
const detailErrors = reactive({});
const pending = shallowRef(null);

const gameIcons = { avalon: "ri-sword-line", fogport: "ri-building-2-line" };
const statusStyle = {
  lobby: "badge-info",
  playing: "badge-success",
  finished: "badge-ghost",
};
const statusOrder = { playing: 3, lobby: 2, finished: 1 };
const sort = useTableSort({
  defaultKey: "lastActivityAt",
  defaultDir: "desc",
  columns: {
    code: { type: "string", get: (room) => room.code, defaultDir: "asc" },
    status: {
      type: "number",
      get: (room) => statusOrder[room.status] ?? 0,
      defaultDir: "desc",
    },
    players: {
      compare: (a, b) =>
        a.onlineCount - b.onlineCount || a.playerCount - b.playerCount,
      defaultDir: "desc",
    },
    hostName: {
      type: "string",
      get: (room) => room.hostName || "",
      defaultDir: "asc",
    },
    lastActivityAt: {
      type: "date",
      get: (room) => Number(room.lastActivityAt) || 0,
      defaultDir: "desc",
    },
  },
});

const rooms = computed(() => sort.sortRows(result.value?.rooms ?? []));
const stats = computed(
  () =>
    result.value?.stats ?? {
      activeRooms: 0,
      playingRooms: 0,
      totalPlayers: 0,
      onlinePlayers: 0,
      idleRooms: 0,
    },
);
const pausedModules = computed(() =>
  Object.entries(result.value?.modules ?? {})
    .filter(([, cfg]) => cfg && cfg.enabled === false)
    .map(([id]) => id),
);
const selection = useBatchSelection(rooms, { idKey: "code" });

const formatDate = (value) =>
  new Intl.DateTimeFormat(locale.value, {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));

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

function formatExpiry(expiresAt) {
  const remainingMs = expiresAt - (result.value?.serverNow ?? Date.now());
  if (remainingMs <= 0) return t("admin.games.expiringSoon");
  const hours = Math.floor(remainingMs / 3_600_000);
  if (hours >= 1) return t("admin.games.expiresInHours", { count: hours });
  const minutes = Math.max(1, Math.ceil(remainingMs / 60_000));
  return t("admin.games.expiresInMinutes", { count: minutes });
}

function load() {
  selection.clear();
  return run(
    "games?" +
      new URLSearchParams({
        status: status.value,
        game: game.value,
        q: query.value,
      }),
  );
}
onMounted(() => void load());

async function inspectRoom(code) {
  detailLoading.add(code);
  delete detailErrors[code];
  try {
    const payload = await fetchJson(
      `${adminPath}/games/rooms/${encodeURIComponent(code)}`,
      { cache: "no-store" },
    );
    details[code] = payload.room;
  } catch (failure) {
    detailErrors[code] = t(
      failure.status === 404 ? "admin.gameRoomNotFound" : "admin.failed",
    );
    if (failure.status === 404) {
      delete details[code];
      void load();
    }
  } finally {
    detailLoading.delete(code);
  }
}

function toggleExpand(code) {
  if (expanded.has(code)) {
    expanded.delete(code);
    return;
  }
  expanded.add(code);
  void inspectRoom(code);
}

function roomActionGroups(room) {
  const primary = [];
  if (room.status === "playing") {
    primary.push({
      id: "end",
      icon: "ri-stop-circle-line",
      label: t("admin.games.endRound"),
    });
  }
  if (room.status === "finished") {
    primary.push({
      id: "reset",
      icon: "ri-restart-line",
      label: t("admin.games.resetLobby"),
    });
  }
  primary.push(
    { id: "copy", icon: "ri-link", label: t("admin.games.copyInvite") },
    {
      id: "open",
      icon: "ri-external-link-line",
      label: t("admin.games.openRoom"),
    },
  );
  return [
    { items: primary },
    {
      items: [
        {
          id: "dissolve",
          icon: "ri-delete-bin-line",
          label: t("admin.games.dissolve"),
          destructive: true,
        },
      ],
    },
  ];
}

function copyInvite(room) {
  const href = new URL(
    router.resolve({ name: room.gameType, query: { room: room.code } }).href,
    window.location.origin,
  ).href;
  void navigator.clipboard.writeText(href).then(
    () => toast.success(t("admin.games.inviteCopied")),
    () => toast.error(t("admin.failed")),
  );
}

function chooseRoomAction(action, room) {
  if (action === "copy") return copyInvite(room);
  if (action === "open")
    return void router.push({
      name: room.gameType,
      query: { room: room.code },
    });
  if (action === "reset") return void runRoomAction(room.code, "reset");
  openConfirm({ kind: action, room });
}

function openConfirm(target) {
  pending.value = target;
}

const confirmTitle = computed(() => {
  const map = {
    dissolve: "admin.games.dissolve",
    "batch-dissolve": "admin.games.dissolve",
    "cleanup-idle": "admin.games.cleanupIdle",
    end: "admin.games.endRound",
    kick: "admin.games.kickPlayer",
  };
  return pending.value ? t(map[pending.value.kind]) : "";
});

const confirmDescription = computed(() => {
  const current = pending.value;
  if (!current) return "";
  if (current.kind === "dissolve") {
    return t("admin.games.confirmDissolve", {
      code: current.room.code,
      online: current.room.onlineCount,
    });
  }
  if (current.kind === "batch-dissolve") {
    const online = current.rooms.reduce(
      (sum, item) => sum + item.onlineCount,
      0,
    );
    return t("admin.games.confirmBatchDissolve", {
      count: current.rooms.length,
      online,
    });
  }
  if (current.kind === "cleanup-idle") {
    return t("admin.games.confirmCleanupIdle", {
      count: stats.value.idleRooms,
    });
  }
  if (current.kind === "end") {
    return t("admin.games.confirmEndRound", { code: current.room.code });
  }
  if (current.kind === "kick") {
    return t("admin.games.confirmKick", {
      nickname: current.player.nickname,
      code: current.code,
    });
  }
  return "";
});

async function runRoomAction(code, action, extra = {}) {
  const payload = await run(`games/rooms/${encodeURIComponent(code)}/actions`, {
    method: "POST",
    data: { action, ...extra },
    replace: false,
  });
  if (!payload) return;
  if (payload.dissolved) {
    expanded.delete(code);
    delete details[code];
  } else if (payload.room) {
    details[code] = payload.room;
  }
  await load();
}

async function dissolveSingle(code) {
  const payload = await run(`games/rooms/${encodeURIComponent(code)}`, {
    method: "DELETE",
    data: {},
    replace: false,
  });
  if (!payload) return;
  expanded.delete(code);
  delete details[code];
  await load();
}

async function runBatch(data) {
  const payload = await run("games/batch", {
    method: "POST",
    data,
    replace: false,
  });
  if (!payload) return;
  for (const code of payload.codes ?? []) {
    expanded.delete(code);
    delete details[code];
  }
  await load();
}

function executeConfirm() {
  const current = pending.value;
  if (!current) return;
  if (current.kind === "dissolve")
    return void dissolveSingle(current.room.code);
  if (current.kind === "batch-dissolve") {
    return void runBatch({
      action: "dissolve",
      codes: current.rooms.map((item) => item.code),
    });
  }
  if (current.kind === "cleanup-idle")
    return void runBatch({ action: "cleanup-idle" });
  if (current.kind === "end")
    return void runRoomAction(current.room.code, "end");
  if (current.kind === "kick")
    return void runRoomAction(current.code, "kick", {
      playerId: current.player.id,
    });
}
</script>
