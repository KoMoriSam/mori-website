import {
  disambiguateAccountNickname,
  findAnonymousPersona,
  normalizeAccountAvatarUrl,
  normalizeAnonymousLocale,
  normalizeGameProfileSource,
  pickAnonymousPersona,
} from "../../shared/games/identity.js";
import { getGame } from "./registry.js";
import { ensure, randomInt } from "./utils.js";
import {
  MESSAGE_LIMIT,
  MESSAGE_COOLDOWN,
} from "../../shared/games/messages.js";
export { GameError, ensure, randomInt } from "./utils.js";

export const ROOM_TTL = 24 * 60 * 60 * 1000;
export const HOST_GRACE = 60_000;
export const LOBBY_START_DELAY = 5_000;
const participants = (room) =>
  room.players.map(({ id, nickname }) => ({ id, nickname }));
export function assignSeats(room) {
  room.players.forEach((player, index) => {
    if (!Number.isInteger(player.seat)) player.seat = index;
  });
  room.players.sort((a, b) => a.seat - b.seat);
}
function compactSeats(room) {
  assignSeats(room);
  room.players.forEach((player, index) => {
    player.seat = index;
  });
}
function startGameRound(
  room,
  definition,
  rng = randomInt,
  { resetReady = false } = {},
) {
  compactSeats(room);
  room.gameState = definition.create(
    participants(room),
    rng,
    room.gameConfig ?? undefined,
  );
  if (resetReady) {
    room.players.forEach((p) => {
      p.ready = false;
    });
  }
  room.messages = [];
  room.status = "playing";
  room.lobbyStartsAt = null;
  room.round++;
  room.stage++;
}
const readyToStart = (room, definition) =>
  room.players.length >= definition.minPlayers &&
  room.players.length <= definition.maxPlayers &&
  room.players.every((player) => player.ready && player.online);
export function syncLobbyStart(room, now = Date.now(), resolveGame = getGame) {
  room.lobbyStartsAt =
    room.status === "lobby" && readyToStart(room, resolveGame(room.gameType))
      ? (room.lobbyStartsAt ?? now + LOBBY_START_DELAY)
      : null;
}
export function createRoom(
  code,
  gameType,
  player,
  now = Date.now(),
  resolveGame = getGame,
) {
  const definition = resolveGame(gameType);
  return {
    code,
    gameType,
    hostId: player.id,
    players: [{ ...player, seat: 0 }],
    status: "lobby",
    lobbyStartsAt: null,
    stage: 1,
    revision: 1,
    round: 0,
    createdAt: now,
    lastActivityAt: now,
    gameState: null,
    gameConfig: definition.normalizeConfig?.() ?? null,
    messages: [],
  };
}
function normalizeVerifiedAccount(account) {
  if (!account || typeof account !== "object" || Array.isArray(account)) {
    return null;
  }
  const userId =
    typeof account.userId === "string" ? account.userId.trim() : "";
  if (!userId) return null;
  const username =
    typeof account.username === "string" && account.username.trim()
      ? account.username.trim()
      : null;
  const nickname =
    typeof account.nickname === "string" && account.nickname.trim()
      ? account.nickname.trim()
      : typeof account.name === "string" && account.name.trim()
        ? account.name.trim()
        : username || "";
  return {
    userId,
    uid: Number.isSafeInteger(account.uid) ? account.uid : null,
    username,
    nickname,
    avatarUrl: account.avatarUrl ?? null,
  };
}

export function resolvePlayerIdentity(
  profileInput,
  { verifiedAccount = null, existingPlayers = [], selfId = null, rng = randomInt } = {},
) {
  ensure(
    profileInput == null ||
      (typeof profileInput === "object" && !Array.isArray(profileInput)),
    "PROFILE",
  );
  const rawSource = profileInput?.profileSource;
  const source =
    rawSource === undefined
      ? "anonymous"
      : normalizeGameProfileSource(rawSource, "");
  ensure(source === "account" || source === "anonymous", "PROFILE");

  const account = normalizeVerifiedAccount(verifiedAccount);
  const others = existingPlayers.filter((other) => other.id !== selfId);
  if (account?.userId) {
    ensure(
      !others.some((other) => other.account?.userId === account.userId),
      "ACCOUNT_ALREADY_IN_ROOM",
      409,
    );
  }

  const usedNicknames = new Set(
    others.map((other) => other.nickname.toLocaleLowerCase()),
  );
  const usedPresets = new Set(
    others.map((other) => other.avatarPreset).filter(Boolean),
  );
  const traceAccount = account
    ? {
        userId: account.userId,
        uid: account.uid,
        username: account.username,
        nickname: account.nickname,
      }
    : null;

  if (source === "account") {
    ensure(account, "LOGIN_REQUIRED", 401);
    const checkedAvatar = normalizeAccountAvatarUrl(account.avatarUrl);
    ensure(checkedAvatar.ok, "PROFILE");
    return {
      nickname: disambiguateAccountNickname(
        account.nickname,
        account,
        usedNicknames,
      ),
      avatarUrl: checkedAvatar.value,
      avatarPreset: null,
      profileSource: "account",
      account: traceAccount,
    };
  }

  const preferredId = profileInput?.avatarPreset ?? null;
  ensure(
    preferredId === null || findAnonymousPersona(preferredId) !== null,
    "PROFILE",
  );
  const locale = normalizeAnonymousLocale(profileInput?.locale);
  const picked = pickAnonymousPersona({
    preferredId,
    locale,
    usedPresets,
    usedNicknames,
    rng,
  });
  return {
    nickname: picked.nickname,
    avatarUrl: null,
    avatarPreset: picked.avatarPreset,
    profileSource: "anonymous",
    account: traceAccount,
  };
}

export function createPlayer(
  profile = null,
  tokenHash = "",
  now = Date.now(),
  options = {},
) {
  return {
    id: crypto.randomUUID(),
    ...resolvePlayerIdentity(profile, options),
    tokenHash,
    ready: false,
    online: false,
    departed: false,
    disconnectedAt: now,
    receipts: [],
  };
}
export function transferHost(room, now = Date.now(), immediate = false) {
  const host = room.players.find((p) => p.id === room.hostId);
  if (
    host?.online ||
    (!immediate && host && now - host.disconnectedAt < HOST_GRACE)
  )
    return false;
  const successor = room.players.find((p) => p.online && p.id !== room.hostId);
  if (!successor) return false;
  room.hostId = successor.id;
  return true;
}
export function applyRoomAction(
  source,
  playerId,
  action,
  now = Date.now(),
  rng = randomInt,
  resolveGame = getGame,
  context = {},
) {
  const room = structuredClone(source);
  const player = room.players.find((p) => p.id === playerId);
  ensure(player, "UNAUTHORIZED", 401);
  ensure(
    action && typeof action === "object" && !Array.isArray(action),
    "INVALID",
  );
  ensure(
    typeof action.id === "string" && /^[\w-]{16,80}$/.test(action.id),
    "INVALID",
  );
  if (player.receipts.includes(action.id))
    return { room: source, duplicate: true };
  ensure(action.stage === room.stage, "STALE", 409);
  const definition = resolveGame(room.gameType);
  const host = () => ensure(room.hostId === playerId, "HOST_ONLY", 403);
  switch (action.type) {
    case "dissolve":
      host();
      return { room: null, duplicate: false };
    case "profile": {
      ensure(room.status === "lobby", "PHASE");
      const identity = resolvePlayerIdentity(action.profile, {
        verifiedAccount: context.verifiedAccount ?? null,
        existingPlayers: room.players,
        selfId: playerId,
        rng,
      });
      Object.assign(player, {
        ...identity,
        account: identity.account ?? player.account ?? null,
      });
      player.ready = false;
      room.lobbyStartsAt = null;
      room.stage++;
      break;
    }
    case "move_seat":
      ensure(room.status === "lobby", "PHASE");
      ensure(
        Number.isInteger(action.seat) &&
          action.seat >= 0 &&
          action.seat < definition.maxPlayers,
        "SEAT",
      );
      assignSeats(room);
      ensure(
        !room.players.some((occupant) => occupant.seat === action.seat),
        "SEAT",
      );
      player.seat = action.seat;
      room.players.sort((a, b) => a.seat - b.seat);
      room.lobbyStartsAt = null;
      room.stage++;
      break;
    case "kick":
      host();
      ensure(room.status === "lobby", "PHASE");
      ensure(
        action.targetId !== playerId &&
          room.players.some((target) => target.id === action.targetId),
        "KICK_TARGET",
      );
      room.players = room.players.filter(
        (target) => target.id !== action.targetId,
      );
      room.lobbyStartsAt = null;
      room.stage++;
      break;
    case "say": {
      ensure(
        ["playing", "finished"].includes(room.status) &&
          typeof definition.phrase === "function",
        "PHASE",
      );
      const content = definition.phrase(
        action,
        room.gameState,
        participants(room),
        room.gameConfig ?? undefined,
        playerId,
        now,
      );
      const previous = (room.messages ?? []).findLast(
        (message) => message.playerId === playerId,
      );
      ensure(
        !previous || now - previous.at >= MESSAGE_COOLDOWN,
        "CHAT_COOLDOWN",
        429,
      );
      room.messages = [
        ...(room.messages ?? []).slice(-(MESSAGE_LIMIT - 1)),
        {
          id: action.id,
          playerId,
          nickname: player.nickname,
          ...content,
          at: now,
          round: room.round,
        },
      ];
      break;
    }
    case "configure":
      host();
      ensure(room.status === "lobby", "PHASE");
      ensure(typeof definition.normalizeConfig === "function", "INVALID");
      ensure(action.config !== undefined, "INVALID");
      room.gameConfig = definition.normalizeConfig(action.config);
      room.lobbyStartsAt = null;
      room.players.forEach((p) => {
        p.ready = false;
      });
      room.stage++;
      break;
    case "ready":
      ensure(
        room.status === "lobby" && typeof action.ready === "boolean",
        "PHASE",
      );
      if (
        action.ready &&
        room.players.length >= definition.minPlayers &&
        room.players.every((p) =>
          p.id === playerId ? p.online : p.ready && p.online,
        )
      )
        definition.validateConfig?.(
          room.players.length,
          room.gameConfig ?? undefined,
        );
      player.ready = action.ready;
      break;
    case "start":
      host();
      ensure(room.status === "lobby", "PHASE");
      ensure(
        room.players.length >= definition.minPlayers &&
          room.players.length <= definition.maxPlayers &&
          room.players.every((p) => p.ready && p.online),
        "NOT_READY",
      );
      startGameRound(room, definition, rng);
      break;
    case "end":
      host();
      ensure(room.status === "playing", "PHASE");
      room.gameState = definition.abort(room.gameState);
      room.status = "finished";
      room.stage++;
      break;
    case "quick_start":
      host();
      ensure(["playing", "finished"].includes(room.status), "PHASE");
      ensure(
        room.players.length >= definition.minPlayers &&
          room.players.length <= definition.maxPlayers &&
          room.players.every((p) => p.online),
        "QUICK_NOT_READY",
      );
      startGameRound(room, definition, rng, { resetReady: true });
      break;
    case "restart":
      host();
      ensure(room.status === "finished", "PHASE");
      room.status = "lobby";
      room.lobbyStartsAt = null;
      room.gameState = null;
      room.messages = [];
      room.players.forEach((p) => {
        p.ready = false;
      });
      room.stage++;
      break;
    case "leave":
      player.online = false;
      player.disconnectedAt = now;
      if (room.status === "playing") player.departed = true;
      transferHost(room, now, true);
      if (room.status !== "playing") {
        room.players = room.players.filter((p) => p.id !== playerId);
        room.lobbyStartsAt = null;
        if (room.hostId === playerId) room.hostId = room.players[0]?.id ?? null;
        room.stage++;
      }
      break;
    default: {
      ensure(room.status === "playing", "PHASE");
      const transition = definition.apply(
        room.gameState,
        participants(room),
        playerId,
        action,
        now,
      );
      room.gameState = transition.state;
      if (transition.stageChanged) room.stage++;
      if (transition.finished) room.status = "finished";
    }
  }
  syncLobbyStart(room, now, resolveGame);
  player.receipts = [...player.receipts.slice(-63), action.id];
  room.lastActivityAt = now;
  room.revision++;
  return { room, duplicate: false };
}
export function advanceRoomTime(
  source,
  now = Date.now(),
  resolveGame = getGame,
) {
  if (
    source.status === "lobby" &&
    source.lobbyStartsAt &&
    now >= source.lobbyStartsAt
  ) {
    const room = structuredClone(source);
    const definition = resolveGame(room.gameType);
    if (readyToStart(room, definition)) {
      startGameRound(room, definition);
    } else {
      room.lobbyStartsAt = null;
    }
    room.revision++;
    room.lastActivityAt = now;
    return { room, changed: true };
  }
  if (source.status !== "playing") return { room: source, changed: false };
  const transition = resolveGame(source.gameType).tick?.(
    source.gameState,
    participants(source),
    now,
  );
  if (!transition) return { room: source, changed: false };
  const room = structuredClone(source);
  room.gameState = transition.state;
  if (transition.stageChanged) room.stage++;
  if (transition.finished) room.status = "finished";
  room.revision++;
  room.lastActivityAt = now;
  return { room, changed: true };
}
export function roomView(room, playerId, resolveGame = getGame) {
  ensure(
    room.players.some((p) => p.id === playerId),
    "UNAUTHORIZED",
    401,
  );
  const definition = resolveGame(room.gameType);
  return {
    code: room.code,
    gameType: room.gameType,
    status: room.status,
    lobbyStartsAt: room.lobbyStartsAt ?? null,
    hostId: room.hostId,
    stage: room.stage,
    revision: room.revision,
    round: room.round,
    selfId: playerId,
    players: room.players.map(
      (
        {
          id,
          nickname,
          avatarUrl,
          avatarPreset,
          profileSource,
          ready,
          online,
          departed,
          seat,
        },
        index,
      ) => ({
        id,
        nickname,
        avatarUrl: avatarUrl ?? null,
        avatarPreset: avatarPreset ?? null,
        profileSource: normalizeGameProfileSource(profileSource),
        ready,
        online,
        departed: !!departed,
        seat: seat ?? index,
      }),
    ),
    limits: {
      minPlayers: definition.minPlayers,
      maxPlayers: definition.maxPlayers,
    },
    gameConfig: room.gameConfig ?? definition.normalizeConfig?.() ?? null,
    messages: room.messages ?? [],
    game: room.gameState
      ? definition.view(room.gameState, participants(room), playerId)
      : null,
    expiresAt: room.lastActivityAt + ROOM_TTL,
    serverNow: Date.now(),
  };
}
