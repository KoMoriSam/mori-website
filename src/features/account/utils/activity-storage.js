import {
  GAME_ROOM_SYNC_TTL_MS,
  createEmptyGamesSyncState,
} from "../../../../shared/sync-state.js";

export const ANNOUNCEMENT_STORAGE_KEY = "ANNOUNCEMENT_STATE_V1";
const GAME_ROOM_PREFIX = "mori:games:room:";
const GAME_LAST_PREFIX = "mori:games:last:";
const AVALON_NOTES_PREFIX = "mori:avalon:notes:";
export const ROOM_CODE_RE = /^[A-HJ-NP-Z2-9]{8}$/;
export const ROOM_TOKEN_RE = /^[a-f0-9]{64}$/;

export const isPlainObject = (value) =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

function sameStringArray(a, b) {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

export function diffReadingModel(
  prevModel,
  prevSnapshot,
  rawState,
  { now = Date.now(), bumpMissingTimestamps = false } = {},
) {
  const local = extractLocalReadingSnapshot(rawState);
  const nextBlog = { ...prevModel.blog };
  const seenArticles = new Set(Object.keys(local.blog));

  for (const [articleId, pos] of Object.entries(local.blog)) {
    if (prevSnapshot.blog[articleId] !== pos) {
      nextBlog[articleId] = { pos, updatedAt: now };
    } else if (!nextBlog[articleId]) {
      nextBlog[articleId] = { pos, updatedAt: bumpMissingTimestamps ? now : 0 };
    }
  }
  for (const articleId of Object.keys(prevSnapshot.blog)) {
    if (!seenArticles.has(articleId)) {
      nextBlog[articleId] = { pos: "", updatedAt: now };
    }
  }

  const posChanged =
    local.chapterUuid !== prevSnapshot.chapterUuid ||
    local.page !== prevSnapshot.page ||
    local.pos !== prevSnapshot.pos;
  const chaptersChanged = !sameStringArray(
    local.readChapters,
    prevSnapshot.readChapters,
  );
  const hasNovelPos = Boolean(local.chapterUuid || local.pos || local.page > 1);

  return {
    snapshot: local,
    model: {
      clearedAt: prevModel.clearedAt,
      novel: {
        chapterUuid: local.chapterUuid,
        page: local.page,
        pos: local.pos,
        posUpdatedAt: posChanged
          ? now
          : prevModel.novel.posUpdatedAt ||
            (bumpMissingTimestamps && hasNovelPos ? now : 0),
        readChapters: local.readChapters,
        chaptersUpdatedAt: chaptersChanged
          ? now
          : prevModel.novel.chaptersUpdatedAt ||
            (bumpMissingTimestamps && local.readChapters.length ? now : 0),
      },
      blog: nextBlog,
    },
  };
}

export function diffAnnouncementsModel(
  prevModel,
  prevRevisions,
  rawState,
  { now = Date.now(), bumpMissingTimestamps = false } = {},
) {
  const local = extractLocalAnnouncementRevisions(rawState);
  const nextRevisions = { ...prevModel.readRevisions };
  for (const [id, rev] of Object.entries(local)) {
    if (prevRevisions[id] !== rev) {
      nextRevisions[id] = { rev, at: now };
    } else if (!nextRevisions[id]) {
      nextRevisions[id] = { rev, at: bumpMissingTimestamps ? now : 0 };
    }
  }
  return {
    revisions: local,
    model: {
      clearedAt: prevModel.clearedAt,
      readRevisions: nextRevisions,
    },
  };
}

export function extractLocalReadingSnapshot(rawState) {
  const state = isPlainObject(rawState) ? rawState : {};
  const readChapters = Array.isArray(state.READ_CHS)
    ? [...new Set(state.READ_CHS.filter((id) => typeof id === "string" && id))]
    : [];
  const rawPage = Number(state.READ_PAGE);
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const blog = {};
  for (const [key, value] of Object.entries(state)) {
    if (!key.startsWith("BLOG_READ_POS:") || key.endsWith("_VIEWPORT")) continue;
    const articleId = key.slice("BLOG_READ_POS:".length);
    if (!articleId || typeof value !== "string" || !value) continue;
    blog[articleId] = value;
  }
  return {
    chapterUuid: typeof state.READ_CH_ID === "string" ? state.READ_CH_ID : "",
    page,
    pos: typeof state.READ_POS === "string" ? state.READ_POS : "",
    readChapters,
    blog,
  };
}

export function extractLocalAnnouncementRevisions(rawState) {
  const source = isPlainObject(rawState?.readRevisions)
    ? rawState.readRevisions
    : {};
  const revisions = {};
  for (const [id, rev] of Object.entries(source)) {
    if (Number.isSafeInteger(rev) && rev >= 0) revisions[id] = rev;
  }
  return revisions;
}

export function readLocalGamesFromBrowser(now = Date.now()) {
  const games = createEmptyGamesSyncState();
  if (import.meta.env.SSR) return games;
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      if (key.startsWith(GAME_ROOM_PREFIX)) {
        const code = key.slice(GAME_ROOM_PREFIX.length);
        if (!ROOM_CODE_RE.test(code)) continue;
        const saved = JSON.parse(window.localStorage.getItem(key) || "null");
        if (
          saved?.code === code &&
          typeof saved.gameType === "string" &&
          ROOM_TOKEN_RE.test(saved.token) &&
          typeof saved.playerId === "string"
        ) {
          const updatedAt =
            Number.isSafeInteger(saved.savedAt) && saved.savedAt > 0
              ? saved.savedAt
              : now;
          if (now - updatedAt < GAME_ROOM_SYNC_TTL_MS) {
            games.rooms[code] = {
              code,
              gameType: saved.gameType,
              token: saved.token,
              playerId: saved.playerId,
              updatedAt,
            };
          }
        }
      } else if (key.startsWith(AVALON_NOTES_PREFIX)) {
        const noteKey = key.slice(AVALON_NOTES_PREFIX.length);
        const saved = JSON.parse(window.localStorage.getItem(key) || "null");
        if (
          saved &&
          Number.isSafeInteger(saved.round) &&
          isPlainObject(saved.marks)
        ) {
          const updatedAt =
            Number.isSafeInteger(saved.updatedAt) && saved.updatedAt > 0
              ? saved.updatedAt
              : now;
          if (now - updatedAt < GAME_ROOM_SYNC_TTL_MS) {
            games.avalonNotes[noteKey] = {
              round: saved.round,
              marks: { ...saved.marks },
              updatedAt,
            };
          }
        }
      }
    }
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const key = window.sessionStorage.key(i);
      if (!key?.startsWith(GAME_LAST_PREFIX)) continue;
      const gameType = key.slice(GAME_LAST_PREFIX.length);
      const code = window.sessionStorage.getItem(key) || "";
      if (gameType && ROOM_CODE_RE.test(code)) {
        games.lastRooms[gameType] = { code, updatedAt: now };
      }
    }
  } catch {
    /* Storage unavailable. */
  }
  return games;
}

export function buildNextReadingStorage(rawCurrent, merged) {
  const current = isPlainObject(rawCurrent) ? { ...rawCurrent } : {};
  let mutated = false;

  if (merged.novel.chapterUuid) {
    if (current.READ_CH_ID !== merged.novel.chapterUuid) {
      current.READ_CH_ID = merged.novel.chapterUuid;
      delete current.READ_POS_VIEWPORT;
      mutated = true;
    }
  } else if ("READ_CH_ID" in current) {
    delete current.READ_CH_ID;
    delete current.READ_POS_VIEWPORT;
    mutated = true;
  }

  if (merged.novel.page > 1 || "READ_PAGE" in current) {
    if (current.READ_PAGE !== merged.novel.page) {
      current.READ_PAGE = merged.novel.page;
      mutated = true;
    }
  }

  if (merged.novel.pos) {
    if (current.READ_POS !== merged.novel.pos) {
      current.READ_POS = merged.novel.pos;
      delete current.READ_POS_VIEWPORT;
      mutated = true;
    }
  } else if (current.READ_POS) {
    current.READ_POS = "";
    delete current.READ_POS_VIEWPORT;
    mutated = true;
  }

  const currentChapters = Array.isArray(current.READ_CHS)
    ? current.READ_CHS
    : [];
  if (!sameStringArray(currentChapters, merged.novel.readChapters)) {
    if (merged.novel.readChapters.length) {
      current.READ_CHS = [...merged.novel.readChapters];
    } else {
      delete current.READ_CHS;
    }
    mutated = true;
  }

  for (const key of Object.keys(current)) {
    if (!key.startsWith("BLOG_READ_POS:") || key.endsWith("_VIEWPORT")) {
      continue;
    }
    const articleId = key.slice("BLOG_READ_POS:".length);
    const target = merged.blog[articleId];
    if (!target || !target.pos) {
      delete current[key];
      delete current[`BLOG_READ_ARTICLE_ID:${articleId}`];
      delete current[`${key}_VIEWPORT`];
      mutated = true;
    }
  }
  for (const [articleId, entry] of Object.entries(merged.blog)) {
    if (!entry.pos) continue;
    const posKey = `BLOG_READ_POS:${articleId}`;
    if (current[posKey] !== entry.pos) {
      current[posKey] = entry.pos;
      current[`BLOG_READ_ARTICLE_ID:${articleId}`] = articleId;
      delete current[`${posKey}_VIEWPORT`];
      mutated = true;
    }
  }

  return { current, mutated };
}

export function writeMergedGamesToBrowser(merged) {
  if (import.meta.env.SSR) return false;
  let changed = false;
  try {
    for (const [code, entry] of Object.entries(merged.rooms)) {
      const storageKey = `${GAME_ROOM_PREFIX}${code}`;
      if (entry.deleted) {
        if (window.localStorage.getItem(storageKey) !== null) {
          window.localStorage.removeItem(storageKey);
          changed = true;
        }
        continue;
      }
      const nextJson = JSON.stringify({
        code: entry.code,
        gameType: entry.gameType,
        token: entry.token,
        playerId: entry.playerId,
        savedAt: entry.updatedAt,
      });
      if (window.localStorage.getItem(storageKey) !== nextJson) {
        window.localStorage.setItem(storageKey, nextJson);
        changed = true;
      }
    }
    for (const [gameType, entry] of Object.entries(merged.lastRooms)) {
      const key = `${GAME_LAST_PREFIX}${gameType}`;
      const prev = window.sessionStorage.getItem(key) || "";
      if (entry.code) {
        if (prev !== entry.code) {
          window.sessionStorage.setItem(key, entry.code);
          changed = true;
        }
      } else if (prev) {
        window.sessionStorage.removeItem(key);
        changed = true;
      }
    }
    for (const [noteKey, entry] of Object.entries(merged.avalonNotes)) {
      const storageKey = `${AVALON_NOTES_PREFIX}${noteKey}`;
      if (!Object.keys(entry.marks).length) {
        if (window.localStorage.getItem(storageKey) !== null) {
          window.localStorage.removeItem(storageKey);
          changed = true;
        }
        continue;
      }
      const nextJson = JSON.stringify({
        round: entry.round,
        marks: entry.marks,
        updatedAt: entry.updatedAt,
      });
      if (window.localStorage.getItem(storageKey) !== nextJson) {
        window.localStorage.setItem(storageKey, nextJson);
        changed = true;
      }
    }
  } catch {
    /* Storage unavailable. */
  }
  return changed;
}
