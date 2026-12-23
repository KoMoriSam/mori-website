import { isOriginAllowed } from '../../lib/cors.js';
import { readJsonObject } from '../../lib/http.js';
import { COOKIE, readCookie } from '../../lib/auth-http.js';
import { getModuleConfig } from '../site/site-config.js';
import { ensure, randomInt } from './utils.js';
import { getGame } from './registry.js';
import { hashToken } from './room.js';

async function verifySiteSession(request, env) {
  const token = readCookie(request, COOKIE.site);
  if (!token || !env.MORI_AUTH?.verify) return null;
  return await env.MORI_AUTH.verify(token, { allowTempDisabled: true });
}

function ensureAccountAllowed(session, profileInput) {
  if (session?.restriction && profileInput?.profileSource === "account") {
    throw Object.assign(new Error("ACCOUNT_DISABLED"), {
      status: 403,
      code: "ACCOUNT_DISABLED",
      restriction: session.restriction,
    });
  }
}

function toVerifiedAccount(session) {
  if (!session?.profile?.id || session.restriction) return null;
  return {
    userId: session.profile.id,
    uid: session.profile.uid ?? null,
    username: session.profile.username ?? null,
    nickname:
      session.profile.name ||
      session.profile.nickname ||
      session.profile.username ||
      "",
    avatarUrl: session.profile.avatarUrl ?? null,
  };
}

async function ensureModuleAllowed(env, gameType, sessionPromise) {
  const moduleConfig = await getModuleConfig(env, gameType);
  if (moduleConfig.enabled) return;
  const session = await sessionPromise;
  ensure(session?.isAdmin, 'MODULE_DISABLED', 503);
}

const PREFIX = '/games/rooms';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEFAULT_ORIGINS = 'https://komori.cc,https://www.komori.cc,http://localhost:5173,http://127.0.0.1:5173';
const readBody = (request) =>
  readJsonObject(request, {
    maxBytes: 2048,
    requireJsonContentType: true,
    unsupportedMediaCode: 'INVALID',
    tooLargeCode: 'INVALID',
    invalidCode: 'INVALID',
  });
export async function handleGames(request, env) {
  const origin = request.headers.get('Origin') || '';
  const configured = env.GAMES_ALLOWED_ORIGINS || (env.ALLOWED_ORIGIN && env.ALLOWED_ORIGIN !== '*' ? env.ALLOWED_ORIGIN : DEFAULT_ORIGINS);
  const allowed = isOriginAllowed(request, configured, { allowWildcard: false });
  const headers = {
    'Cache-Control': 'no-store', 'Vary': 'Origin',
    ...(allowed ? { 'Access-Control-Allow-Origin': origin } : {}),
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '600',
  };
  const json = (data, status = 200) => Response.json(data, { status, headers });
  try {
    ensure(allowed, 'ORIGIN', 403);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    ensure(env.GAME_ROOMS, 'UNAVAILABLE', 503);
    const path = new URL(request.url).pathname.replace(/\/+$/, '');
    const suffix = path.slice(PREFIX.length);
    const match = suffix.match(/^\/([A-HJ-NP-Z2-9]{8})\/(join|connect|profile|socket)$/);
    ensure(suffix === '' || match, 'NOT_FOUND', 404);
    const operation = match?.[2] || 'create';
    ensure(request.method === (operation === 'socket' ? 'GET' : 'POST'), 'INVALID', 405);
    const ip = await hashToken(request.headers.get('CF-Connecting-IP') || 'local');
    const limiter = env.GAME_ROOMS.getByName(`limit:${ip}`);
    ensure(await limiter.takeRateLimit(operation, { create: 5, join: 20, connect: 120, profile: 30, socket: 120 }[operation]), 'RATE_LIMIT', 429);
    if (operation === 'create') {
      const body = await readBody(request);
      getGame(body?.gameType);
      const sessionPromise = verifySiteSession(request, env);
      await ensureModuleAllowed(env, body.gameType, sessionPromise);
      const session = await sessionPromise;
      ensureAccountAllowed(session, body?.profile);
      const account = toVerifiedAccount(session);
      for (let attempt = 0; attempt < 3; attempt++) {
        const code = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
        try { return json(await env.GAME_ROOMS.getByName(`room:${code}`).create(code, body.gameType, body?.profile, account), 201); }
        catch (error) { if (error?.message !== 'CONFLICT' || attempt === 2) throw error; }
      }
    }
    const code = match[1];
    const room = env.GAME_ROOMS.getByName(`room:${code}`);
    if (operation === 'socket') return await room.fetch(request);
    if (operation === 'join') {
      const body = await readBody(request);
      const sessionPromise = verifySiteSession(request, env);
      if (body?.gameType) await ensureModuleAllowed(env, body.gameType, sessionPromise);
      const session = await sessionPromise;
      ensureAccountAllowed(session, body?.profile);
      const account = toVerifiedAccount(session);
      return json(await room.join(body?.gameType, body?.profile, account), 201);
    }
    const token = request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    ensure(token, 'UNAUTHORIZED', 401);
    if (operation === 'profile') {
      const body = await readBody(request);
      const session = await verifySiteSession(request, env);
      ensureAccountAllowed(session, body?.profile);
      const account = toVerifiedAccount(session);
      return json(await room.updateProfile(token, body?.profile, account));
    }
    return json(await room.ticket(token));
  } catch (error) {
    // RPC preserves message, but does not preserve a custom Error prototype/status.
    const code = error?.code || error?.message;
    const known = ['INVALID', 'PROFILE', 'PHASE', 'STALE', 'LOGIN_REQUIRED', 'ACCOUNT_DISABLED', 'ACCOUNT_ALREADY_IN_ROOM', 'NICKNAME', 'NICKNAME_TAKEN', 'NOT_FOUND', 'EXPIRED', 'UNAUTHORIZED', 'ORIGIN', 'UNAVAILABLE', 'MODULE_DISABLED', 'RATE_LIMIT', 'ROOM_LOCKED', 'ROOM_FULL', 'CONFLICT', 'GAME_TYPE', 'GAME_MISMATCH'];
    const status = error?.status || ({ NOT_FOUND: 404, EXPIRED: 410, UNAUTHORIZED: 401, LOGIN_REQUIRED: 401, ACCOUNT_DISABLED: 403, ORIGIN: 403, UNAVAILABLE: 503, MODULE_DISABLED: 503, RATE_LIMIT: 429, ROOM_LOCKED: 409, ROOM_FULL: 409, CONFLICT: 409, GAME_MISMATCH: 409, ACCOUNT_ALREADY_IN_ROOM: 409, STALE: 409 }[code] ?? 400);
    return json(
      { error: known.includes(code) ? code : 'SERVER', ...(error?.restriction && error.restriction) },
      known.includes(code) ? status : 500,
    );
  }
}
