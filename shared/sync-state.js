export const SYNC_STATE_MAX_BYTES = 65_536;
export const GAME_ROOM_SYNC_TTL_MS = 24 * 60 * 60 * 1000;

const MAX_READ_CHAPTERS = 2000;
const MAX_BLOG_ENTRIES = 200;
const MAX_ANNOUNCEMENT_ENTRIES = 500;
const MAX_GAME_ROOMS = 10;
const MAX_AVALON_NOTES = 10;
const MAX_AVALON_MARKS_PER_ROOM = 16;

const ROOM_CODE_RE = /^[A-HJ-NP-Z2-9]{8}$/;
const ROOM_TOKEN_RE = /^[a-f0-9]{64}$/;
const SAFE_KEY_RE = /^[^\u0000-\u001f\u007f]{1,120}$/;
const SAFE_TEXT_RE = /^[^\u0000-\u001f\u007f]{0,200}$/;
const GAME_TYPE_RE = /^[a-z0-9-]{1,32}$/;
const AVALON_NOTE_KEY_RE = /^([A-HJ-NP-Z2-9]{8}):([a-zA-Z0-9_-]{1,64})$/;
const PLAYER_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const MARK_VALUE_RE = /^[a-z0-9_-]{1,32}$/;

const isPlainObject = (value) =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

function normalizeTimestamp(raw) {
  if (raw === undefined || raw === null) return { ok: true, value: 0 };
  if (typeof raw !== "number" || !Number.isSafeInteger(raw) || raw < 0) {
    return { ok: false };
  }
  return { ok: true, value: raw };
}

function normalizeStringField(raw, maxLen) {
  if (raw === undefined || raw === null) return { ok: true, value: "" };
  if (
    typeof raw !== "string" ||
    raw.length > maxLen ||
    !SAFE_TEXT_RE.test(raw)
  ) {
    return { ok: false };
  }
  return { ok: true, value: raw };
}

export function createEmptyReadingSyncState() {
  return {
    clearedAt: 0,
    novel: {
      chapterUuid: "",
      page: 1,
      pos: "",
      posUpdatedAt: 0,
      readChapters: [],
      chaptersUpdatedAt: 0,
    },
    blog: {},
  };
}

export function createEmptyAnnouncementsSyncState() {
  return {
    clearedAt: 0,
    readRevisions: {},
  };
}

export function createEmptyGamesSyncState() {
  return {
    rooms: {},
    lastRooms: {},
    avalonNotes: {},
  };
}

function normalizeReadingSyncState(raw) {
  if (raw === undefined || raw === null) {
    return { ok: true, value: createEmptyReadingSyncState() };
  }
  if (!isPlainObject(raw)) return { ok: false, error: "INVALID_SYNC_STATE" };

  const clearedAt = normalizeTimestamp(raw.clearedAt);
  if (!clearedAt.ok) return { ok: false, error: "INVALID_SYNC_STATE" };

  const novel = createEmptyReadingSyncState().novel;
  if (raw.novel !== undefined && raw.novel !== null) {
    if (!isPlainObject(raw.novel)) {
      return { ok: false, error: "INVALID_SYNC_STATE" };
    }
    const chapterUuid = normalizeStringField(raw.novel.chapterUuid, 80);
    const pos = normalizeStringField(raw.novel.pos, 160);
    const posUpdatedAt = normalizeTimestamp(raw.novel.posUpdatedAt);
    const chaptersUpdatedAt = normalizeTimestamp(raw.novel.chaptersUpdatedAt);
    if (
      !chapterUuid.ok ||
      !pos.ok ||
      !posUpdatedAt.ok ||
      !chaptersUpdatedAt.ok
    ) {
      return { ok: false, error: "INVALID_SYNC_STATE" };
    }
    let page = 1;
    if (raw.novel.page !== undefined && raw.novel.page !== null) {
      if (
        !Number.isSafeInteger(raw.novel.page) ||
        raw.novel.page < 1 ||
        raw.novel.page > 10_000
      ) {
        return { ok: false, error: "INVALID_SYNC_STATE" };
      }
      page = raw.novel.page;
    }
    const readChapters = [];
    if (raw.novel.readChapters !== undefined && raw.novel.readChapters !== null) {
      if (!Array.isArray(raw.novel.readChapters)) {
        return { ok: false, error: "INVALID_SYNC_STATE" };
      }
      const seen = new Set();
      for (const item of raw.novel.readChapters) {
        if (typeof item !== "string" || !item || item.length > 80 || !SAFE_KEY_RE.test(item)) {
          return { ok: false, error: "INVALID_SYNC_STATE" };
        }
        if (seen.has(item)) continue;
        seen.add(item);
        readChapters.push(item);
        if (readChapters.length >= MAX_READ_CHAPTERS) break;
      }
    }
    novel.chapterUuid = chapterUuid.value;
    novel.page = page;
    novel.pos = pos.value;
    novel.posUpdatedAt = posUpdatedAt.value;
    novel.readChapters = readChapters;
    novel.chaptersUpdatedAt = chaptersUpdatedAt.value;
  }

  const blogEntries = [];
  if (raw.blog !== undefined && raw.blog !== null) {
    if (!isPlainObject(raw.blog)) {
      return { ok: false, error: "INVALID_SYNC_STATE" };
    }
    for (const [articleId, entry] of Object.entries(raw.blog)) {
      if (!SAFE_KEY_RE.test(articleId) || !isPlainObject(entry)) {
        return { ok: false, error: "INVALID_SYNC_STATE" };
      }
      const pos = normalizeStringField(entry.pos, 160);
      const updatedAt = normalizeTimestamp(entry.updatedAt);
      if (!pos.ok || !updatedAt.ok) {
        return { ok: false, error: "INVALID_SYNC_STATE" };
      }
      blogEntries.push([articleId, { pos: pos.value, updatedAt: updatedAt.value }]);
    }
  }
  blogEntries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
  const blog = Object.fromEntries(blogEntries.slice(0, MAX_BLOG_ENTRIES));

  return {
    ok: true,
    value: {
      clearedAt: clearedAt.value,
      novel,
      blog,
    },
  };
}

function normalizeAnnouncementsSyncState(raw) {
  if (raw === undefined || raw === null) {
    return { ok: true, value: createEmptyAnnouncementsSyncState() };
  }
  if (!isPlainObject(raw)) return { ok: false, error: "INVALID_SYNC_STATE" };

  const clearedAt = normalizeTimestamp(raw.clearedAt);
  if (!clearedAt.ok) return { ok: false, error: "INVALID_SYNC_STATE" };

  const entries = [];
  if (raw.readRevisions !== undefined && raw.readRevisions !== null) {
    if (!isPlainObject(raw.readRevisions)) {
      return { ok: false, error: "INVALID_SYNC_STATE" };
    }
    for (const [id, item] of Object.entries(raw.readRevisions)) {
      if (!SAFE_KEY_RE.test(id)) {
        return { ok: false, error: "INVALID_SYNC_STATE" };
      }
      if (isPlainObject(item)) {
        const rev = item.rev;
        const at = normalizeTimestamp(item.at);
        if (
          !Number.isSafeInteger(rev) ||
          rev < 0 ||
          rev > 1_000_000 ||
          !at.ok
        ) {
          return { ok: false, error: "INVALID_SYNC_STATE" };
        }
        entries.push([id, { rev, at: at.value }]);
      } else if (Number.isSafeInteger(item) && item >= 0 && item <= 1_000_000) {
        entries.push([id, { rev: item, at: 0 }]);
      } else {
        return { ok: false, error: "INVALID_SYNC_STATE" };
      }
    }
  }
  entries.sort((a, b) => b[1].at - a[1].at);
  return {
    ok: true,
    value: {
      clearedAt: clearedAt.value,
      readRevisions: Object.fromEntries(entries.slice(0, MAX_ANNOUNCEMENT_ENTRIES)),
    },
  };
}

function normalizeGamesSyncState(raw, now = Date.now()) {
  if (raw === undefined || raw === null) {
    return { ok: true, value: createEmptyGamesSyncState() };
  }
  if (!isPlainObject(raw)) return { ok: false, error: "INVALID_SYNC_STATE" };

  const cutoff = Math.max(0, now - GAME_ROOM_SYNC_TTL_MS);

  const roomEntries = [];
  if (raw.rooms !== undefined && raw.rooms !== null) {
    if (!isPlainObject(raw.rooms)) {
      return { ok: false, error: "INVALID_SYNC_STATE" };
    }
    for (const [key, item] of Object.entries(raw.rooms)) {
      if (!ROOM_CODE_RE.test(key) || !isPlainObject(item)) {
        return { ok: false, error: "INVALID_SYNC_STATE" };
      }
      const updatedAt = normalizeTimestamp(item.updatedAt);
      if (!updatedAt.ok) return { ok: false, error: "INVALID_SYNC_STATE" };
      if (item.deleted === true) {
        if (updatedAt.value >= cutoff) {
          roomEntries.push([key, { code: key, deleted: true, updatedAt: updatedAt.value }]);
        }
        continue;
      }
      if (
        item.code !== key ||
        typeof item.gameType !== "string" ||
        !GAME_TYPE_RE.test(item.gameType) ||
        typeof item.token !== "string" ||
        !ROOM_TOKEN_RE.test(item.token) ||
        typeof item.playerId !== "string" ||
        !PLAYER_ID_RE.test(item.playerId)
      ) {
        return { ok: false, error: "INVALID_SYNC_STATE" };
      }
      if (updatedAt.value >= cutoff) {
        roomEntries.push([
          key,
          {
            code: key,
            gameType: item.gameType,
            token: item.token,
            playerId: item.playerId,
            updatedAt: updatedAt.value,
          },
        ]);
      }
    }
  }
  roomEntries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);

  const lastRooms = {};
  if (raw.lastRooms !== undefined && raw.lastRooms !== null) {
    if (!isPlainObject(raw.lastRooms)) {
      return { ok: false, error: "INVALID_SYNC_STATE" };
    }
    for (const [gameType, item] of Object.entries(raw.lastRooms)) {
      if (!GAME_TYPE_RE.test(gameType) || !isPlainObject(item)) {
        return { ok: false, error: "INVALID_SYNC_STATE" };
      }
      const updatedAt = normalizeTimestamp(item.updatedAt);
      if (!updatedAt.ok) return { ok: false, error: "INVALID_SYNC_STATE" };
      if (
        typeof item.code !== "string" ||
        (item.code !== "" && !ROOM_CODE_RE.test(item.code))
      ) {
        return { ok: false, error: "INVALID_SYNC_STATE" };
      }
      if (updatedAt.value >= cutoff) {
        lastRooms[gameType] = { code: item.code, updatedAt: updatedAt.value };
      }
    }
  }

  const noteEntries = [];
  if (raw.avalonNotes !== undefined && raw.avalonNotes !== null) {
    if (!isPlainObject(raw.avalonNotes)) {
      return { ok: false, error: "INVALID_SYNC_STATE" };
    }
    for (const [noteKey, item] of Object.entries(raw.avalonNotes)) {
      if (!AVALON_NOTE_KEY_RE.test(noteKey) || !isPlainObject(item)) {
        return { ok: false, error: "INVALID_SYNC_STATE" };
      }
      const updatedAt = normalizeTimestamp(item.updatedAt);
      if (
        !updatedAt.ok ||
        !Number.isSafeInteger(item.round) ||
        item.round < 0 ||
        item.round > 10_000 ||
        !isPlainObject(item.marks)
      ) {
        return { ok: false, error: "INVALID_SYNC_STATE" };
      }
      const marks = {};
      let count = 0;
      for (const [playerId, mark] of Object.entries(item.marks)) {
        if (!PLAYER_ID_RE.test(playerId) || typeof mark !== "string" || !MARK_VALUE_RE.test(mark)) {
          return { ok: false, error: "INVALID_SYNC_STATE" };
        }
        marks[playerId] = mark;
        count++;
        if (count > MAX_AVALON_MARKS_PER_ROOM) {
          return { ok: false, error: "INVALID_SYNC_STATE" };
        }
      }
      if (updatedAt.value >= cutoff) {
        noteEntries.push([
          noteKey,
          { round: item.round, marks, updatedAt: updatedAt.value },
        ]);
      }
    }
  }
  noteEntries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);

  return {
    ok: true,
    value: {
      rooms: Object.fromEntries(roomEntries.slice(0, MAX_GAME_ROOMS)),
      lastRooms,
      avalonNotes: Object.fromEntries(noteEntries.slice(0, MAX_AVALON_NOTES)),
    },
  };
}

export function validateSyncStatePatch(input, now = Date.now()) {
  if (!isPlainObject(input)) return { ok: false, error: "INVALID_SYNC_STATE" };
  const allowed = new Set(["reading", "announcements", "games"]);
  const fields = {};
  let count = 0;
  for (const [key, value] of Object.entries(input)) {
    if (!allowed.has(key)) return { ok: false, error: "INVALID_SYNC_STATE" };
    if (value === undefined) continue;
    const result =
      key === "reading"
        ? normalizeReadingSyncState(value)
        : key === "announcements"
          ? normalizeAnnouncementsSyncState(value)
          : normalizeGamesSyncState(value, now);
    if (!result.ok) return result;
    fields[key] = result.value;
    count++;
  }
  if (!count) return { ok: false, error: "INVALID_SYNC_STATE" };
  if (JSON.stringify(fields).length > SYNC_STATE_MAX_BYTES) {
    return { ok: false, error: "INVALID_SYNC_STATE" };
  }
  return { ok: true, fields };
}

export function parseStoredSyncSection(raw, kind, now = Date.now()) {
  const empty =
    kind === "reading"
      ? createEmptyReadingSyncState()
      : kind === "announcements"
        ? createEmptyAnnouncementsSyncState()
        : createEmptyGamesSyncState();
  if (!raw) return empty;
  let parsed = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return empty;
    }
  }
  const normalized =
    kind === "reading"
      ? normalizeReadingSyncState(parsed)
      : kind === "announcements"
        ? normalizeAnnouncementsSyncState(parsed)
        : normalizeGamesSyncState(parsed, now);
  return normalized.ok ? normalized.value : empty;
}

export function mergeReadingSyncState(currentRaw, incomingRaw) {
  const a = parseStoredSyncSection(currentRaw, "reading");
  const b = parseStoredSyncSection(incomingRaw, "reading");
  const clearedAt = Math.max(a.clearedAt, b.clearedAt);

  const aPosValid = a.novel.posUpdatedAt >= clearedAt && (a.novel.posUpdatedAt > 0 || a.novel.chapterUuid || a.novel.pos);
  const bPosValid = b.novel.posUpdatedAt >= clearedAt && (b.novel.posUpdatedAt > 0 || b.novel.chapterUuid || b.novel.pos);
  let chosenPos = { chapterUuid: "", page: 1, pos: "", posUpdatedAt: 0 };
  if (aPosValid && bPosValid) {
    chosenPos = b.novel.posUpdatedAt >= a.novel.posUpdatedAt ? b.novel : a.novel;
  } else if (bPosValid) {
    chosenPos = b.novel;
  } else if (aPosValid) {
    chosenPos = a.novel;
  }

  const chapterSet = new Set();
  if (a.novel.chaptersUpdatedAt >= clearedAt) {
    for (const id of a.novel.readChapters) chapterSet.add(id);
  }
  if (b.novel.chaptersUpdatedAt >= clearedAt) {
    for (const id of b.novel.readChapters) chapterSet.add(id);
  }
  const chaptersUpdatedAt = Math.max(
    a.novel.chaptersUpdatedAt >= clearedAt ? a.novel.chaptersUpdatedAt : 0,
    b.novel.chaptersUpdatedAt >= clearedAt ? b.novel.chaptersUpdatedAt : 0,
  );

  const blogMap = new Map();
  for (const source of [a.blog, b.blog]) {
    for (const [articleId, entry] of Object.entries(source)) {
      if (entry.updatedAt < clearedAt) continue;
      const prev = blogMap.get(articleId);
      if (!prev || entry.updatedAt >= prev.updatedAt) {
        blogMap.set(articleId, { pos: entry.pos, updatedAt: entry.updatedAt });
      }
    }
  }
  const blogEntries = [...blogMap.entries()]
    .filter(([, entry]) => entry.pos || entry.updatedAt >= clearedAt)
    .sort((x, y) => y[1].updatedAt - x[1].updatedAt)
    .slice(0, MAX_BLOG_ENTRIES);

  return {
    clearedAt,
    novel: {
      chapterUuid: chosenPos.chapterUuid,
      page: chosenPos.page,
      pos: chosenPos.pos,
      posUpdatedAt: chosenPos.posUpdatedAt,
      readChapters: [...chapterSet].slice(0, MAX_READ_CHAPTERS),
      chaptersUpdatedAt,
    },
    blog: Object.fromEntries(blogEntries),
  };
}

export function mergeAnnouncementsSyncState(currentRaw, incomingRaw) {
  const a = parseStoredSyncSection(currentRaw, "announcements");
  const b = parseStoredSyncSection(incomingRaw, "announcements");
  const clearedAt = Math.max(a.clearedAt, b.clearedAt);
  const merged = new Map();

  for (const source of [a.readRevisions, b.readRevisions]) {
    for (const [id, entry] of Object.entries(source)) {
      if (entry.at < clearedAt) continue;
      const prev = merged.get(id);
      if (!prev) {
        merged.set(id, { rev: entry.rev, at: entry.at });
      } else {
        merged.set(id, {
          rev: Math.max(prev.rev, entry.rev),
          at: Math.max(prev.at, entry.at),
        });
      }
    }
  }

  const entries = [...merged.entries()]
    .sort((x, y) => y[1].at - x[1].at)
    .slice(0, MAX_ANNOUNCEMENT_ENTRIES);

  return {
    clearedAt,
    readRevisions: Object.fromEntries(entries),
  };
}

export function mergeGamesSyncState(currentRaw, incomingRaw, now = Date.now()) {
  const a = parseStoredSyncSection(currentRaw, "games", now);
  const b = parseStoredSyncSection(incomingRaw, "games", now);
  const cutoff = Math.max(0, now - GAME_ROOM_SYNC_TTL_MS);

  const roomMap = new Map();
  for (const source of [a.rooms, b.rooms]) {
    for (const [code, entry] of Object.entries(source)) {
      if (entry.updatedAt < cutoff) continue;
      const prev = roomMap.get(code);
      if (!prev || entry.updatedAt >= prev.updatedAt) {
        roomMap.set(code, entry);
      }
    }
  }
  const rooms = Object.fromEntries(
    [...roomMap.entries()]
      .sort((x, y) => y[1].updatedAt - x[1].updatedAt)
      .slice(0, MAX_GAME_ROOMS),
  );

  const lastRooms = {};
  for (const source of [a.lastRooms, b.lastRooms]) {
    for (const [gameType, entry] of Object.entries(source)) {
      if (entry.updatedAt < cutoff) continue;
      const prev = lastRooms[gameType];
      if (!prev || entry.updatedAt >= prev.updatedAt) {
        lastRooms[gameType] = entry;
      }
    }
  }
  for (const [gameType, entry] of Object.entries(lastRooms)) {
    if (entry.code && rooms[entry.code]?.deleted) {
      lastRooms[gameType] = { code: "", updatedAt: Math.max(entry.updatedAt, rooms[entry.code].updatedAt) };
    }
  }

  const noteMap = new Map();
  for (const source of [a.avalonNotes, b.avalonNotes]) {
    for (const [noteKey, entry] of Object.entries(source)) {
      if (entry.updatedAt < cutoff) continue;
      const roomCode = noteKey.split(":")[0];
      if (rooms[roomCode]?.deleted && rooms[roomCode].updatedAt >= entry.updatedAt) {
        continue;
      }
      const prev = noteMap.get(noteKey);
      if (
        !prev ||
        entry.round > prev.round ||
        (entry.round === prev.round && entry.updatedAt >= prev.updatedAt)
      ) {
        noteMap.set(noteKey, entry);
      }
    }
  }
  const avalonNotes = Object.fromEntries(
    [...noteMap.entries()]
      .sort((x, y) => y[1].updatedAt - x[1].updatedAt)
      .slice(0, MAX_AVALON_NOTES),
  );

  return { rooms, lastRooms, avalonNotes };
}
