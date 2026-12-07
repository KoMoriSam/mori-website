import { adminGameBatchActions, adminGameRoomActions, adminGameStatuses } from "../../../shared/admin.js";
import { json } from "../../lib/auth-http.js";
import { REGISTRY_NAME } from "./room.js";
import { getModuleConfig } from "../site/site-config.js";

const ROOM_CODE_RE = /^[A-HJ-NP-Z2-9]{8}$/;
const GAME_IDS = ["avalon", "fogport"];
const GAME_ERROR_MAP = {
  NOT_FOUND: { code: "ROOM_NOT_FOUND", status: 404 },
  EXPIRED: { code: "ROOM_NOT_FOUND", status: 410 },
  PHASE: { code: "ROOM_PHASE_CONFLICT", status: 409 },
  KICK_TARGET: { code: "KICK_TARGET", status: 404 },
  HOST_TARGET: { code: "HOST_TARGET", status: 400 },
  INVALID: { code: "INVALID", status: 400 },
};

function parseRoomCode(raw) {
  const code = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  return ROOM_CODE_RE.test(code) ? code : null;
}

function gameErrorResponse(error) {
  const code = error?.code || error?.message;
  if (Object.hasOwn(GAME_ERROR_MAP, code)) {
    const mapped = GAME_ERROR_MAP[code];
    return json({ error: mapped.code }, mapped.status);
  }
  throw error;
}

async function dissolveCodes(env, codes) {
  const registry = env.GAME_ROOMS.getByName(REGISTRY_NAME);
  const results = await Promise.all(
    codes.map(async (code) => {
      const outcome = await env.GAME_ROOMS.getByName(`room:${code}`).adminDissolve();
      if (!outcome?.dissolved) await registry.unregisterRoom(code);
      return { code, dissolved: Boolean(outcome?.dissolved) };
    }),
  );
  const dissolved = results.filter((item) => item.dissolved).map((item) => item.code);
  return { dissolvedCount: dissolved.length, codes: dissolved };
}

export async function handleAdminGames(env, method, rest, url, input) {
  if (!env.GAME_ROOMS) return json({ error: "UNAVAILABLE" }, 503);
  const registry = env.GAME_ROOMS.getByName(REGISTRY_NAME);

  if (method === "GET" && !rest.length) {
    const status = url.searchParams.get("status") || "all";
    const game = url.searchParams.get("game") || "all";
    const query = (url.searchParams.get("q") || "").trim();
    if (!adminGameStatuses.includes(status)) return json({ error: "INVALID_STATUS" }, 400);
    if (game !== "all" && !GAME_IDS.includes(game)) return json({ error: "INVALID_GAME" }, 400);

    let allRooms = await registry.listRooms();
    const exactCode = parseRoomCode(query);
    if (exactCode && !allRooms.some((room) => room.code === exactCode)) {
      const inspected = await env.GAME_ROOMS.getByName(`room:${exactCode}`).adminInspect();
      if (inspected) {
        allRooms = await registry.listRooms();
      }
    }

    const byGame = Object.fromEntries(GAME_IDS.map((id) => [id, 0]));
    let playingRooms = 0;
    let totalPlayers = 0;
    let onlinePlayers = 0;
    let idleRooms = 0;
    for (const room of allRooms) {
      if (Object.hasOwn(byGame, room.gameType)) byGame[room.gameType]++;
      if (room.status === "playing") playingRooms++;
      totalPlayers += room.playerCount;
      onlinePlayers += room.onlineCount;
      if (room.onlineCount === 0) idleRooms++;
    }

    const gameScoped = game === "all" ? allRooms : allRooms.filter((room) => room.gameType === game);
    const counts = {
      all: gameScoped.length,
      lobby: gameScoped.filter((room) => room.status === "lobby").length,
      playing: gameScoped.filter((room) => room.status === "playing").length,
      finished: gameScoped.filter((room) => room.status === "finished").length,
    };
    const needle = query.toLocaleLowerCase();
    const rooms = gameScoped.filter((room) => {
      if (status !== "all" && room.status !== status) return false;
      if (!needle) return true;
      return room.code.toLocaleLowerCase().includes(needle) ||
        room.hostName.toLocaleLowerCase().includes(needle);
    });

    const [avalon, fogport] = await Promise.all(GAME_IDS.map((id) => getModuleConfig(env, id)));
    return json({
      rooms,
      counts,
      stats: {
        activeRooms: allRooms.length,
        playingRooms,
        totalPlayers,
        onlinePlayers,
        idleRooms,
      },
      byGame,
      modules: { avalon, fogport },
      serverNow: Date.now(),
    });
  }

  if (rest.length === 1 && rest[0] === "batch" && method === "POST") {
    const action = input?.action;
    if (!adminGameBatchActions.includes(action)) return json({ error: "INVALID_ACTION" }, 400);
    if (action === "cleanup-idle") {
      const idleCodes = (await registry.listRooms())
        .filter((room) => room.onlineCount === 0)
        .map((room) => room.code);
      const outcome = idleCodes.length ? await dissolveCodes(env, idleCodes) : { dissolvedCount: 0, codes: [] };
      return json({ ok: true, action, ...outcome });
    }
    if (!Array.isArray(input?.codes) || !input.codes.length || input.codes.length > 100) {
      return json({ error: "INVALID_CODES" }, 400);
    }
    const codes = [...new Set(input.codes.map(parseRoomCode))];
    if (codes.some((code) => !code)) return json({ error: "INVALID_CODES" }, 400);
    const outcome = await dissolveCodes(env, codes);
    return json({ ok: true, action, ...outcome });
  }

  if (rest[0] === "rooms" && rest.length >= 2) {
    const code = parseRoomCode(rest[1]);
    if (!code) return json({ error: "INVALID_CODE" }, 400);
    const room = env.GAME_ROOMS.getByName(`room:${code}`);

    if (rest.length === 2 && method === "GET") {
      const inspected = await room.adminInspect();
      if (!inspected) {
        await registry.unregisterRoom(code);
        return json({ error: "ROOM_NOT_FOUND" }, 404);
      }
      return json({ room: inspected });
    }

    if (rest.length === 2 && method === "DELETE") {
      const outcome = await room.adminDissolve();
      if (!outcome?.dissolved) {
        await registry.unregisterRoom(code);
        return json({ error: "ROOM_NOT_FOUND" }, 404);
      }
      return json({ ok: true, ...outcome });
    }

    if (rest.length === 3 && rest[2] === "actions" && method === "POST") {
      const action = input?.action;
      if (!adminGameRoomActions.includes(action)) return json({ error: "INVALID_ACTION" }, 400);
      try {
        if (action === "end") {
          return json({ ok: true, action, room: await room.adminEndRound() });
        }
        if (action === "reset") {
          return json({ ok: true, action, room: await room.adminResetLobby() });
        }
        const playerId = typeof input?.playerId === "string" ? input.playerId.trim() : "";
        if (!playerId || playerId.length > 64) return json({ error: "INVALID_PLAYER" }, 400);
        if (action === "kick") {
          return json({ ok: true, action, ...(await room.adminKick(playerId)) });
        }
        return json({ ok: true, action, ...(await room.adminTransferHost(playerId)) });
      } catch (error) {
        return gameErrorResponse(error);
      }
    }
  }

  return json({ error: "NOT_FOUND" }, 404);
}
