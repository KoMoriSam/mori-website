import { computed, ref, shallowRef } from "vue";
import { defineStore } from "pinia";

import { moriSession } from "@/features/auth/composables/useMoriAuth";
import { fetchAnnouncements as requestAnnouncements } from "@/features/announcements/api";
import {
  announcementKey,
  getPrioritizedActiveAnnouncements,
  getUnreadAnnouncements,
  getUnpromptedAnnouncements,
  isAnnouncementRead,
  withAnnouncementRead,
} from "@/features/announcements/utils/state";
import { useHydratedStorage } from "@/core/composables/storage/useHydratedStorage";
import { normalizeAnnouncementsPayload } from "../../../shared/announcements.js";

const REFRESH_INTERVAL_MS = 5 * 60 * 1000;
const SESSION_PROMPTED_KEY = "ANNOUNCEMENT_PROMPTED_V1";
const PROMPT_VISIT_ID = Symbol.for("komori.announcementPromptVisitId");

const isPlainObject = (value) =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const getPromptVisitId = () => {
  if (typeof window === "undefined") return "";
  if (!window[PROMPT_VISIT_ID]) {
    window[PROMPT_VISIT_ID] =
      globalThis.crypto?.randomUUID?.() ||
      `${globalThis.performance?.timeOrigin || Date.now()}:${Math.random()}`;
  }
  return window[PROMPT_VISIT_ID];
};

const readSessionKeys = () => {
  if (typeof sessionStorage === "undefined") return new Set();

  try {
    const value = JSON.parse(
      sessionStorage.getItem(SESSION_PROMPTED_KEY) || "{}",
    );
    if (
      value?.visitId !== getPromptVisitId() ||
      !Array.isArray(value.promptedKeys)
    ) {
      return new Set();
    }
    return new Set(value.promptedKeys.map(String));
  } catch {
    return new Set();
  }
};

const writeSessionKeys = (keys) => {
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.setItem(
      SESSION_PROMPTED_KEY,
      JSON.stringify({
        visitId: getPromptVisitId(),
        promptedKeys: [...keys],
      }),
    );
  } catch {
    // 存储不可用时仅失去标签页级抑制，不影响公告阅读。
  }
};

export const useAnnouncementStore = defineStore("announcements", () => {
  const items = ref([]);
  const managed = shallowRef(null);
  const loading = ref(false);
  const error = ref(null);
  const loaded = ref(false);
  const updatedAt = ref("");
  const lastFetchedAt = ref(0);
  const devOverrideActive = ref(false);
  let devRealSnapshot = null;
  const overlayMode = ref("");
  const selectedAnnouncementId = ref("");
  const summaryAnnouncementKeys = ref([]);
  const { storage } = useHydratedStorage("ANNOUNCEMENT_STATE_V1", {
    readRevisions: {},
  });

  let requestPromise = null;

  const readRevisions = computed(() =>
    isPlainObject(storage.value?.readRevisions)
      ? storage.value.readRevisions
      : {},
  );

  const isRead = (announcement) =>
    isAnnouncementRead(readRevisions.value, announcement);

  const activeAnnouncements = computed(() =>
    getPrioritizedActiveAnnouncements(items.value, readRevisions.value),
  );
  const historyAnnouncements = computed(() =>
    items.value.filter((announcement) => !announcement.active),
  );
  const unreadAnnouncements = computed(() =>
    getUnreadAnnouncements(items.value, readRevisions.value),
  );
  const unreadImportantAnnouncements = computed(() =>
    activeAnnouncements.value.filter(
      (announcement) =>
        announcement.priority === "important" && !isRead(announcement),
    ),
  );
  const findAnnouncement = (id) =>
    items.value.find((announcement) => announcement.id === id);
  const findPageAnnouncement = (id) =>
    findAnnouncement(id) || managed.value?.items.find((item) => item.id === id);
  const selectedAnnouncement = computed(() =>
    findAnnouncement(selectedAnnouncementId.value),
  );
  const summaryAnnouncements = computed(() => {
    const announcementsByKey = new Map(
      items.value.map((announcement) => [announcementKey(announcement), announcement]),
    );
    return summaryAnnouncementKeys.value
      .map((key) => announcementsByKey.get(key))
      .filter(Boolean);
  });
  const canReturnToSummary = computed(
    () =>
      overlayMode.value === "detail" && summaryAnnouncements.value.length > 0,
  );

  const markRead = (announcement) => {
    if (!announcement) return;
    storage.value = {
      readRevisions: withAnnouncementRead(readRevisions.value, announcement),
    };
  };

  const markAllRead = (announcements = activeAnnouncements.value) => {
    let nextRevisions = readRevisions.value;
    for (const announcement of announcements) {
      if (announcement) {
        nextRevisions = withAnnouncementRead(nextRevisions, announcement);
      }
    }
    if (nextRevisions !== readRevisions.value) {
      storage.value = { readRevisions: nextRevisions };
    }
  };

  function applyPublicAnnouncements(payload) {
    if (loaded.value && Date.parse(payload.updatedAt) < Date.parse(updatedAt.value)) return;
    items.value = payload.items;
    updatedAt.value = payload.updatedAt;
    loaded.value = true;
    lastFetchedAt.value = Date.now();
    error.value = null;
  }

  function applyManagedAnnouncements(payload) {
    managed.value = payload;
    if (!payload?.updatedAt || devOverrideActive.value) return;
    // 管理接口返回完整记录，公开状态只接收已生效或已结束的公告。
    const published = payload.items
      .filter((item) => item.status !== "scheduled")
      .map((item) => ({ ...item, active: item.status === "active" }));
    const publicData = normalizeAnnouncementsPayload(
      { ...payload, items: published },
      { requireServerTime: false, sortByStartsAt: true },
    );
    applyPublicAnnouncements(publicData);
  }

  const fetchAnnouncements = async ({ force = false } = {}) => {
    if (typeof window === "undefined") return null;
    if (import.meta.env.DEV && devOverrideActive.value) return items.value;
    if (requestPromise) {
      if (!force) return requestPromise;
      await requestPromise;
      return fetchAnnouncements({ force });
    }
    if (
      !force &&
      loaded.value &&
      Date.now() - lastFetchedAt.value < REFRESH_INTERVAL_MS
    ) {
      return items.value;
    }

    loading.value = true;
    error.value = null;
    requestPromise = requestAnnouncements({ force, sameOrigin: force && moriSession.isAdmin })
      .then((payload) => {
        if (!payload) return null;
        applyPublicAnnouncements(payload);
        return items.value;
      })
      .catch((requestError) => {
        error.value =
          requestError?.name === "AbortError"
            ? "公告请求超时，请稍后重试。"
            : String(requestError?.message || "公告暂时无法加载。");
        return null;
      })
      .finally(() => {
        loading.value = false;
        requestPromise = null;
      });

    return requestPromise;
  };

  const refreshIfStale = () => fetchAnnouncements();

  const loadAnnouncement = async (id) => {
    // 新发布的公告可能尚未进入本地列表缓存。
    const force = loaded.value && !loading.value && !findAnnouncement(id);
    const announcements = await fetchAnnouncements({ force });
    return announcements ? findAnnouncement(id) : undefined;
  };

  const showImportantSummary = () => {
    if (overlayMode.value) return;
    const promptedKeys = readSessionKeys();
    const announcements = getUnpromptedAnnouncements(
      unreadImportantAnnouncements.value,
      promptedKeys,
    );
    if (!announcements.length) return;

    for (const announcement of announcements) {
      promptedKeys.add(announcementKey(announcement));
    }
    writeSessionKeys(promptedKeys);
    summaryAnnouncementKeys.value = announcements.map(announcementKey);
    selectedAnnouncementId.value = "";
    overlayMode.value = "summary";
  };

  const openAnnouncement = (announcement, { fromLink = false } = {}) => {
    if (!announcement) return;
    if (fromLink) summaryAnnouncementKeys.value = [];
    if (announcement.active) markRead(announcement);
    selectedAnnouncementId.value = announcement.id;
    overlayMode.value = "detail";
  };

  const acknowledgeAnnouncement = () => {
    if (selectedAnnouncement.value?.active) markRead(selectedAnnouncement.value);
    if (canReturnToSummary.value) {
      returnToSummary();
      return;
    }
    closeOverlay();
  };

  const acknowledgeSummary = () => {
    markAllRead(summaryAnnouncements.value);
    overlayMode.value = "";
    summaryAnnouncementKeys.value = [];
  };

  const returnToSummary = () => {
    if (!summaryAnnouncements.value.length) return;
    selectedAnnouncementId.value = "";
    overlayMode.value = "summary";
  };

  const closeOverlay = () => {
    overlayMode.value = "";
    selectedAnnouncementId.value = "";
    summaryAnnouncementKeys.value = [];
  };

  const setDevStateOverride = (patch = {}) => {
    if (!import.meta.env.DEV) return;
    if (!devOverrideActive.value) {
      devRealSnapshot = {
        items: items.value,
        loading: loading.value,
        loaded: loaded.value,
        error: error.value,
        updatedAt: updatedAt.value,
      };
      devOverrideActive.value = true;
    }
    items.value = Array.isArray(patch.items) ? patch.items : [];
    loading.value = Boolean(patch.loading);
    loaded.value = Boolean(patch.loaded);
    error.value = patch.error ?? null;
    updatedAt.value = patch.updatedAt ?? "";
  };

  const clearDevStateOverride = () => {
    if (!import.meta.env.DEV || !devOverrideActive.value) return;
    devOverrideActive.value = false;
    if (devRealSnapshot) {
      items.value = devRealSnapshot.items;
      loading.value = devRealSnapshot.loading;
      loaded.value = devRealSnapshot.loaded;
      error.value = devRealSnapshot.error;
      updatedAt.value = devRealSnapshot.updatedAt;
      devRealSnapshot = null;
    }
  };

  return {
    items,
    loading,
    error,
    loaded,
    updatedAt,
    managed,
    applyManagedAnnouncements,
    overlayMode,
    activeAnnouncements,
    historyAnnouncements,
    unreadAnnouncements,
    unreadImportantAnnouncements,
    findAnnouncement,
    findPageAnnouncement,
    selectedAnnouncement,
    summaryAnnouncements,
    canReturnToSummary,
    isRead,
    markRead,
    markAllRead,
    fetchAnnouncements,
    loadAnnouncement,
    refreshIfStale,
    showImportantSummary,
    openAnnouncement,
    acknowledgeAnnouncement,
    acknowledgeSummary,
    returnToSummary,
    closeOverlay,
    setDevStateOverride,
    clearDevStateOverride,
  };
});
