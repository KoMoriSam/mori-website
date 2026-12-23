import assert from "node:assert/strict";
import { createRequire } from "node:module";
import {
  advanceRoomTime,
  applyRoomAction,
  createPlayer,
  createRoom,
  ensure,
  LOBBY_START_DELAY,
  roomView,
  ROOM_TTL,
} from "../../workers/api/games/state.js";
import {
  adminRoomView,
  applyAdminEndRound,
  applyAdminKick,
  applyAdminResetLobby,
  applyAdminTransferHost,
  roomSummary,
} from "../../workers/api/games/admin-state.js";
import { QUEST_TEAMS } from "../../workers/api/games/avalon/rules.js";
let checks = 0;
const check = (actual, expected) => {
  assert.deepEqual(actual, expected);
  checks++;
};
// A second adapter with a different player limit verifies that the platform is game-independent.
const counter = {
  id: "counter",
  minPlayers: 2,
  maxPlayers: 3,
  create(players) {
    return { value: 0, privatePlayers: players.map((p) => p.id) };
  },
  apply(state, players, id, action) {
    ensure(action.type === "increment", "INVALID");
    return {
      state: { ...state, value: state.value + 1 },
      stageChanged: false,
      finished: state.value + 1 >= 2,
    };
  },
  view(state, players, id) {
    return { value: state.value, ownSeat: id };
  },
  abort(state) {
    return { ...state, aborted: true };
  },
  phrase(action) {
    ensure(action.phraseId === "counter_status", "INVALID");
    return { phraseId: action.phraseId, params: { value: 0 } };
  },
};
const resolveCounter = (id) => {
  ensure(id === counter.id, "GAME_TYPE");
  return counter;
};
const participants = [
  {
    ...createPlayer({ profileSource: "anonymous", avatarPreset: "leaf" }, "hash0"),
    ready: true,
    online: true,
  },
  {
    ...createPlayer({ profileSource: "anonymous", avatarPreset: "moon" }, "hash1"),
    ready: true,
    online: true,
  },
];
let sharedRoom = createRoom(
  "ABCDEFGH",
  "counter",
  participants[0],
  Date.now(),
  resolveCounter,
);
sharedRoom.players = participants;
const cmd = (room, type) => ({
  type,
  stage: room.stage,
  id: crypto.randomUUID(),
});
const apply = (room, type) =>
  applyRoomAction(
    room,
    room.hostId,
    cmd(room, type),
    Date.now(),
    undefined,
    resolveCounter,
  ).room;
let countdownRoom = createRoom(
  "HGFEDCBA",
  "counter",
  { ...participants[0], ready: false },
  1_000,
  resolveCounter,
);
countdownRoom.players.push({ ...participants[1], ready: false });
countdownRoom = applyRoomAction(
  countdownRoom,
  participants[0].id,
  { ...cmd(countdownRoom, "ready"), ready: true },
  2_000,
  undefined,
  resolveCounter,
).room;
check(countdownRoom.lobbyStartsAt, null);
countdownRoom = applyRoomAction(
  countdownRoom,
  participants[1].id,
  { ...cmd(countdownRoom, "ready"), ready: true },
  3_000,
  undefined,
  resolveCounter,
).room;
check(countdownRoom.lobbyStartsAt, 3_000 + LOBBY_START_DELAY);
check(advanceRoomTime(countdownRoom, 7_999, resolveCounter).changed, false);
countdownRoom = applyRoomAction(
  countdownRoom,
  participants[1].id,
  { ...cmd(countdownRoom, "ready"), ready: false },
  4_000,
  undefined,
  resolveCounter,
).room;
check(countdownRoom.lobbyStartsAt, null);
check(advanceRoomTime(countdownRoom, 8_000, resolveCounter).changed, false);
countdownRoom = applyRoomAction(
  countdownRoom,
  participants[1].id,
  { ...cmd(countdownRoom, "ready"), ready: true },
  5_000,
  undefined,
  resolveCounter,
).room;
check(countdownRoom.lobbyStartsAt, 5_000 + LOBBY_START_DELAY);
countdownRoom.players[1].seat = 2;
const countdownResult = advanceRoomTime(countdownRoom, 10_000, resolveCounter);
check(countdownResult.changed, true);
check(countdownResult.room.status, "playing");
check(countdownResult.room.lobbyStartsAt, null);
check(countdownResult.room.round, 1);
check(
  countdownResult.room.players.map((player) => player.seat),
  [0, 1],
);
let seatRoom = createRoom(
  "HGFEDCBA",
  "counter",
  participants[0],
  11_000,
  resolveCounter,
);
seatRoom.players.push({ ...participants[1], seat: 1 });
seatRoom = applyRoomAction(
  seatRoom,
  participants[1].id,
  { ...cmd(seatRoom, "move_seat"), seat: 2 },
  12_000,
  undefined,
  resolveCounter,
).room;
check(
  roomView(seatRoom, participants[0].id, resolveCounter).players.map(
    (player) => player.seat,
  ),
  [0, 2],
);
assert.throws(
  () =>
    applyRoomAction(
      seatRoom,
      participants[0].id,
      { ...cmd(seatRoom, "move_seat"), seat: 2 },
      12_001,
      undefined,
      resolveCounter,
    ),
  (error) => error.code === "SEAT",
);
checks++;
assert.throws(
  () =>
    applyRoomAction(
      seatRoom,
      participants[0].id,
      { ...cmd(seatRoom, "move_seat"), seat: 3 },
      12_001,
      undefined,
      resolveCounter,
    ),
  (error) => error.code === "SEAT",
);
checks++;
seatRoom = applyRoomAction(
  seatRoom,
  participants[0].id,
  { ...cmd(seatRoom, "move_seat"), seat: 1 },
  13_000,
  undefined,
  resolveCounter,
).room;
check(
  seatRoom.players.map((player) => player.id),
  [participants[0].id, participants[1].id],
);
check(
  seatRoom.players.map((player) => player.seat),
  [1, 2],
);
seatRoom = applyRoomAction(
  seatRoom,
  participants[0].id,
  cmd(seatRoom, "start"),
  14_000,
  undefined,
  resolveCounter,
).room;
check(
  seatRoom.players.map((player) => player.seat),
  [0, 1],
);
check(seatRoom.gameState.privatePlayers, [
  participants[0].id,
  participants[1].id,
]);
sharedRoom = apply(sharedRoom, "start");
check(sharedRoom.status, "playing");
check(sharedRoom.gameType, "counter");
check(advanceRoomTime(sharedRoom, Date.now(), resolveCounter).changed, false);
const commonView = roomView(sharedRoom, sharedRoom.hostId, resolveCounter);
check(commonView.limits, { minPlayers: 2, maxPlayers: 3 });
check(commonView.game, { value: 0, ownSeat: sharedRoom.hostId });
check(
  commonView.players.every((p) => !("role" in p) && !("tokenHash" in p)),
  true,
);
sharedRoom = applyRoomAction(
  sharedRoom,
  sharedRoom.hostId,
  { ...cmd(sharedRoom, "say"), phraseId: "counter_status" },
  Date.now(),
  undefined,
  resolveCounter,
).room;
check(sharedRoom.messages[0].phraseId, "counter_status");
check(
  roomView(sharedRoom, sharedRoom.hostId, resolveCounter).messages[0].params,
  { value: 0 },
);
sharedRoom = apply(sharedRoom, "increment");
sharedRoom = apply(sharedRoom, "increment");
check(sharedRoom.status, "finished");
sharedRoom = apply(sharedRoom, "restart");
check(sharedRoom.gameState, null);
check(
  sharedRoom.players.every((p) => !p.ready),
  true,
);
check(sharedRoom.messages, []);
sharedRoom.players.forEach((p) => {
  p.ready = true;
});
sharedRoom = apply(sharedRoom, "start");
sharedRoom = apply(sharedRoom, "end");
check(sharedRoom.status, "finished");
check(sharedRoom.gameState.aborted, true);
sharedRoom = apply(sharedRoom, "quick_start");
check(sharedRoom.status, "playing");
check(sharedRoom.gameState.value, 0);
sharedRoom = apply(sharedRoom, "end");
sharedRoom = apply(sharedRoom, "restart");
assert.throws(
  () =>
    applyRoomAction(
      sharedRoom,
      sharedRoom.hostId,
      { ...cmd(sharedRoom, "configure"), config: {} },
      Date.now(),
      undefined,
      resolveCounter,
    ),
  (error) => error.code === "INVALID",
);
checks++;
const genericGuest = sharedRoom.players.find(
  (player) => player.id !== sharedRoom.hostId,
);
assert.throws(
  () =>
    applyRoomAction(
      sharedRoom,
      genericGuest.id,
      { ...cmd(sharedRoom, "kick"), targetId: sharedRoom.hostId },
      Date.now(),
      undefined,
      resolveCounter,
    ),
  (error) => error.code === "HOST_ONLY",
);
checks++;
for (const targetId of [sharedRoom.hostId, "missing"]) {
  assert.throws(
    () =>
      applyRoomAction(
        sharedRoom,
        sharedRoom.hostId,
        { ...cmd(sharedRoom, "kick"), targetId },
        Date.now(),
        undefined,
        resolveCounter,
      ),
    (error) => error.code === "KICK_TARGET",
  );
  checks++;
}
const kickedGeneric = applyRoomAction(
  sharedRoom,
  sharedRoom.hostId,
  { ...cmd(sharedRoom, "kick"), targetId: genericGuest.id },
  Date.now(),
  undefined,
  resolveCounter,
).room;
check(
  kickedGeneric.players.map((player) => player.id),
  [sharedRoom.hostId],
);
check(kickedGeneric.stage, sharedRoom.stage + 1);
// 玩家身份规则：账号权威资料、R2/多平台头像白名单、同房重名消歧、防同账号多开与匿名溯源隔离。
const r2Avatar = "/api/media/avatars/0123456789abcdef/fedcba9876543210.webp";
const longAccountName = "Account display name thirty six char";
const accountOne = {
  userId: "u-1",
  uid: 51,
  username: "alice",
  nickname: longAccountName,
  avatarUrl: r2Avatar,
};
const accountPlayer = createPlayer({ profileSource: "account" }, "account-hash", 1000, {
  verifiedAccount: accountOne,
});
check(accountPlayer.nickname, longAccountName);
check(accountPlayer.avatarUrl, r2Avatar);
check(accountPlayer.avatarPreset, null);
check(accountPlayer.profileSource, "account");
check(accountPlayer.account, {
  userId: "u-1",
  uid: 51,
  username: "alice",
  nickname: longAccountName,
});
for (const validAvatar of [
  "https://avatars.githubusercontent.com/u/1?v=4",
  "https://lh3.googleusercontent.com/a/photo",
  "https://cdn.discordapp.com/avatars/123/abc.png",
  "https://thirdwx.qlogo.cn/mmopen/avatar",
  null,
]) {
  const created = createPlayer({ profileSource: "account" }, "ok-hash", 1000, {
    verifiedAccount: { ...accountOne, avatarUrl: validAvatar },
  });
  check(created.avatarUrl, validAvatar);
}
assert.throws(
  () => createPlayer({ profileSource: "account" }, "anon-hash", 1000),
  (error) => error.code === "LOGIN_REQUIRED",
);
checks++;
assert.throws(
  () =>
    createPlayer({ profileSource: "anonymous", avatarPreset: "unknown" }, "bad-preset", 1000),
  (error) => error.code === "PROFILE",
);
checks++;
for (const avatarUrl of [
  "https://example.com/u/1",
  "http://avatars.githubusercontent.com/u/1",
  "https://avatars.githubusercontent.com.evil/u/1",
  "https://avatars.githubusercontent.com/u/1#bad",
  "https://user@avatars.githubusercontent.com/u/1",
  "/api/media/slides/not-an-avatar.webp",
]) {
  assert.throws(
    () =>
      createPlayer({ profileSource: "account" }, "bad-avatar", 1000, {
        verifiedAccount: { ...accountOne, avatarUrl },
      }),
    (error) => error.code === "PROFILE",
  );
  checks++;
}
// 不同账号展示名相同时自动追加 (@username) 消歧；同一账号禁止在同房重复占座（无论实名或匿名）。
const duplicateDisplayPeer = createPlayer(
  { profileSource: "account" },
  "peer-hash",
  1000,
  {
    verifiedAccount: {
      userId: "u-2",
      uid: 52,
      username: "bob",
      nickname: "小明",
      avatarUrl: null,
    },
    existingPlayers: [{ id: "existing", nickname: "小明", account: { userId: "u-1" } }],
  },
);
check(duplicateDisplayPeer.nickname, "小明 (@bob)");
assert.throws(
  () =>
    createPlayer({ profileSource: "anonymous", avatarPreset: "leaf" }, "dup-seat", 1000, {
      verifiedAccount: accountOne,
      existingPlayers: [accountPlayer],
    }),
  (error) => error.code === "ACCOUNT_ALREADY_IN_ROOM",
);
checks++;
// 历史房间兼容 & 前台匿名隔离 vs 后台溯源可见。
const oldRoom = structuredClone(sharedRoom);
delete oldRoom.players[0].avatarUrl;
delete oldRoom.players[0].profileSource;
oldRoom.players[0].account = {
  userId: "u-1",
  uid: 51,
  username: "alice",
  nickname: "Alice",
};
const oldPublicPlayer = roomView(oldRoom, oldRoom.hostId, resolveCounter).players[0];
check(oldPublicPlayer.avatarUrl, null);
check(oldPublicPlayer.profileSource, "anonymous");
check("account" in oldPublicPlayer, false);
const oldAdminPlayer = adminRoomView(oldRoom, 1000, resolveCounter).players[0];
check(oldAdminPlayer.account, { uid: 51, username: "alice", nickname: "Alice" });

let profileRoom = createRoom(
  "ABCDEFGH",
  "counter",
  { ...participants[0], ready: true },
  1000,
  resolveCounter,
);
profileRoom.players.push({ ...participants[1], ready: true });
profileRoom.lobbyStartsAt = 2000;
profileRoom = applyRoomAction(
  profileRoom,
  profileRoom.hostId,
  {
    ...cmd(profileRoom, "profile"),
    profile: { profileSource: "account" },
  },
  1500,
  undefined,
  resolveCounter,
  { verifiedAccount: accountOne },
).room;
check(profileRoom.players[0].nickname, longAccountName);
check(profileRoom.players[0].avatarUrl, r2Avatar);
check(profileRoom.players[0].avatarPreset, null);
check(profileRoom.players[0].ready, false);
check(profileRoom.lobbyStartsAt, null);
// 登出后降级匿名仍保留原有后台溯源信息，且预设撞车时自动换用空余代号。
const downgradedRoom = applyRoomAction(
  profileRoom,
  profileRoom.hostId,
  {
    ...cmd(profileRoom, "profile"),
    profile: { profileSource: "anonymous", avatarPreset: "moon", locale: "zh-CN" },
  },
  1600,
  undefined,
  resolveCounter,
  { verifiedAccount: null },
).room;
check(downgradedRoom.players[0].avatarUrl, null);
check(downgradedRoom.players[0].profileSource, "anonymous");
check(downgradedRoom.players[0].avatarPreset !== "moon", true);
check(downgradedRoom.players[0].account.uid, 51);
const playingProfileRoom = applyRoomAction(
  {
    ...downgradedRoom,
    players: downgradedRoom.players.map((p) => ({ ...p, ready: true })),
  },
  downgradedRoom.hostId,
  cmd(downgradedRoom, "start"),
  1700,
  undefined,
  resolveCounter,
).room;
assert.throws(
  () =>
    applyRoomAction(
      playingProfileRoom,
      playingProfileRoom.hostId,
      {
        ...cmd(playingProfileRoom, "profile"),
        profile: { profileSource: "anonymous", avatarPreset: "leaf" },
      },
      1800,
      undefined,
      resolveCounter,
    ),
  (error) => error.code === "PHASE",
);
checks++;
// Use Wrangler's installed runtime; no new dependency or remote service is needed.
const require = createRequire(import.meta.url);
const runtimeRequire = createRequire(require.resolve("wrangler/package.json"));
const { build } = runtimeRequire("esbuild");
const { Miniflare, convertV4MiniflareOptions } = runtimeRequire("miniflare");
const bundle = await build({
  stdin: {
    contents: `
    import worker, { GameRoom } from './workers/api/router.js';
    export class TestedGameRoom extends GameRoom {
      inspect() { return this.read(false); }
      alarmTime() { return this.ctx.storage.getAlarm(); }
      async advanceHost() { const room = this.read(); const host = room.players.find(p => p.id === room.hostId); host.online = false; host.disconnectedAt = Date.now() - 61000; this.save(room); await this.alarm(); }
      async expire() { const room = this.read(); room.lastActivityAt = Date.now() - ${ROOM_TTL + 1}; this.save(room); await this.alarm(); }
      async advanceDiscussion() { const room = this.read(false); room.gameState.discussion.endsAt = Date.now() - 1; this.save(room); await this.alarm(); }
      async advanceLobby() { const room = this.read(false); room.lobbyStartsAt = Date.now() - 1; this.save(room); await this.alarm(); }
      async fogDebt() { const room=this.read(false),s=room.gameState,p=s.players.find(p=>p.id===room.hostId); p.money=0;p.income=3;s.phase='liquidation';s.settlement={playerId:p.id,debt:7,queue:[p.id]};s.buildings=[{id:'b1',tileId:p.inventory.cotton.shift(),location:'d20',slot:0,owner:p.id,flipped:false,resources:0}];s.nextBuilding=2;room.stage++;this.save(room);this.broadcast(room); }
    }
    export default { async fetch(request, env) {
      const url = new URL(request.url);
      if (url.pathname.startsWith('/__test/')) {
        const stub = env.GAME_ROOMS.getByName('room:' + url.searchParams.get('code'));
        if (url.pathname === '/__test/inspect') return Response.json(await stub.inspect());
        if (url.pathname === '/__test/alarm') return Response.json(await stub.alarmTime());
        if (url.pathname === '/__test/host') { await stub.advanceHost(); return new Response('ok'); }
        if (url.pathname === '/__test/expire') { await stub.expire(); return new Response('ok'); }
        if (url.pathname === '/__test/discussion') { await stub.advanceDiscussion(); return new Response('ok'); }
        if (url.pathname === '/__test/lobby') { await stub.advanceLobby(); return new Response('ok'); }
        if (url.pathname === '/__test/fog-debt') { await stub.fogDebt(); return new Response('ok'); }
      }
      const sessions = {
        ['a'.repeat(43)]: {
          isAdmin: true,
          profile: {
            id: 'u-admin',
            uid: 1,
            username: 'admin',
            name: 'Admin Host',
            avatarUrl: '/api/media/avatars/0123456789abcdef/fedcba9876543210.webp',
          },
        },
        ['b'.repeat(43)]: {
          isAdmin: false,
          profile: {
            id: 'u-bob',
            uid: 51,
            username: 'bob',
            name: 'Shared Name',
            avatarUrl: 'https://lh3.googleusercontent.com/a/bob',
          },
        },
        ['c'.repeat(43)]: {
          isAdmin: false,
          profile: {
            id: 'u-carol',
            uid: 52,
            username: 'carol',
            name: 'Shared Name',
            avatarUrl: 'https://cdn.discordapp.com/avatars/52/carol.png',
          },
        },
        ['d'.repeat(43)]: {
          isAdmin: true,
          profile: {
            id: 'u-admin2',
            uid: 2,
            username: 'admin2',
            name: 'Second Admin',
            avatarUrl: 'https://avatars.githubusercontent.com/u/2?v=4',
          },
        },
      };
      const mockAuth = {
        verify: async (token) => sessions[token] ?? null,
      };
      return worker.fetch(request, { ...env, MORI_AUTH: mockAuth });
    } };
  `,
    resolveDir: process.cwd(),
    sourcefile: "games-test.js",
  },
  bundle: true,
  write: false,
  format: "esm",
  platform: "browser",
  external: ["cloudflare:workers", "node:*"],
});
const runtimeOptions = {
  name: "games-test",
  modules: true,
  script: bundle.outputFiles[0].text,
  compatibilityDate: "2026-08-23",
  compatibilityFlags: ["nodejs_compat"],
  durableObjects: {
    GAME_ROOMS: { className: "TestedGameRoom", useSQLite: true },
  },
  kvNamespaces: ["SITE_CONFIG_KV"],
  bindings: { GAMES_ALLOWED_ORIGINS: "https://komori.cc" },
  cf: false,
};
const mf = new Miniflare(
  convertV4MiniflareOptions
    ? convertV4MiniflareOptions(runtimeOptions)
    : runtimeOptions,
);
const sockets = [];
async function http(
  path,
  {
    method = "POST",
    body,
    token,
    cookie,
    origin = "https://komori.cc",
    ip = "127.0.0.1",
  } = {},
) {
  return mf.dispatchFetch(`https://api.komori.cc${path}`, {
    method,
    headers: {
      Origin: origin,
      "CF-Connecting-IP": ip,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    ...(body === undefined
      ? {}
      : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
}
function inbox(ws) {
  const messages = [];
  const waiting = new Set();
  ws.addEventListener("message", (event) => {
    if (event.data === "pong") return;
    messages.push(JSON.parse(event.data));
    for (const wake of waiting) wake();
  });
  return {
    messages,
    async until(predicate) {
      if (predicate(messages)) return;
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiting.delete(wake);
          reject(new Error("WebSocket test timed out"));
        }, 5000);
        const wake = () => {
          if (predicate(messages)) {
            clearTimeout(timer);
            waiting.delete(wake);
            resolve();
          }
        };
        waiting.add(wake);
      });
    },
    get state() {
      return messages.filter((m) => m.type === "state").at(-1)?.room;
    },
  };
}
async function connect(seat) {
  const response = await http(`/games/rooms/${seat.code}/connect`, {
    token: seat.token,
  });
  check(response.status, 200);
  const session = await response.json();
  const upgraded = await mf.dispatchFetch(
    `https://api.komori.cc/games/rooms/${seat.code}/socket`,
    {
      headers: {
        Origin: "https://komori.cc",
        Upgrade: "websocket",
        "Sec-WebSocket-Protocol": `games,ticket-${session.ticket}`,
      },
    },
  );
  check(upgraded.status, 101);
  const ws = upgraded.webSocket;
  const events = inbox(ws);
  ws.accept();
  sockets.push(ws);
  await events.until((messages) => messages.some((m) => m.type === "state"));
  return { ws, events, ticket: session.ticket };
}
async function send(client, type, payload = {}, expected = "ack") {
  const action = {
    id: crypto.randomUUID(),
    stage: client.events.state.stage,
    type,
    ...payload,
  };
  client.ws.send(JSON.stringify(action));
  await client.events.until((messages) =>
    messages.some((m) => m.id === action.id),
  );
  const result = client.events.messages.find((m) => m.id === action.id);
  check(result.type, expected);
  return action;
}
const inspect = async (code) =>
  (
    await mf.dispatchFetch(`http://localhost/__test/inspect?code=${code}`)
  ).json();
try {
  check(
    (
      await http("/games/rooms", {
        origin: "https://wrong.example",
        body: { gameType: "avalon", nickname: "No" },
      })
    ).status,
    403,
  );
  check((await http("/games/rooms", { method: "OPTIONS" })).status, 204);
  check((await http("/games/rooms", { body: "x".repeat(2049) })).status, 413);
  check((await http("/games/rooms", { body: "{" })).status, 400);
  const unknown = await http("/games/rooms", {
    body: { gameType: "__proto__", nickname: "Unknown" },
    ip: "4.4.4.4",
  });
  check(unknown.status, 400);
  check((await unknown.json()).error, "GAME_TYPE");
  check(
    (
      await http("/games/rooms", {
        body: { gameType: "avalon", profile: { profileSource: "anonymous", avatarPreset: "bad" } },
        ip: "1.1.1.1",
      })
    ).status,
    400,
  );
  const unauthedAccount = await http("/games/rooms", {
    body: { gameType: "avalon", profile: { profileSource: "account" } },
    ip: "1.1.1.2",
  });
  check(unauthedAccount.status, 401);
  check((await unauthedAccount.json()).error, "LOGIN_REQUIRED");
  const response = await http("/games/rooms", {
    body: { gameType: "avalon", profile: { profileSource: "account" } },
    cookie: `__Host-mori-session=${"a".repeat(43)}`,
    ip: "2.2.2.2",
  });
  check(response.status, 201);
  check(response.headers.get("Cache-Control"), "no-store");
  const seat = await response.json();
  check(/^[A-HJ-NP-Z2-9]{8}$/.test(seat.code), true);
  check(seat.gameType, "avalon");
  const clients = [await connect(seat)];
  check(clients[0].events.state.players[0].nickname, "Admin Host");
  check(clients[0].events.state.players[0].avatarUrl, r2Avatar);
  check(clients[0].events.state.players[0].profileSource, "account");
  check("account" in clients[0].events.state.players[0], false);
  const wrongGame = await http(`/games/rooms/${seat.code}/join`, {
    body: { gameType: "other" },
  });
  check(wrongGame.status, 409);
  check((await wrongGame.json()).error, "GAME_MISMATCH");
  const duplicateAccountSeat = await http(`/games/rooms/${seat.code}/join`, {
    body: { gameType: "avalon", profile: { profileSource: "anonymous", avatarPreset: "leaf" } },
    cookie: `__Host-mori-session=${"a".repeat(43)}`,
  });
  check(duplicateAccountSeat.status, 409);
  check((await duplicateAccountSeat.json()).error, "ACCOUNT_ALREADY_IN_ROOM");
  check(
    (await http(`/games/rooms/${seat.code}/connect`, { token: "a".repeat(64) }))
      .status,
    401,
  );
  const joinSpecs = [
    {
      cookie: `__Host-mori-session=${"b".repeat(43)}`,
      profile: { profileSource: "account" },
      expectedSource: "account",
      expectedName: "Shared Name",
      expectedAvatar: "https://lh3.googleusercontent.com/a/bob",
    },
    {
      cookie: `__Host-mori-session=${"c".repeat(43)}`,
      profile: { profileSource: "account" },
      expectedSource: "account",
      expectedName: "Shared Name (@carol)",
      expectedAvatar: "https://cdn.discordapp.com/avatars/52/carol.png",
    },
    {
      cookie: `__Host-mori-session=${"d".repeat(43)}`,
      profile: { profileSource: "anonymous", avatarPreset: "leaf", locale: "zh-CN" },
      expectedSource: "anonymous",
      expectedName: "晨雾青叶",
      expectedAvatar: null,
    },
    {
      cookie: undefined,
      profile: { profileSource: "anonymous", avatarPreset: "leaf", locale: "zh-CN" },
      expectedSource: "anonymous",
      expectedName: null,
      expectedAvatar: null,
    },
  ];
  const seats = [seat];
  for (let i = 0; i < joinSpecs.length; i++) {
    const spec = joinSpecs[i];
    const joined = await http(`/games/rooms/${seat.code}/join`, {
      body: { gameType: "avalon", profile: spec.profile },
      cookie: spec.cookie,
    });
    check(joined.status, 201);
    const joinedSeat = await joined.json();
    seats.push(joinedSeat);
    const joinedClient = await connect(joinedSeat);
    clients.push(joinedClient);
    const self = joinedClient.events.state.players.find((p) => p.id === joinedSeat.playerId);
    check(self.profileSource, spec.expectedSource);
    check(self.avatarUrl, spec.expectedAvatar);
    check("account" in self, false);
    if (spec.expectedName) check(self.nickname, spec.expectedName);
    else check(self.avatarPreset !== "leaf", true);
  }
  // 匿名加入的已登录用户对前台隐匿，但后端/后台可溯源其账号 UID。
  const rawRoom = await inspect(seat.code);
  const tracedAnon = rawRoom.players.find((p) => p.id === seats[3].playerId);
  check(tracedAnon.profileSource, "anonymous");
  check(tracedAnon.account.uid, 2);
  // WebSocket 直接发 profile 动作被拒绝（防止绕过 Cookie 校验伪造身份）。
  const forgedWsProfile = await send(
    clients[1],
    "profile",
    { profile: { profileSource: "anonymous", avatarPreset: "moon" } },
    "error",
  );
  check(
    clients[1].events.messages.find((message) => message.id === forgedWsProfile.id).error,
    "INVALID",
  );
  // 通过同源 HTTP /profile 在大厅切换匿名与实名。
  const toAnonRes = await http(`/games/rooms/${seat.code}/profile`, {
    token: seats[1].token,
    cookie: `__Host-mori-session=${"b".repeat(43)}`,
    body: { profile: { profileSource: "anonymous", avatarPreset: "moon", locale: "zh-CN" } },
  });
  check(toAnonRes.status, 200);
  for (const client of clients)
    await client.events.until(() =>
      client.events.state.players.some(
        (p) =>
          p.id === seats[1].playerId &&
          p.profileSource === "anonymous" &&
          p.avatarPreset === "moon" &&
          p.avatarUrl === null,
      ),
    );
  const backToAccountRes = await http(`/games/rooms/${seat.code}/profile`, {
    token: seats[1].token,
    cookie: `__Host-mori-session=${"b".repeat(43)}`,
    body: { profile: { profileSource: "account" } },
  });
  check(backToAccountRes.status, 200);
  for (const client of clients)
    await client.events.until(() =>
      client.events.state.players.some(
        (p) =>
          p.id === seats[1].playerId &&
          p.profileSource === "account" &&
          p.avatarUrl === "https://lh3.googleusercontent.com/a/bob",
      ),
    );
  const extraResponse = await http(`/games/rooms/${seat.code}/join`, {
    body: { gameType: "avalon", profile: { profileSource: "anonymous", avatarPreset: "compass" } },
  });
  check(extraResponse.status, 201);
  const extraSeat = await extraResponse.json();
  const extraClient = await connect(extraSeat);
  const spareTicket = await (
    await http(`/games/rooms/${seat.code}/connect`, { token: extraSeat.token })
  ).json();
  for (const client of clients)
    await client.events.until(() => client.events.state.players.length === 6);
  const forbiddenKick = await send(
    clients[1],
    "kick",
    { targetId: extraSeat.playerId },
    "error",
  );
  check(
    clients[1].events.messages.find(
      (message) => message.id === forbiddenKick.id,
    ).error,
    "HOST_ONLY",
  );
  const invalidKick = await send(
    clients[0],
    "kick",
    { targetId: seat.playerId },
    "error",
  );
  check(
    clients[0].events.messages.find((message) => message.id === invalidKick.id)
      .error,
    "KICK_TARGET",
  );
  const removed = new Promise((resolve) =>
    extraClient.ws.addEventListener("close", (event) => resolve(event.code), {
      once: true,
    }),
  );
  const kickedAction = await send(clients[0], "kick", {
    targetId: extraSeat.playerId,
  });
  await extraClient.events.until((messages) =>
    messages.some((message) => message.error === "KICKED"),
  );
  check(await removed, 4003);
  for (const client of clients)
    await client.events.until(() => client.events.state.players.length === 5);
  check(
    (await inspect(seat.code)).players.some(
      (player) => player.id === extraSeat.playerId,
    ),
    false,
  );
  check(
    (
      await http(`/games/rooms/${seat.code}/connect`, {
        token: extraSeat.token,
      })
    ).status,
    401,
  );
  const staleTicket = await mf.dispatchFetch(
    `https://api.komori.cc/games/rooms/${seat.code}/socket`,
    {
      headers: {
        Origin: "https://komori.cc",
        Upgrade: "websocket",
        "Sec-WebSocket-Protocol": `games,ticket-${spareTicket.ticket}`,
      },
    },
  );
  check(staleTicket.status, 401);
  await send(clients[2], "move_seat", { seat: 9 });
  await clients[0].events.until(
    () =>
      clients[0].events.state.players.find(
        (player) => player.id === clients[2].events.state.selfId,
      )?.seat === 9,
  );
  await clients[1].events.until(
    () =>
      clients[1].events.state.players.find(
        (player) => player.id === clients[2].events.state.selfId,
      )?.seat === 9,
  );
  check((await inspect(seat.code)).players.at(-1).seat, 9);
  const occupiedSeat = await send(
    clients[1],
    "move_seat",
    { seat: 9 },
    "error",
  );
  check(
    clients[1].events.messages.find((message) => message.id === occupiedSeat.id)
      .error,
    "SEAT",
  );
  const fillResponse = await http(`/games/rooms/${seat.code}/join`, {
    body: { gameType: "avalon", nickname: "SeatFill" },
  });
  check(fillResponse.status, 201);
  const fillSeat = await fillResponse.json();
  check(
    (await inspect(seat.code)).players.find(
      (player) => player.id === fillSeat.playerId,
    ).seat,
    2,
  );
  await clients[0].events.until(() =>
    clients[0].events.state.players.some(
      (player) => player.id === fillSeat.playerId,
    ),
  );
  await send(clients[0], "kick", { targetId: fillSeat.playerId });
  await clients[2].events.until(
    () =>
      clients[2].events.state.players.length === 5 &&
      !clients[2].events.state.players.some(
        (player) => player.id === fillSeat.playerId,
      ),
  );
  await send(clients[2], "move_seat", { seat: 2 });
  await clients[0].events.until(
    () =>
      clients[0].events.state.players.find(
        (player) => player.id === clients[2].events.state.selfId,
      )?.seat === 2,
  );
  // A replay must only acknowledge the original command, even with a forged new target.
  clients[0].ws.send(
    JSON.stringify({
      ...kickedAction,
      targetId: clients[1].events.state.selfId,
    }),
  );
  await clients[0].events.until(
    (messages) =>
      messages.filter((message) => message.id === kickedAction.id).length === 2,
  );
  check((await inspect(seat.code)).players.length, 5);
  for (const client of clients) await send(client, "ready", { ready: true });
  check(clients[0].events.state.gameConfig, {
    specialRoles: ["percival", "morgana"],
  });
  const forbiddenConfig = await send(
    clients[1],
    "configure",
    { config: { specialRoles: [] } },
    "error",
  );
  check(
    clients[1].events.messages.find((m) => m.id === forbiddenConfig.id).error,
    "HOST_ONLY",
  );
  await send(clients[0], "configure", {
    config: { specialRoles: ["mordred", "percival"] },
  });
  for (const client of clients)
    await client.events.until(() =>
      client.events.state.gameConfig?.specialRoles.includes("mordred"),
    );
  check(
    clients.every((c) => c.events.state.players.every((p) => !p.ready)),
    true,
  );
  await mf.unsafeEvictDurableObject("games-test", "TestedGameRoom", {
    name: `room:${seat.code}`,
    webSockets: "hibernate",
  });
  check((await inspect(seat.code)).gameConfig, {
    specialRoles: ["percival", "mordred"],
  });
  await send(clients[0], "configure", {
    config: { specialRoles: ["percival", "morgana"] },
  });
  for (const client of clients)
    await client.events.until(() =>
      client.events.state.gameConfig?.specialRoles.includes("morgana"),
    );
  for (const client of clients) await send(client, "ready", { ready: true });
  await clients[0].events.until(
    () => clients[0].events.state.lobbyStartsAt !== null,
  );
  check((await inspect(seat.code)).lobbyStartsAt > Date.now(), true);
  await send(clients[1], "ready", { ready: false });
  await clients[0].events.until(
    () => clients[0].events.state.lobbyStartsAt === null,
  );
  check((await inspect(seat.code)).status, "lobby");
  await send(clients[1], "ready", { ready: true });
  await clients[0].events.until(
    () => clients[0].events.state.lobbyStartsAt !== null,
  );
  check(
    await (
      await mf.dispatchFetch(`http://localhost/__test/alarm?code=${seat.code}`)
    ).json(),
    clients[0].events.state.lobbyStartsAt,
  );
  await mf.dispatchFetch(`http://localhost/__test/lobby?code=${seat.code}`);
  for (const client of clients)
    await client.events.until(
      () => client.events.state.game?.phase === "opening",
    );
  for (const client of clients) await send(client, "confirm_opening");
  await clients[0].events.until(
    () => clients[0].events.state.game?.phase === "night",
  );
  const inGameProfile = await http(`/games/rooms/${seat.code}/profile`, {
    token: seat.token,
    cookie: `__Host-mori-session=${"a".repeat(43)}`,
    body: { profile: { profileSource: "anonymous", avatarPreset: "star" } },
  });
  check(inGameProfile.status, 400);
  check((await inGameProfile.json()).error, "PHASE");
  const inGameKick = await send(
    clients[0],
    "kick",
    { targetId: clients[1].events.state.selfId },
    "error",
  );
  check(
    clients[0].events.messages.find((message) => message.id === inGameKick.id)
      .error,
    "PHASE",
  );
  check(
    (
      await http(`/games/rooms/${seat.code}/join`, {
        body: { gameType: "avalon", nickname: "Late" },
      })
    ).status,
    409,
  );
  for (const client of clients) {
    await client.events.until(
      () => client.events.state.game?.phase === "night",
    );
    check(
      client.events.state.players.every(
        (p) => !("role" in p) && !("tokenHash" in p),
      ),
      true,
    );
    check(client.events.state.game.self.role, null);
    check(client.events.state.game.self.knownEvil.length, 0);
    check(client.events.state.game.self.knownCandidates, []);
  }
  await send(clients[0], "peek_role");
  await clients[0].events.until(
    () => clients[0].events.state.game?.self.roleRevealed,
  );
  await send(clients[0], "confirm_role");
  await clients[0].events.until(
    () => clients[0].events.state.game?.self.nightConfirmed,
  );
  await mf.unsafeEvictDurableObject("games-test", "TestedGameRoom", {
    name: `room:${seat.code}`,
    webSockets: "hibernate",
  });
  check(
    Object.keys((await inspect(seat.code)).gameState.nightConfirmed).length,
    1,
  );
  clients[0] = await connect(seat);
  check(clients[0].events.state.game.self.nightConfirmed, true);
  for (const client of clients.slice(1)) {
    await send(client, "peek_role");
    await client.events.until(
      () => client.events.state.game?.self.roleRevealed,
    );
    await send(client, "confirm_role");
  }
  for (const client of clients)
    await client.events.until(
      () => client.events.state.game?.phase === "discussion",
    );
  const stored = await inspect(seat.code);
  const percival = clients.find(
    (c) => c.events.state.game.self.role === "percival",
  );
  check(
    percival.events.state.game.self.knownCandidates,
    stored.gameState.participants
      .filter((p) =>
        ["merlin", "morgana"].includes(stored.gameState.roles[p.id]),
      )
      .map((p) => p.id),
  );
  check(percival.events.state.game.self.knownEvil, []);
  const leader = clients.find(
    (c) =>
      c.events.state.selfId === stored.players[stored.gameState.leaderIndex].id,
  );
  const beforeSpeech = await inspect(seat.code);
  const utterance = await send(clients[1], "say", {
    phraseId: "counterclaim",
    targetId: seat.playerId,
    role: "merlin",
    text: "forged",
    playerId: seat.playerId,
  });
  for (const client of clients)
    await client.events.until(() =>
      client.events.state.messages?.some(
        (message) => message.id === utterance.id,
      ),
    );
  const spoken = await inspect(seat.code);
  check(spoken.gameState, beforeSpeech.gameState);
  check(spoken.stage, beforeSpeech.stage);
  check(spoken.messages.at(-1).nickname, "Shared Name");
  check(spoken.messages.at(-1).params, { name: "Admin Host", role: "merlin" });
  check(spoken.messages.at(-1).text, undefined);
  const tooFast = await send(clients[1], "say", { phraseId: "pause" }, "error");
  check(
    clients[1].events.messages.find((message) => message.id === tooFast.id)
      .error,
    "CHAT_COOLDOWN",
  );
  const forgedTarget = await send(
    clients[2],
    "say",
    { phraseId: "suspicious", targetId: "unknown" },
    "error",
  );
  check(
    clients[2].events.messages.find((message) => message.id === forgedTarget.id)
      .error,
    "CHAT_TARGET",
  );
  clients[1].ws.send(JSON.stringify(utterance));
  await clients[1].events.until(
    (messages) =>
      messages.filter((message) => message.id === utterance.id).length === 2,
  );
  check((await inspect(seat.code)).messages.length, 1);
  await mf.unsafeEvictDurableObject("games-test", "TestedGameRoom", {
    name: `room:${seat.code}`,
    webSockets: "hibernate",
  });
  check((await inspect(seat.code)).messages, spoken.messages);
  const speechReconnect = await connect(seat);
  check(speechReconnect.events.state.messages, spoken.messages);
  check(
    speechReconnect.events.state.game.discussion,
    spoken.gameState.discussion,
  );
  check(
    await (
      await mf.dispatchFetch(`http://localhost/__test/alarm?code=${seat.code}`)
    ).json(),
    spoken.gameState.discussion.endsAt,
  );
  clients[0] = speechReconnect;
  const currentLeader = clients.find(
    (client) => client.events.state.selfId === leader.events.state.selfId,
  );
  await mf.dispatchFetch(
    `http://localhost/__test/discussion?code=${seat.code}`,
  );
  for (const client of clients)
    await client.events.until(() => client.events.state.game?.phase === "team");
  await send(currentLeader, "team", {
    team: stored.players.slice(0, 2).map((p) => p.id),
  });
  for (const client of clients)
    await client.events.until(() => client.events.state.game?.phase === "vote");
  check(currentLeader.events.state.game.self.voted, true);
  check(currentLeader.events.state.game.self.autoApproved, true);
  const partialVoter = clients.find(
    (client) => client !== currentLeader && client !== clients[0],
  );
  const partialVote = await send(partialVoter, "vote", { approve: false });
  const partial = await inspect(seat.code);
  check(Object.keys(partial.gameState.ballots).length, 2);
  check(partial.gameState.ballots[currentLeader.events.state.selfId], true);
  await mf.unsafeEvictDurableObject("games-test", "TestedGameRoom", {
    name: `room:${seat.code}`,
    webSockets: "hibernate",
  });
  check(Object.keys((await inspect(seat.code)).gameState.ballots).length, 2);
  partialVoter.ws.send(JSON.stringify(partialVote));
  await partialVoter.events.until(
    (messages) => messages.filter((m) => m.id === partialVote.id).length === 2,
  );
  check((await inspect(seat.code)).revision, partial.revision);
  const rejoined = await connect(seat);
  check(rejoined.events.state.selfId, seat.playerId);
  check(rejoined.events.state.game?.phase, "vote");
  const reused = await mf.dispatchFetch(
    `https://api.komori.cc/games/rooms/${seat.code}/socket`,
    {
      headers: {
        Origin: "https://komori.cc",
        Upgrade: "websocket",
        "Sec-WebSocket-Protocol": `games,ticket-${rejoined.ticket}`,
      },
    },
  );
  check(reused.status, 401);
  clients[0] = rejoined;
  for (let questIndex = 0; questIndex < 3; questIndex++) {
    if (questIndex > 0) {
      for (const client of clients)
        await client.events.until(
          () => client.events.state.game?.phase === "discussion",
        );
      const snapshot = await inspect(seat.code);
      const captain = clients.find(
        (c) =>
          c.events.state.selfId ===
          snapshot.players[snapshot.gameState.leaderIndex].id,
      );
      if (snapshot.gameState.discussion.mode === "fast") {
        const partner = clients.find((client) => client !== captain);
        await send(captain, "discussion_partner", {
          targetId: partner.events.state.selfId,
        });
        for (const client of clients)
          await client.events.until(
            () =>
              client.events.state.game.discussion?.partnerId ===
              partner.events.state.selfId,
          );
        const observer = clients.find(
          (client) => ![captain, partner].includes(client),
        );
        const forbidden = await send(
          observer,
          "say",
          { phraseId: "pause" },
          "error",
        );
        check(
          observer.events.messages.find(
            (message) => message.id === forbidden.id,
          ).error,
          "DISCUSSION_SPEAKER",
        );
        const countdown = (await inspect(seat.code)).gameState.discussion;
        await mf.unsafeEvictDurableObject("games-test", "TestedGameRoom", {
          name: `room:${seat.code}`,
          webSockets: "hibernate",
        });
        check((await inspect(seat.code)).gameState.discussion, countdown);
        check(
          await (
            await mf.dispatchFetch(
              `http://localhost/__test/alarm?code=${seat.code}`,
            )
          ).json(),
          countdown.endsAt,
        );
      }
      while ((await inspect(seat.code)).gameState.phase === "discussion")
        await mf.dispatchFetch(
          `http://localhost/__test/discussion?code=${seat.code}`,
        );
      for (const client of clients)
        await client.events.until(
          () => client.events.state.game?.phase === "team",
        );
      await send(captain, "team", {
        team: snapshot.players
          .slice(0, QUEST_TEAMS[5][questIndex])
          .map((p) => p.id),
      });
    }
    for (const client of clients)
      await client.events.until(
        () => client.events.state.game?.phase === "vote",
      );
    for (const client of clients.filter(
      (client) => !client.events.state.game.self.voted,
    )) {
      await send(client, "vote", { approve: true });
    }
    for (const client of clients)
      await client.events.until(
        () => client.events.state.game?.phase === "quest",
      );
    for (const client of clients.filter((c) =>
      c.events.state.game.team.includes(c.events.state.selfId),
    ))
      await send(client, "quest", { success: true });
  }
  for (const client of clients)
    await client.events.until(
      () => client.events.state.game?.phase === "evil_discussion",
    );
  const assassinClient = clients.find(
    (c) => c.events.state.game.self.role === "assassin",
  );
  const merlinClient = clients.find(
    (c) => c.events.state.game.self.role === "merlin",
  );
  check("revealedRoles" in assassinClient.events.state.game, false);
  const premature = await send(
    assassinClient,
    "assassinate",
    { targetId: merlinClient.events.state.selfId },
    "error",
  );
  check(
    assassinClient.events.messages.find(
      (message) => message.id === premature.id,
    ).error,
    "PHASE",
  );
  await send(assassinClient, "end_assassination_discussion");
  for (const client of clients)
    await client.events.until(
      () => client.events.state.game?.phase === "assassinate",
    );
  await send(assassinClient, "assassinate", {
    targetId: merlinClient.events.state.selfId,
  });
  for (const client of clients)
    await client.events.until(
      () => client.events.state.game?.phase === "finished",
    );
  check(rejoined.events.state.game.result.winner, "evil");
  check(Object.keys(rejoined.events.state.game.revealedRoles).length, 5);
  const completedRound = rejoined.events.state.round;
  await send(rejoined, "quick_start");
  for (const client of clients)
    await client.events.until(
      () => client.events.state.round === completedRound + 1,
    );
  check(rejoined.events.state.game.phase, "opening");
  check(rejoined.events.state.game.self.role, null);
  check(rejoined.events.state.game.history, []);
  check(rejoined.events.state.messages, []);
  check(rejoined.events.state.gameConfig, {
    specialRoles: ["percival", "morgana"],
  });
  check("revealedRoles" in rejoined.events.state.game, false);
  await send(rejoined, "quick_start");
  for (const client of clients)
    await client.events.until(
      () => client.events.state.round === completedRound + 2,
    );
  await mf.unsafeEvictDurableObject("games-test", "TestedGameRoom", {
    name: `room:${seat.code}`,
    webSockets: "hibernate",
  });
  const quickStored = await inspect(seat.code);
  check(quickStored.round, completedRound + 2);
  check(quickStored.gameState.phase, "opening");
  await mf.dispatchFetch(`http://localhost/__test/host?code=${seat.code}`);
  check((await inspect(seat.code)).hostId !== seat.playerId, true);
  await mf.dispatchFetch(`http://localhost/__test/expire?code=${seat.code}`);
  check(
    (await http(`/games/rooms/${seat.code}/connect`, { token: seat.token }))
      .status,
    404,
  );
  for (let i = 0; i < 5; i++)
    check(
      (
        await http("/games/rooms", {
          body: { gameType: "avalon", nickname: "Rate" },
          ip: "3.3.3.3",
        })
      ).status,
      201,
    );
  check(
    (
      await http("/games/rooms", {
        body: { gameType: "avalon", nickname: "Rate" },
        ip: "3.3.3.3",
      })
    ).status,
    429,
  );
  const fogSeat = await (
    await http("/games/rooms", {
      body: { gameType: "fogport", nickname: "FogHost" },
      ip: "8.8.8.8",
    })
  ).json();
  const fogGuest = await (
    await http(`/games/rooms/${fogSeat.code}/join`, {
      body: { gameType: "fogport", nickname: "FogGuest" },
      ip: "8.8.8.9",
    })
  ).json();
  const fogClients = [await connect(fogSeat), await connect(fogGuest)];
  check(fogClients[0].events.state.gameConfig, { mode: "full" });
  await send(fogClients[0], "configure", { config: { mode: "introductory" } });
  for (const client of fogClients)
    await client.events.until(
      () => client.events.state.gameConfig.mode === "introductory",
    );
  for (const client of fogClients) {
    await send(client, "ready", { ready: true });
    for (const peer of fogClients)
      await peer.events.until(
        () =>
          peer.events.state.players.find(
            (p) => p.id === client.events.state.selfId,
          ).ready,
      );
  }
  await mf.dispatchFetch(`http://localhost/__test/lobby?code=${fogSeat.code}`);
  for (const client of fogClients)
    await client.events.until(() => client.events.state.status === "playing");
  const fogActor = fogClients.find(
      (c) => c.events.state.selfId === c.events.state.game.actorId,
    ),
    fogOther = fogClients.find((c) => c !== fogActor);
  for (const client of fogClients) {
    check("deck" in client.events.state.game, false);
    check(
      client.events.state.game.players.every((p) => !("hiddenDiscard" in p)),
      true,
    );
    check(
      client.events.state.game.players
        .filter((p) => p.id !== client.events.state.selfId)
        .every((p) => !("hand" in p)),
      true,
    );
  }
  const denied = await send(fogOther, "fogport_pass", { card: "c0" }, "error");
  check(fogOther.events.messages.find((m) => m.id === denied.id).error, "TURN");
  const fogStage = fogActor.events.state.stage;
  const passed = await send(fogActor, "fogport_pass", {
    card: fogActor.events.state.game.players.find(
      (p) => p.id === fogActor.events.state.selfId,
    ).hand[0].id,
  });
  for (const client of fogClients)
    await client.events.until(() => client.events.state.stage === fogStage + 1);
  const fogStored = await inspect(fogSeat.code);
  fogActor.ws.send(JSON.stringify(passed));
  await fogActor.events.until(
    (ms) => ms.filter((m) => m.id === passed.id).length === 2,
  );
  check((await inspect(fogSeat.code)).revision, fogStored.revision);
  const expired = await send(
    fogOther,
    "fogport_pass",
    { stage: fogStage, card: "c0" },
    "error",
  );
  check(
    fogOther.events.messages.find((m) => m.id === expired.id).error,
    "STALE",
  );
  await mf.unsafeEvictDurableObject("games-test", "TestedGameRoom", {
    name: `room:${fogSeat.code}`,
    webSockets: "hibernate",
  });
  check((await inspect(fogSeat.code)).gameState, fogStored.gameState);
  const fogRecovered = await connect(fogSeat);
  check(fogRecovered.events.state.game, fogClients[0].events.state.game);
  await mf.dispatchFetch(
    `http://localhost/__test/fog-debt?code=${fogSeat.code}`,
  );
  for (const client of [fogRecovered, fogClients[1]])
    await client.events.until(
      () => client.events.state.game.phase === "liquidation",
    );
  const debtStored = await inspect(fogSeat.code);
  await mf.unsafeEvictDurableObject("games-test", "TestedGameRoom", {
    name: `room:${fogSeat.code}`,
    webSockets: "hibernate",
  });
  check((await inspect(fogSeat.code)).gameState, debtStored.gameState);
  const debtRecovered = await connect(fogSeat);
  check(debtRecovered.events.state.game.settlement, {
    playerId: fogSeat.playerId,
    debt: 7,
  });
  const forbiddenDebt = await send(
    fogClients[1],
    "fogport_liquidate",
    { building: "b1" },
    "error",
  );
  check(
    fogClients[1].events.messages.find((m) => m.id === forbiddenDebt.id).error,
    "TURN",
  );
  await send(debtRecovered, "fogport_liquidate", { building: "b1" });
  await debtRecovered.events.until(
    () => debtRecovered.events.state.game.phase === "turn",
  );
  check(debtRecovered.events.state.game.settlement, null);
  check(debtRecovered.events.state.game.buildings, []);
  fogRecovered.ws = debtRecovered.ws;
  fogRecovered.events = debtRecovered.events;
  await send(fogRecovered, "end");
  for (const client of [fogRecovered, fogClients[1]])
    await client.events.until(() => client.events.state.status === "finished");
  await send(fogRecovered, "quick_start");
  for (const client of [fogRecovered, fogClients[1]])
    await client.events.until(() => client.events.state.round === 2);
  check(fogRecovered.events.state.game.mode, "introductory");
  check(fogRecovered.events.state.game.buildings, []);
  await send(fogRecovered, "end");
  await fogRecovered.events.until(
    () => fogRecovered.events.state.status === "finished",
  );
  await send(fogRecovered, "restart");
  await fogRecovered.events.until(
    () => fogRecovered.events.state.status === "lobby",
  );
  check(
    fogRecovered.events.state.players.every((p) => !p.ready),
    true,
  );
  // 维护停用拦截：禁止创建/加入停用游戏房间，保留已入座玩家重连
  const siteConfigKv = await mf.getKVNamespace("SITE_CONFIG_KV");
  await siteConfigKv.put(
    "site-config:v1",
    JSON.stringify({
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      overrides: {
        modules: {
          avalon: { enabled: false, notice: "维护测试" },
        },
      },
    }),
  );
  const blockedAvalon = await http("/games/rooms", {
    body: { gameType: "avalon", nickname: "Blocked" },
    ip: "9.9.9.1",
  });
  check(blockedAvalon.status, 503);
  check(await blockedAvalon.json(), { error: "MODULE_DISABLED" });
  const blockedUserAvalon = await http("/games/rooms", {
    body: { gameType: "avalon", nickname: "RegularUser" },
    cookie: `__Host-mori-session=${"b".repeat(43)}`,
    ip: "9.9.9.5",
  });
  check(blockedUserAvalon.status, 503);
  check(await blockedUserAvalon.json(), { error: "MODULE_DISABLED" });
  const adminAvalon = await http("/games/rooms", {
    body: { gameType: "avalon", nickname: "AdminHost" },
    cookie: `__Host-mori-session=${"a".repeat(43)}`,
    ip: "9.9.9.6",
  });
  check(adminAvalon.status, 201);
  const adminAvalonSeat = await adminAvalon.json();
  const adminAvalonDup = await http(`/games/rooms/${adminAvalonSeat.code}/join`, {
    body: { gameType: "avalon" },
    cookie: `__Host-mori-session=${"a".repeat(43)}`,
    ip: "9.9.9.7",
  });
  check(adminAvalonDup.status, 409);
  check((await adminAvalonDup.json()).error, "ACCOUNT_ALREADY_IN_ROOM");
  const adminAvalonJoin = await http(`/games/rooms/${adminAvalonSeat.code}/join`, {
    body: { gameType: "avalon" },
    cookie: `__Host-mori-session=${"d".repeat(43)}`,
    ip: "9.9.9.7",
  });
  check(adminAvalonJoin.status, 201);
  const activeFog = await http("/games/rooms", {
    body: { gameType: "fogport", nickname: "ActiveFog" },
    ip: "9.9.9.2",
  });
  check(activeFog.status, 201);
  const activeFogSeat = await activeFog.json();
  await siteConfigKv.put(
    "site-config:v1",
    JSON.stringify({
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      overrides: {
        modules: {
          fogport: { enabled: false, notice: "雾港维护中" },
        },
      },
    }),
  );
  const blockedFogJoin = await http(`/games/rooms/${activeFogSeat.code}/join`, {
    body: { gameType: "fogport", nickname: "LateJoin" },
    ip: "9.9.9.3",
  });
  check(blockedFogJoin.status, 503);
  check(await blockedFogJoin.json(), { error: "MODULE_DISABLED" });
  const existingFogConnect = await http(
    `/games/rooms/${activeFogSeat.code}/connect`,
    { token: activeFogSeat.token, ip: "9.9.9.2" },
  );
  check(existingFogConnect.status, 200);
  await siteConfigKv.put(
    "site-config:v1",
    JSON.stringify({
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      overrides: {},
    }),
  );
  const restoredAvalon = await http("/games/rooms", {
    body: { gameType: "avalon", nickname: "Restored" },
    ip: "9.9.9.4",
  });
  check(restoredAvalon.status, 201);

  // 后台游戏房间运维：纯状态转换、隐私隔离（无底牌泄露）与实时 DO 索引/操作
  let adminUnitRoom = createRoom(
    "ADMINTST",
    "counter",
    { ...participants[0], ready: true, online: true },
    1000,
    resolveCounter,
  );
  adminUnitRoom.players.push({ ...participants[1], ready: true, online: true, seat: 1 });
  adminUnitRoom = applyRoomAction(
    adminUnitRoom,
    adminUnitRoom.hostId,
    cmd(adminUnitRoom, "start"),
    1200,
    undefined,
    resolveCounter,
  ).room;
  const inspectedUnit = adminRoomView(adminUnitRoom, 1300, resolveCounter);
  check("gameState" in inspectedUnit, false);
  check("tokenHash" in inspectedUnit.players[0], false);
  check(inspectedUnit.players.length, 2);
  check(roomSummary(adminUnitRoom).onlineCount, 2);
  assert.throws(
    () => applyAdminKick(adminUnitRoom, adminUnitRoom.players[1].id, 1300, resolveCounter),
    (error) => error.code === "PHASE",
  );
  checks++;
  const transferred = applyAdminTransferHost(adminUnitRoom, adminUnitRoom.players[1].id, 1350);
  check(transferred.room.hostId, adminUnitRoom.players[1].id);
  const endedUnit = applyAdminEndRound(transferred.room, 1400, resolveCounter);
  check(endedUnit.status, "finished");
  const resetUnit = applyAdminResetLobby(endedUnit, 1450);
  check(resetUnit.status, "lobby");
  check(resetUnit.players.every((p) => !p.ready), true);
  const kickedHost = applyAdminKick(resetUnit, resetUnit.hostId, 1500, resolveCounter);
  check(kickedHost.room.players.length, 1);
  check(kickedHost.room.hostId, adminUnitRoom.players[0].id);
  const kickedLast = applyAdminKick(kickedHost.room, kickedHost.room.hostId, 1550, resolveCounter);
  check(kickedLast.room, null);

  const restoredSeat = await restoredAvalon.json();
  const roomNs = await mf.getDurableObjectNamespace("GAME_ROOMS");
  const registryStub = roomNs.get(roomNs.idFromName("registry"));
  const indexedRooms = await registryStub.listRooms();
  check(
    indexedRooms.some((item) => item.code === restoredSeat.code && item.gameType === "avalon"),
    true,
  );
  const fogAdminRoom = await http("/games/rooms", {
    body: { gameType: "fogport", nickname: "FogAdminA" },
    ip: "9.9.9.8",
  }).then((res) => res.json());
  const fogAdminPeer = await http(`/games/rooms/${fogAdminRoom.code}/join`, {
    body: { gameType: "fogport", nickname: "FogAdminB" },
    ip: "9.9.9.9",
  }).then((res) => res.json());
  const fogStub = roomNs.get(roomNs.idFromName(`room:${fogAdminRoom.code}`));
  const inspectedFog = await fogStub.adminInspect();
  check(inspectedFog.code, fogAdminRoom.code);
  check(inspectedFog.players.length, 2);
  const hostSwitch = await fogStub.adminTransferHost(fogAdminPeer.playerId);
  check(hostSwitch.room.hostId, fogAdminPeer.playerId);
  const kickPeer = await fogStub.adminKick(fogAdminPeer.playerId);
  check(kickPeer.dissolved, false);
  check(kickPeer.room.hostId, fogAdminRoom.playerId);
  const dissolveOutcome = await fogStub.adminDissolve();
  check(dissolveOutcome.dissolved, true);
  check(await fogStub.adminInspect(), null);
  const afterDissolveList = await registryStub.listRooms();
  check(
    afterDissolveList.some((item) => item.code === fogAdminRoom.code),
    false,
  );
  console.log(`检查通过：多人对局、房间连接与数据保存，共 ${checks} 项。`);
} finally {
  for (const ws of sockets) {
    try {
      ws.close(1000);
    } catch {
      /* Already closed. */
    }
  }
  await mf.dispose();
}
await import("./game-room-client.mjs");
