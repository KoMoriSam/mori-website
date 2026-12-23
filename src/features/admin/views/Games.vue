<template>
  <section class="space-y-3.5 sm:space-y-5" aria-labelledby="admin-games-title">
    <header
      class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:items-end sm:gap-4"
    >
      <div class="min-w-0">
        <p
          lang="en"
          class="mb-1.5 hidden text-xs font-semibold tracking-widest text-base-content/60 uppercase sm:block"
        >
          Multiplayer Rooms
        </p>
        <div class="flex flex-wrap items-center gap-2">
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
          class="btn btn-outline max-sm:btn-square border-base-300"
          :aria-label="t('admin.refresh')"
          :disabled="busy"
          @click="load"
        >
          <i class="ri-refresh-line text-base" aria-hidden="true"></i
          ><span class="hidden sm:inline">{{ t("admin.refresh") }}</span>
        </button>
      </div>
    </header>

    <div
      v-if="result"
      class="stats w-full border border-base-300 bg-base-100 max-sm:grid max-sm:grid-flow-row max-sm:grid-cols-2 max-sm:overflow-visible sm:stats-horizontal"
    >
      <div
        class="stat min-w-0 max-sm:border-0 max-sm:odd:border-e max-sm:odd:border-dashed max-sm:odd:border-base-content/10 max-sm:[&:nth-child(-n+2)]:border-b max-sm:[&:nth-child(-n+2)]:border-dashed max-sm:[&:nth-child(-n+2)]:border-base-content/10"
      >
        <div class="stat-figure text-base-content/50">
          <i
            class="ri-door-open-line text-lg sm:text-xl"
            aria-hidden="true"
          ></i>
        </div>
        <div class="stat-title truncate">
          {{ t("admin.games.activeRooms") }}
        </div>
        <div class="stat-value tabular-nums">
          {{ number(stats.activeRooms) }}
        </div>
      </div>
      <div
        class="stat min-w-0 max-sm:border-0 max-sm:odd:border-e max-sm:odd:border-dashed max-sm:odd:border-base-content/10 max-sm:[&:nth-child(-n+2)]:border-b max-sm:[&:nth-child(-n+2)]:border-dashed max-sm:[&:nth-child(-n+2)]:border-base-content/10"
      >
        <div class="stat-figure text-base-content/50">
          <i class="ri-sword-line text-lg sm:text-xl" aria-hidden="true"></i>
        </div>
        <div class="stat-title truncate">
          {{ t("admin.games.statuses.playing") }}
        </div>
        <div class="stat-value tabular-nums">
          {{ number(stats.playingRooms) }}
        </div>
      </div>
      <div
        class="stat min-w-0 max-sm:border-0 max-sm:odd:border-e max-sm:odd:border-dashed max-sm:odd:border-base-content/10 max-sm:[&:nth-child(-n+2)]:border-b max-sm:[&:nth-child(-n+2)]:border-dashed max-sm:[&:nth-child(-n+2)]:border-base-content/10"
      >
        <div class="stat-figure text-base-content/50">
          <i class="ri-group-line text-lg sm:text-xl" aria-hidden="true"></i>
        </div>
        <div class="stat-title truncate">
          {{ t("admin.games.onlinePlayers") }}
        </div>
        <div class="stat-value tabular-nums">
          {{ number(stats.onlinePlayers) }}
          <span class="text-sm font-normal text-base-content/55"
            >/ {{ number(stats.totalPlayers) }}</span
          >
        </div>
      </div>
      <div
        class="stat min-w-0 max-sm:border-0 max-sm:odd:border-e max-sm:odd:border-dashed max-sm:odd:border-base-content/10 max-sm:[&:nth-child(-n+2)]:border-b max-sm:[&:nth-child(-n+2)]:border-dashed max-sm:[&:nth-child(-n+2)]:border-base-content/10"
      >
        <div class="stat-figure text-base-content/50">
          <i class="ri-moon-line text-lg sm:text-xl" aria-hidden="true"></i>
        </div>
        <div class="stat-title truncate">{{ t("admin.games.idleRooms") }}</div>
        <div class="stat-value tabular-nums">{{ number(stats.idleRooms) }}</div>
      </div>
    </div>

    <StateNotice :error="error" :loading="busy && !result" />

    <div v-if="result">
      <div
        class="flex flex-col gap-2 xl:flex-row xl:flex-nowrap xl:items-end xl:justify-between xl:gap-x-4 xl:border-b xl:border-base-300"
      >
        <div class="min-w-0 flex-1 max-xl:border-b max-xl:border-base-300">
          <div
            class="-mb-px flex items-center overflow-x-auto scrollbar-none [&::-webkit-scrollbar]:hidden"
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
                :class="{ 'tab-active font-medium': status === option }"
                :aria-pressed="status === option"
                @click="
                  status = option;
                  load();
                "
              >
                {{ t("admin.games.statuses." + option) }}
                <span class="text-xs opacity-65 tabular-nums">{{
                  result.counts[option]
                }}</span>
              </button>
            </div>
          </div>
        </div>
        <div
          class="flex w-full shrink-0 flex-wrap items-center justify-end gap-2 pb-1 md:border-b md:border-base-300/70 md:pb-2 xl:w-auto xl:border-b-0"
        >
          <label class="select select-sm w-full sm:w-44">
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

      <template v-if="rooms.length">
        <MobileTableBar
          :selection="selection"
          :sort="sort"
          :columns="sortColumns"
          :disabled="busy"
        />

        <ul class="divide-y divide-base-300/75 md:hidden">
          <li v-for="room in rooms" :key="room.code" class="px-1 py-2.5">
            <div class="flex items-center gap-2.5">
              <input
                type="checkbox"
                class="checkbox checkbox-xs shrink-0"
                :checked="selection.isSelected(room.code)"
                :disabled="busy"
                :aria-label="t('admin.selectItem') + ' · ' + room.code"
                @change="selection.toggle(room.code, $event.target.checked)"
              />
              <div class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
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
              <div class="flex shrink-0 items-center gap-1">
                <span
                  class="badge badge-soft badge-xs"
                  :class="statusStyle[room.status]"
                >
                  {{ t("admin.games.statuses." + room.status) }}
                  <template v-if="room.round > 0">
                    · #{{ room.round }}</template
                  >
                </span>
                <ActionMenu
                  :label="t('admin.actions') + ' · ' + room.code"
                  :disabled="busy"
                  :groups="roomActionGroups(room)"
                  align="end"
                  trigger-class="btn btn-ghost btn-square btn-sm"
                  @select="(action) => chooseRoomAction(action, room)"
                >
                  <template #trigger>
                    <i class="ri-more-2-fill text-base" aria-hidden="true"></i>
                  </template>
                </ActionMenu>
              </div>
            </div>

            <div
              class="mt-1.5 flex items-center justify-between gap-2 ps-6 text-xs"
            >
              <div class="min-w-0 flex-1 space-y-0.5 text-base-content/70">
                <div
                  class="flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums"
                >
                  <span class="inline-flex items-center gap-1.5">
                    <span
                      class="status status-xs"
                      :class="
                        room.onlineCount > 0
                          ? 'status-success'
                          : 'status-neutral'
                      "
                    ></span>
                    <span>{{ room.onlineCount }} / {{ room.playerCount }}</span>
                  </span>
                  <span class="truncate" :title="room.hostName">{{
                    room.hostName || "—"
                  }}</span>
                </div>
                <div
                  class="flex flex-wrap items-center gap-x-1.5 text-base-content/55 tabular-nums"
                >
                  <span>{{ formatDate(room.lastActivityAt) }}</span>
                  <span aria-hidden="true">·</span>
                  <span>{{ formatExpiry(room.expiresAt) }}</span>
                </div>
              </div>
              <button
                type="button"
                class="btn btn-ghost btn-sm shrink-0"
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
            </div>

            <div
              v-if="expanded.has(room.code)"
              class="mt-2.5 rounded-box border border-base-300/80 bg-base-200/45 p-2.5"
            >
              <GameRoomDetail
                :detail="details[room.code]"
                :loading="detailLoading.has(room.code)"
                :error="detailErrors[room.code]"
                :busy="busy"
                :format-date="formatDate"
                @copy-invite="copyInvite"
                @refresh="inspectRoom"
                @transfer-host="
                  (code, playerId) =>
                    runRoomAction(code, 'transfer-host', { playerId })
                "
                @kick="
                  (code, player) => openConfirm({ kind: 'kick', code, player })
                "
              />
            </div>
          </li>
        </ul>

        <div class="hidden overflow-x-auto md:block">
          <table class="table table-sm">
            <thead>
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
            <tbody>
              <template v-for="room in rooms" :key="room.code">
                <tr class="hover:bg-base-200/45">
                  <td class="w-px">
                    <input
                      type="checkbox"
                      class="checkbox checkbox-xs"
                      :checked="selection.isSelected(room.code)"
                      :disabled="busy"
                      :aria-label="t('admin.selectItem') + ' · ' + room.code"
                      @change="
                        selection.toggle(room.code, $event.target.checked)
                      "
                    />
                  </td>
                  <th scope="row" class="min-w-0">
                    <div class="flex items-center gap-2">
                      <button
                        type="button"
                        class="link link-hover font-mono text-sm font-semibold tracking-wider"
                        @click="toggleExpand(room.code)"
                      >
                        {{ room.code }}
                      </button>
                      <span class="badge badge-soft badge-xs gap-1">
                        <i
                          :class="gameIcons[room.gameType]"
                          aria-hidden="true"
                        ></i>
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
                  <td>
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
                  <td class="tabular-nums">
                    <span class="inline-flex items-center gap-1.5">
                      <span
                        class="status status-xs"
                        :class="
                          room.onlineCount > 0
                            ? 'status-success'
                            : 'status-neutral'
                        "
                      ></span>
                      <span
                        >{{ room.onlineCount }} / {{ room.playerCount }}</span
                      >
                    </span>
                  </td>
                  <td class="max-w-36 truncate text-sm" :title="room.hostName">
                    {{ room.hostName || "—" }}
                  </td>
                  <td class="whitespace-nowrap text-xs text-base-content/70">
                    <span>{{ formatDate(room.lastActivityAt) }}</span>
                    <span class="block text-xs text-base-content/55">{{
                      formatExpiry(room.expiresAt)
                    }}</span>
                  </td>
                  <td class="w-px whitespace-nowrap text-end">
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

                <tr v-if="expanded.has(room.code)" class="bg-base-200/45">
                  <td colspan="7" class="p-3 ps-10">
                    <GameRoomDetail
                      :detail="details[room.code]"
                      :loading="detailLoading.has(room.code)"
                      :error="detailErrors[room.code]"
                      :busy="busy"
                      :format-date="formatDate"
                      @copy-invite="copyInvite"
                      @refresh="inspectRoom"
                      @transfer-host="
                        (code, playerId) =>
                          runRoomAction(code, 'transfer-host', { playerId })
                      "
                      @kick="
                        (code, player) =>
                          openConfirm({ kind: 'kick', code, player })
                      "
                    />
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
      </template>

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
import ActionMenu from "@/ui/display/ActionMenu.vue";
import Modal from "@/ui/overlay/Modal.vue";
import { adminGameStatuses, adminPath } from "../../../../shared/admin.js";
import BatchBar from "@/features/admin/components/BatchBar.vue";
import GameRoomDetail from "@/features/admin/components/GameRoomDetail.vue";
import MobileTableBar from "@/features/admin/components/MobileTableBar.vue";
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

const sortColumns = computed(() => [
  { id: "lastActivityAt", label: t("admin.lastActive") },
  { id: "status", label: t("admin.status") },
  { id: "players", label: t("admin.games.players") },
  { id: "code", label: t("admin.games.room") },
  { id: "hostName", label: t("admin.games.host") },
]);

const formatDate = (value) =>
  new Intl.DateTimeFormat(locale.value, {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));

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
