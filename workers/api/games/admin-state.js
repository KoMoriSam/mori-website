import { normalizeGameProfileSource } from "../../../shared/games/identity.js";
import { getGame } from "./registry.js";
import { ensure, ROOM_TTL, syncLobbyStart } from "./state.js";

export function roomSummary(room) {
  const host = room.players.find((p) => p.id === room.hostId) ?? room.players[0];
  return {
    code: room.code,
    gameType: room.gameType,
    status: room.status,
    round: room.round,
    hostName: host?.nickname ?? "",
    playerCount: room.players.length,
    onlineCount: room.players.filter((p) => p.online).length,
    createdAt: room.createdAt ?? room.lastActivityAt,
    lastActivityAt: room.lastActivityAt,
  };
}

export function adminRoomView(room, now = Date.now(), resolveGame = getGame) {
  const definition = resolveGame(room.gameType);
  const host = room.players.find((p) => p.id === room.hostId) ?? room.players[0];
  return {
    code: room.code,
    gameType: room.gameType,
    status: room.status,
    round: room.round,
    hostId: room.hostId,
    hostName: host?.nickname ?? "",
    createdAt: room.createdAt ?? room.lastActivityAt,
    lastActivityAt: room.lastActivityAt,
    expiresAt: room.lastActivityAt + ROOM_TTL,
    serverNow: now,
    phase: room.gameState?.phase ?? null,
    limits: {
      minPlayers: definition.minPlayers,
      maxPlayers: definition.maxPlayers,
    },
    gameConfig: room.gameConfig ?? definition.normalizeConfig?.() ?? null,
    players: room.players.map(
      (
        {
          id,
          nickname,
          avatarUrl,
          avatarPreset,
          profileSource,
          account,
          ready,
          online,
          departed,
          disconnectedAt,
          seat,
        },
        index,
      ) => ({
        id,
        nickname,
        avatarUrl: avatarUrl ?? null,
        avatarPreset: avatarPreset ?? null,
        profileSource: normalizeGameProfileSource(profileSource),
        account: account
          ? {
              uid: account.uid ?? null,
              username: account.username ?? null,
              nickname: account.nickname ?? "",
            }
          : null,
        ready: Boolean(ready),
        online: Boolean(online),
        departed: Boolean(departed),
        disconnectedAt: disconnectedAt ?? null,
        seat: seat ?? index,
        isHost: id === room.hostId,
      }),
    ),
  };
}

export function applyAdminEndRound(source, now = Date.now(), resolveGame = getGame) {
  ensure(source.status === "playing", "PHASE");
  const room = structuredClone(source);
  room.gameState = resolveGame(room.gameType).abort(room.gameState);
  room.status = "finished";
  room.stage++;
  room.revision++;
  room.lastActivityAt = now;
  return room;
}

export function applyAdminResetLobby(source, now = Date.now()) {
  ensure(source.status === "finished", "PHASE");
  const room = structuredClone(source);
  room.status = "lobby";
  room.lobbyStartsAt = null;
  room.gameState = null;
  room.messages = [];
  room.players.forEach((player) => {
    player.ready = false;
    player.departed = false;
  });
  room.stage++;
  room.revision++;
  room.lastActivityAt = now;
  return room;
}

export function applyAdminKick(source, playerId, now = Date.now(), resolveGame = getGame) {
  ensure(source.status !== "playing", "PHASE");
  const target = source.players.find((player) => player.id === playerId);
  ensure(target, "KICK_TARGET");
  const room = structuredClone(source);
  room.players = room.players.filter((player) => player.id !== playerId);
  if (!room.players.length) {
    return { room: null, kickedNickname: target.nickname };
  }
  if (room.hostId === playerId) {
    room.hostId = (room.players.find((p) => p.online) ?? room.players[0]).id;
  }
  room.lobbyStartsAt = null;
  room.stage++;
  room.revision++;
  room.lastActivityAt = now;
  syncLobbyStart(room, now, resolveGame);
  return { room, kickedNickname: target.nickname };
}

export function applyAdminTransferHost(source, playerId, now = Date.now()) {
  const target = source.players.find((player) => player.id === playerId);
  ensure(target && source.hostId !== playerId, "HOST_TARGET");
  const room = structuredClone(source);
  room.hostId = playerId;
  room.revision++;
  room.lastActivityAt = now;
  return { room, hostNickname: target.nickname };
}
