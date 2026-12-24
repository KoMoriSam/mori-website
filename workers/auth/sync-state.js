import {
  SYNC_STATE_MAX_BYTES,
  createEmptyAnnouncementsSyncState,
  createEmptyGamesSyncState,
  createEmptyReadingSyncState,
  mergeAnnouncementsSyncState,
  mergeGamesSyncState,
  mergeReadingSyncState,
  parseStoredSyncSection,
  validateSyncStatePatch,
} from "../../shared/sync-state.js";
import { json } from "../lib/auth-http.js";
import { decrypt, encrypt } from "./crypto.js";

const ENCRYPTED_PREFIX = "enc:";
const GAMES_ENCRYPTION_SCOPE = "sync-games";

async function decodeGamesJson(env, userId, raw, now) {
  if (!raw) return createEmptyGamesSyncState();
  if (typeof raw === "string" && raw.startsWith(ENCRYPTED_PREFIX)) {
    if (!env.TOKEN_ENCRYPTION_KEY) return createEmptyGamesSyncState();
    try {
      const decrypted = await decrypt(
        env.TOKEN_ENCRYPTION_KEY,
        userId,
        raw.slice(ENCRYPTED_PREFIX.length),
        GAMES_ENCRYPTION_SCOPE,
      );
      return parseStoredSyncSection(decrypted, "games", now);
    } catch {
      return createEmptyGamesSyncState();
    }
  }
  return parseStoredSyncSection(raw, "games", now);
}

async function encodeGamesJson(env, userId, games) {
  const plain = JSON.stringify(games);
  const hasContent =
    Object.keys(games.rooms).length > 0 ||
    Object.keys(games.lastRooms).length > 0 ||
    Object.keys(games.avalonNotes).length > 0;
  if (!hasContent || !env.TOKEN_ENCRYPTION_KEY) return plain;
  return `${ENCRYPTED_PREFIX}${await encrypt(
    env.TOKEN_ENCRYPTION_KEY,
    userId,
    games,
    GAMES_ENCRYPTION_SCOPE,
  )}`;
}

async function loadUserSyncState(env, userId, now = Date.now()) {
  const row = await env.AUTH_DB.prepare(
    `SELECT reading_json AS readingJson,
            announcements_json AS announcementsJson,
            games_json AS gamesJson,
            updated_at AS updatedAt
     FROM user_sync_state
     WHERE user_id = ?`,
  )
    .bind(userId)
    .first();

  if (!row) {
    return {
      reading: createEmptyReadingSyncState(),
      announcements: createEmptyAnnouncementsSyncState(),
      games: createEmptyGamesSyncState(),
      updatedAt: 0,
    };
  }

  return {
    reading: parseStoredSyncSection(row.readingJson, "reading", now),
    announcements: parseStoredSyncSection(
      row.announcementsJson,
      "announcements",
      now,
    ),
    games: await decodeGamesJson(env, userId, row.gamesJson, now),
    updatedAt: row.updatedAt ?? 0,
  };
}

export async function loadUserSyncStateExport(env, userId, now = Date.now()) {
  const state = await loadUserSyncState(env, userId, now);
  return {
    reading: state.reading,
    announcements: state.announcements,
    updatedAt: state.updatedAt,
  };
}

export async function handleAccountSync(env, request, session, input, now) {
  if (request.method === "GET") {
    const state = await loadUserSyncState(env, session.id, now);
    return json(state);
  }
  if (request.method !== "PATCH") {
    return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  }

  const validated = validateSyncStatePatch(input, now);
  if (!validated.ok) return json({ error: validated.error }, 400);

  const current = await loadUserSyncState(env, session.id, now);
  const nextReading = Object.hasOwn(validated.fields, "reading")
    ? mergeReadingSyncState(current.reading, validated.fields.reading)
    : current.reading;
  const nextAnnouncements = Object.hasOwn(validated.fields, "announcements")
    ? mergeAnnouncementsSyncState(
        current.announcements,
        validated.fields.announcements,
      )
    : current.announcements;
  const nextGames = Object.hasOwn(validated.fields, "games")
    ? mergeGamesSyncState(current.games, validated.fields.games, now)
    : current.games;

  const readingJson = JSON.stringify(nextReading);
  const announcementsJson = JSON.stringify(nextAnnouncements);
  const plainGamesJson = JSON.stringify(nextGames);
  if (
    readingJson.length + announcementsJson.length + plainGamesJson.length >
    SYNC_STATE_MAX_BYTES
  ) {
    return json({ error: "INVALID_SYNC_STATE" }, 400);
  }

  const gamesJson = await encodeGamesJson(env, session.id, nextGames);
  await env.AUTH_DB.prepare(
    `INSERT INTO user_sync_state (user_id, reading_json, announcements_json, games_json, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET
       reading_json = excluded.reading_json,
       announcements_json = excluded.announcements_json,
       games_json = excluded.games_json,
       updated_at = excluded.updated_at`,
  )
    .bind(session.id, readingJson, announcementsJson, gamesJson, now)
    .run();

  return json({
    ok: true,
    reading: nextReading,
    announcements: nextAnnouncements,
    games: nextGames,
    updatedAt: now,
  });
}
