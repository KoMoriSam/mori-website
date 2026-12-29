import { defineStore, getActivePinia } from "pinia";
import { computed, nextTick, ref, watch } from "vue";
import { fetchJson } from "@/core/api/http";
import { useHydratedStorage } from "@/core/composables/storage/useHydratedStorage";
import { useReadingStateStorage } from "@/core/composables/storage/useReadingStateStorage";
import { useMoriAuth } from "@/features/auth/composables/useMoriAuth";
import {
  ANNOUNCEMENT_STORAGE_KEY,
  ROOM_CODE_RE,
  ROOM_TOKEN_RE,
  buildNextReadingStorage,
  diffAnnouncementsModel,
  diffReadingModel,
  extractLocalAnnouncementRevisions,
  extractLocalReadingSnapshot,
  isPlainObject,
  readLocalGamesFromBrowser,
  writeMergedGamesToBrowser,
} from "@/features/account/utils/activity-storage";
import {
  createEmptyAnnouncementsSyncState,
  createEmptyGamesSyncState,
  createEmptyReadingSyncState,
  mergeAnnouncementsSyncState,
  mergeGamesSyncState,
  mergeReadingSyncState,
} from "../../../shared/sync-state.js";

const SYNC_ENABLED_STORAGE_KEY = "mori:preference-sync";
const READING_PUSH_DELAY_MS = 1200;
const FAST_PUSH_DELAY_MS = 300;
const VISIBILITY_PULL_COOLDOWN_MS = 15_000;

export const useActivitySyncStore = defineStore("activity-sync", () => {
  const auth = useMoriAuth();
  const { storage: syncPreference, ready: syncPrefReady } = useHydratedStorage(
    SYNC_ENABLED_STORAGE_KEY,
    { enabled: true },
  );
  const syncEnabled = computed(() => syncPreference.value?.enabled !== false);
  const { READING_STATE, ready: readingReady } = useReadingStateStorage();
  const { storage: announcementState, ready: announcementReady } =
    useHydratedStorage(ANNOUNCEMENT_STORAGE_KEY, { readRevisions: {} });

  const started = ref(false);
  const gamesRevision = ref(0);

  let applyingRemote = false;
  let hydratedUserId = "";
  let pulling = false;
  let lastPullAt = 0;
  let pushTimer = 0;
  let pendingSections = new Set();

  let readingModel = createEmptyReadingSyncState();
  let announcementsModel = createEmptyAnnouncementsSyncState();
  let gamesModel = createEmptyGamesSyncState();
  let lastLocalReading = extractLocalReadingSnapshot({});
  let lastLocalAnnouncements = {};

  function canSync() {
    if (import.meta.env.DEV && auth.devOverrideActive?.value) return false;
    return (
      started.value &&
      syncPrefReady.value &&
      readingReady.value &&
      announcementReady.value &&
      syncEnabled.value &&
      auth.state.authenticated &&
      Boolean(auth.state.profile?.id) &&
      !auth.state.restriction
    );
  }

  function refreshLocalModelsFromStorage({ bumpMissingTimestamps = false } = {}) {
    const now = Date.now();
    const readingDiff = diffReadingModel(
      readingModel,
      lastLocalReading,
      READING_STATE.value,
      { now, bumpMissingTimestamps },
    );
    readingModel = readingDiff.model;
    lastLocalReading = readingDiff.snapshot;

    const announcementsDiff = diffAnnouncementsModel(
      announcementsModel,
      lastLocalAnnouncements,
      announcementState.value,
      { now, bumpMissingTimestamps },
    );
    announcementsModel = announcementsDiff.model;
    lastLocalAnnouncements = announcementsDiff.revisions;
  }

  async function applyMergedReadingToLocal(merged) {
    applyingRemote = true;
    try {
      const { current, mutated } = buildNextReadingStorage(
        READING_STATE.value,
        merged,
      );
      if (mutated) READING_STATE.value = current;
      lastLocalReading = extractLocalReadingSnapshot(READING_STATE.value);
    } finally {
      await nextTick();
      applyingRemote = false;
    }
  }

  async function applyMergedAnnouncementsToLocal(merged) {
    applyingRemote = true;
    try {
      const next = {};
      for (const [id, entry] of Object.entries(merged.readRevisions)) {
        next[id] = entry.rev;
      }
      const prev = extractLocalAnnouncementRevisions(announcementState.value);
      const changed =
        Object.keys(next).length !== Object.keys(prev).length ||
        Object.entries(next).some(([id, rev]) => prev[id] !== rev);
      if (changed) announcementState.value = { readRevisions: next };
      lastLocalAnnouncements = next;
    } finally {
      await nextTick();
      applyingRemote = false;
    }
  }

  function applyMergedGamesToLocal(merged) {
    if (writeMergedGamesToBrowser(merged)) gamesRevision.value += 1;
  }

  function buildPatchPayload(sections) {
    const payload = {};
    if (sections.has("reading")) payload.reading = readingModel;
    if (sections.has("announcements")) payload.announcements = announcementsModel;
    if (sections.has("games")) payload.games = gamesModel;
    return payload;
  }

  async function pushSections(sections, { keepalive = false } = {}) {
    if (!canSync() || !sections.size) return;
    const payload = buildPatchPayload(sections);
    try {
      if (keepalive && typeof window !== "undefined") {
        void window.fetch("/api/account/sync", {
          method: "PATCH",
          credentials: "same-origin",
          keepalive: true,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        return;
      }
      const data = await fetchJson("/api/account/sync", {
        method: "PATCH",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!data?.ok) return;
      if (data.reading) {
        readingModel = data.reading;
        await applyMergedReadingToLocal(readingModel);
      }
      if (data.announcements) {
        announcementsModel = data.announcements;
        await applyMergedAnnouncementsToLocal(announcementsModel);
      }
      if (data.games) {
        gamesModel = data.games;
        applyMergedGamesToLocal(gamesModel);
      }
    } catch (failure) {
      if (
        failure?.status === 401 ||
        (failure?.status === 403 &&
          failure?.payload?.error === "ACCOUNT_DISABLED")
      ) {
        void auth.retry();
      }
    }
  }

  function schedulePush(section, delay = READING_PUSH_DELAY_MS) {
    if (!canSync() || hydratedUserId !== auth.state.profile?.id) return;
    pendingSections.add(section);
    window.clearTimeout(pushTimer);
    pushTimer = window.setTimeout(() => {
      pushTimer = 0;
      const sections = new Set(pendingSections);
      pendingSections.clear();
      void pushSections(sections);
    }, delay);
  }

  async function pullAndMerge() {
    if (!canSync() || pulling) return;
    const userId = auth.state.profile.id;
    pulling = true;
    lastPullAt = Date.now();
    try {
      const remote = await fetchJson("/api/account/sync", {
        method: "GET",
        cache: "no-store",
      });
      if (!canSync() || auth.state.profile?.id !== userId) return;

      const now = Date.now();
      refreshLocalModelsFromStorage();
      const localGamesMerged = mergeGamesSyncState(
        gamesModel,
        readLocalGamesFromBrowser(now),
        now,
      );

      const mergedReading = mergeReadingSyncState(remote?.reading, readingModel);
      const mergedAnnouncements = mergeAnnouncementsSyncState(
        remote?.announcements,
        announcementsModel,
      );
      const mergedGames = mergeGamesSyncState(
        remote?.games,
        localGamesMerged,
        now,
      );

      readingModel = mergedReading;
      announcementsModel = mergedAnnouncements;
      gamesModel = mergedGames;
      hydratedUserId = userId;

      await applyMergedReadingToLocal(mergedReading);
      await applyMergedAnnouncementsToLocal(mergedAnnouncements);
      applyMergedGamesToLocal(mergedGames);

      const dirty = new Set();
      if (JSON.stringify(mergedReading) !== JSON.stringify(remote?.reading)) {
        dirty.add("reading");
      }
      if (
        JSON.stringify(mergedAnnouncements) !==
        JSON.stringify(remote?.announcements)
      ) {
        dirty.add("announcements");
      }
      if (JSON.stringify(mergedGames) !== JSON.stringify(remote?.games)) {
        dirty.add("games");
      }
      if (dirty.size) await pushSections(dirty);
    } catch (failure) {
      if (
        failure?.status === 401 ||
        (failure?.status === 403 &&
          failure?.payload?.error === "ACCOUNT_DISABLED")
      ) {
        void auth.retry();
      }
    } finally {
      pulling = false;
    }
  }

  function recordGameRoom(credentials) {
    if (
      !credentials?.code ||
      !ROOM_CODE_RE.test(credentials.code) ||
      !ROOM_TOKEN_RE.test(credentials.token)
    ) {
      return;
    }
    const now = Date.now();
    gamesModel = mergeGamesSyncState(
      gamesModel,
      {
        rooms: {
          [credentials.code]: {
            code: credentials.code,
            gameType: credentials.gameType,
            token: credentials.token,
            playerId: credentials.playerId,
            updatedAt: now,
          },
        },
        lastRooms: {
          [credentials.gameType]: { code: credentials.code, updatedAt: now },
        },
        avalonNotes: {},
      },
      now,
    );
    schedulePush("games", FAST_PUSH_DELAY_MS);
  }

  function forgetGameRoom(code, gameType = "") {
    if (!code || !ROOM_CODE_RE.test(code)) return;
    const now = Date.now();
    const lastRooms =
      gameType && gamesModel.lastRooms[gameType]?.code === code
        ? { [gameType]: { code: "", updatedAt: now } }
        : {};
    gamesModel = mergeGamesSyncState(
      gamesModel,
      {
        rooms: { [code]: { code, deleted: true, updatedAt: now } },
        lastRooms,
        avalonNotes: {},
      },
      now,
    );
    schedulePush("games", FAST_PUSH_DELAY_MS);
  }

  function recordAvalonNotes(roomCode, playerId, round, marks) {
    if (!roomCode || !playerId || !ROOM_CODE_RE.test(roomCode)) return;
    const now = Date.now();
    gamesModel = mergeGamesSyncState(
      gamesModel,
      {
        rooms: {},
        lastRooms: {},
        avalonNotes: {
          [`${roomCode}:${playerId}`]: {
            round: Number.isSafeInteger(round) ? round : 0,
            marks: isPlainObject(marks) ? { ...marks } : {},
            updatedAt: now,
          },
        },
      },
      now,
    );
    schedulePush("games", FAST_PUSH_DELAY_MS);
  }

  function getSyncedLastRoomCode(gameType) {
    const entry = gamesModel.lastRooms[gameType];
    if (!entry?.code) return "";
    const room = gamesModel.rooms[entry.code];
    return room && !room.deleted ? entry.code : "";
  }

  function clearReading() {
    readingModel = { ...createEmptyReadingSyncState(), clearedAt: Date.now() };
    lastLocalReading = extractLocalReadingSnapshot({});
    schedulePush("reading", FAST_PUSH_DELAY_MS);
  }

  function syncReadingFromLocal() {
    refreshLocalModelsFromStorage({ bumpMissingTimestamps: true });
    schedulePush("reading", FAST_PUSH_DELAY_MS);
  }

  function clearAnnouncements() {
    announcementsModel = { clearedAt: Date.now(), readRevisions: {} };
    lastLocalAnnouncements = {};
    schedulePush("announcements", FAST_PUSH_DELAY_MS);
  }

  function clearGames() {
    const now = Date.now();
    const rooms = Object.fromEntries(
      Object.keys(gamesModel.rooms).map((code) => [
        code,
        { code, deleted: true, updatedAt: now },
      ]),
    );
    const lastRooms = Object.fromEntries(
      Object.keys(gamesModel.lastRooms).map((gameType) => [
        gameType,
        { code: "", updatedAt: now },
      ]),
    );
    gamesModel = { rooms, lastRooms, avalonNotes: {} };
    schedulePush("games", FAST_PUSH_DELAY_MS);
  }

  function handleVisibilityChange() {
    if (document.visibilityState !== "visible") return;
    if (Date.now() - lastPullAt < VISIBILITY_PULL_COOLDOWN_MS) return;
    void pullAndMerge();
  }

  function handlePageHide() {
    if (!pushTimer || !pendingSections.size) return;
    window.clearTimeout(pushTimer);
    pushTimer = 0;
    const sections = new Set(pendingSections);
    pendingSections.clear();
    void pushSections(sections, { keepalive: true });
  }

  function start() {
    if (started.value || import.meta.env.SSR) return;
    started.value = true;
    lastLocalReading = extractLocalReadingSnapshot(READING_STATE.value);
    lastLocalAnnouncements = extractLocalAnnouncementRevisions(
      announcementState.value,
    );
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);
    if (canSync()) void pullAndMerge();
  }

  function stop() {
    if (!started.value) return;
    window.clearTimeout(pushTimer);
    pushTimer = 0;
    pendingSections.clear();
    if (!import.meta.env.SSR) {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
    }
    started.value = false;
  }

  watch(
    () => [
      started.value,
      syncPrefReady.value,
      readingReady.value,
      announcementReady.value,
      syncEnabled.value,
      auth.state.authenticated,
      auth.state.profile?.id || "",
      Boolean(auth.state.restriction),
    ],
    ([
      isStarted,
      isSyncReady,
      isReadingReady,
      isAnnouncementReady,
      isSyncEnabled,
      authenticated,
      userId,
      restricted,
    ]) => {
      if (!isStarted) return;
      if (!authenticated || !userId || restricted || !isSyncEnabled) {
        window.clearTimeout(pushTimer);
        pushTimer = 0;
        pendingSections.clear();
        hydratedUserId = "";
        if (!authenticated || !userId) {
          readingModel = createEmptyReadingSyncState();
          announcementsModel = createEmptyAnnouncementsSyncState();
          gamesModel = createEmptyGamesSyncState();
        }
        return;
      }
      if (!isSyncReady || !isReadingReady || !isAnnouncementReady) return;
      if (hydratedUserId !== userId) void pullAndMerge();
    },
  );

  watch(
    READING_STATE,
    () => {
      if (!started.value || applyingRemote) return;
      const before = JSON.stringify(readingModel);
      refreshLocalModelsFromStorage();
      if (JSON.stringify(readingModel) !== before) {
        schedulePush("reading", READING_PUSH_DELAY_MS);
      }
    },
    { deep: true },
  );

  watch(
    announcementState,
    () => {
      if (!started.value || applyingRemote) return;
      const before = JSON.stringify(announcementsModel);
      refreshLocalModelsFromStorage();
      if (JSON.stringify(announcementsModel) !== before) {
        schedulePush("announcements", FAST_PUSH_DELAY_MS);
      }
    },
    { deep: true },
  );

  return {
    gamesRevision,
    start,
    stop,
    recordGameRoom,
    forgetGameRoom,
    recordAvalonNotes,
    getSyncedLastRoomCode,
    clearReading,
    syncReadingFromLocal,
    clearAnnouncements,
    clearGames,
  };
});

export function useOptionalActivitySyncStore() {
  return getActivePinia() ? useActivitySyncStore() : null;
}
