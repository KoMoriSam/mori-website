import auth from "../auth/index.js";
import { hash, randomToken } from "../auth/crypto.js";
import { COOKIE, json, opaque, readCookie, redirect, returnPath, sessionCookie } from "../auth/http.js";
import { findSession, issueGrant, resolveUserRole } from "../auth/session.js";
import { createUserWithUid, ensureOwnerUid, ensurePrimaryOwnerClaimed } from "../auth/uid.js";
import { DEFAULT_USER_ROLES, STORED_USER_ROLES, hasCapability } from "../../shared/roles.js";
import { OWNER_UID, resolveDisplayName } from "../../shared/users.js";

export { SiteAuth, CommentAuth, AdminAuth } from "../auth/index.js";

const PRESET_ACCOUNTS = [
  { fixture: "admin", name: "Local admin", role: "owner" },
  { fixture: "staff", name: "Local staff", role: "admin" },
  { fixture: "reader", name: "Local reader", role: "member" },
  { fixture: "restricted", name: "Local restricted", role: "user" },
];
const FIXED_ACCOUNTS = new Set([...PRESET_ACCOUNTS.map((item) => item.fixture), "expired", "revoked"]);
const CUSTOM_FIXTURE_RE = /^guest-[a-z0-9]{1,12}$/;
const SLUG_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

function randomSlug(length = 6) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (value) => SLUG_ALPHABET[value % SLUG_ALPHABET.length]).join("");
}

async function readDefaultRole(db) {
  const setting = await db.prepare("SELECT value FROM auth_settings WHERE key = 'default_user_role'").first();
  return DEFAULT_USER_ROLES.includes(setting?.value) ? setting.value : "member";
}

function serializeAccount(env, fixture, row, preset) {
  const id = `local-${fixture}`;
  return {
    fixture,
    id,
    uid: row.uid ?? null,
    login: row.login || id,
    username: row.username || null,
    nickname: row.nickname || null,
    name: resolveDisplayName(row),
    role: resolveUserRole(env, row.providerUserId || id, row.storedRole, row.canReadNovel),
    status: row.status === "disabled" ? "disabled" : "active",
    preset,
    createdAt: row.createdAt ?? 0,
  };
}

async function listAccounts(env) {
  const db = env.AUTH_DB;
  await ensurePrimaryOwnerClaimed(env);
  const [defaultRole, rowsResult] = await Promise.all([
    readDefaultRole(db),
    db.prepare(`
      SELECT u.id, u.uid, u.name, u.nickname, u.username, u.status, u.role AS storedRole,
        u.can_read_novel AS canReadNovel, u.created_at AS createdAt,
        i.login, i.provider_user_id AS providerUserId
      FROM users u
      LEFT JOIN identities i ON i.user_id = u.id AND i.provider = 'github'
      WHERE u.id LIKE 'local-%' AND u.id NOT IN ('local-expired', 'local-revoked')
      ORDER BY u.created_at DESC, u.id DESC
    `).all(),
  ]);
  const byId = new Map(rowsResult.results.map((row) => [row.id, row]));
  const presets = PRESET_ACCOUNTS.map((preset) => {
    const id = `local-${preset.fixture}`;
    const row = byId.get(id);
    if (row) return serializeAccount(env, preset.fixture, row, true);
    return {
      fixture: preset.fixture,
      id,
      uid: preset.fixture === "admin" ? OWNER_UID : null,
      login: id,
      username: null,
      nickname: null,
      name: preset.name,
      role: preset.role,
      status: "active",
      preset: true,
      createdAt: 0,
    };
  });
  const custom = [];
  for (const row of rowsResult.results) {
    const fixture = row.id.slice("local-".length);
    if (!CUSTOM_FIXTURE_RE.test(fixture)) continue;
    custom.push(serializeAccount(env, fixture, row, false));
  }
  return json({ defaultRole, presets, custom });
}

async function createAccount(request, env) {
  if (request.headers.get("Origin") !== env.MORI_SITE_ORIGIN) return json({ error: "INVALID_ORIGIN" }, 403);
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "INVALID_BODY" }, 400);
  }
  if (!body || typeof body !== "object") return json({ error: "INVALID_BODY" }, 400);
  const rawName = body.name === undefined ? "" : body.name;
  if (typeof rawName !== "string") return json({ error: "INVALID_NAME" }, 400);
  const requestedRole = body.role === undefined || body.role === "" ? "default" : body.role;
  if (requestedRole !== "default" && !STORED_USER_ROLES.includes(requestedRole)) {
    return json({ error: "INVALID_ROLE" }, 400);
  }
  const db = env.AUTH_DB;
  const defaultRole = await readDefaultRole(db);
  const storedRole = requestedRole === "default" ? defaultRole : requestedRole;
  const canReadNovel = hasCapability(storedRole, "novel.read") ? 1 : 0;
  const now = Date.now();
  const customName = rawName.trim().slice(0, 40);

  for (let attempt = 0; attempt < 5; attempt++) {
    const fixture = `guest-${randomSlug(6)}`;
    const id = `local-${fixture}`;
    const name = customName || `Local ${fixture}`;
    const created = await createUserWithUid(env, {
      id,
      name,
      avatarUrl: "",
      role: storedRole,
      canReadNovel,
      provider: "github",
      providerUserId: id,
      login: id,
      now,
    });
    if (created.created) {
      return json({
        account: {
          fixture,
          id,
          uid: created.uid,
          login: id,
          username: null,
          nickname: null,
          name,
          role: storedRole,
          status: "active",
          preset: false,
          createdAt: now,
        },
        defaultRole,
      }, 201);
    }
  }
  return json({ error: "CREATE_FAILED" }, 500);
}

async function deleteAccount(request, env, fixture) {
  if (request.headers.get("Origin") !== env.MORI_SITE_ORIGIN) return json({ error: "INVALID_ORIGIN" }, 403);
  if (!CUSTOM_FIXTURE_RE.test(fixture)) return json({ error: "INVALID_ACCOUNT" }, 400);
  const id = `local-${fixture}`;
  const [siteSession, centerSession] = await Promise.all([
    findSession(env, readCookie(request, COOKIE.site), "website"),
    findSession(env, readCookie(request, COOKIE.center), "auth"),
  ]);
  if (siteSession?.id === id || centerSession?.id === id) {
    return json({ error: "CANNOT_DELETE_CURRENT" }, 409);
  }
  const db = env.AUTH_DB;
  const results = await db.batch([
    db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id),
    db.prepare("DELETE FROM oauth_credentials WHERE user_id = ?").bind(id),
    db.prepare("DELETE FROM comment_requests WHERE user_id = ?").bind(id),
    db.prepare("DELETE FROM identities WHERE user_id = ?").bind(id),
    db.prepare("DELETE FROM users WHERE id = ?").bind(id),
  ]);
  if (!results[4].meta?.changes) return json({ error: "NOT_FOUND" }, 404);
  return json({ ok: true });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.origin !== env.MORI_SITE_ORIGIN || url.hostname !== "localhost" || url.protocol !== "http:") {
      return json({}, 404);
    }
    if (request.headers.get("Sec-Fetch-Site") === "cross-site") return json({}, 403);

    if (url.pathname === "/accounts") {
      if (request.method === "GET") return listAccounts(env);
      if (request.method === "POST") return createAccount(request, env);
      return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    }
    if (url.pathname.startsWith("/accounts/")) {
      if (request.method !== "DELETE") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
      let fixture;
      try {
        fixture = decodeURIComponent(url.pathname.slice("/accounts/".length));
      } catch {
        return json({ error: "INVALID_ACCOUNT" }, 400);
      }
      return deleteAccount(request, env, fixture);
    }

    if (request.method !== "GET") return json({}, 404);
    if (url.pathname === "/logout") return auth.fetch(request, env);
    if (url.pathname !== "/login/github") return json({}, 404);
    const account = url.searchParams.get("fixture") || "reader";
    const challenge = url.searchParams.get("challenge");
    const isDynamicGuest = CUSTOM_FIXTURE_RE.test(account);
    if ((!FIXED_ACCOUNTS.has(account) && !isDynamicGuest) || !opaque(challenge))
      return json({ error: "INVALID_LOGIN" }, 400);
    const now = Date.now();
    const token = randomToken();
    const family = crypto.randomUUID();
    const id = `local-${account}`;
    const db = env.AUTH_DB;
    const invalid = account === "expired" || account === "revoked";
    const initialRole = isDynamicGuest
      ? await readDefaultRole(db)
      : account === "staff" ? "admin" : account === "restricted" ? "user" : "member";
    const canReadNovel = hasCapability(initialRole, "novel.read") ? 1 : 0;
    const { created } = await createUserWithUid(env, {
      id,
      name: `Local ${account}`,
      avatarUrl: "",
      role: initialRole,
      canReadNovel,
      provider: "github",
      providerUserId: id,
      login: `local-${account}`,
      now,
    });
    if (!created) await ensureOwnerUid(env, id, id);
    await db.batch([
      db.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").bind(now, id),
      db.prepare("INSERT INTO sessions (hash, user_id, family, audience, device, created_at, expires_at, revoked_at) SELECT ?, id, ?, ?, 'local', ?, ?, ? FROM users WHERE id = ? AND status = 'active'")
        .bind(await hash(token), family, invalid ? "website" : "auth", now,
          now + (account === "expired" ? -1 : 3600_000), account === "revoked" ? now : null, id),
    ]);
    const target = returnPath(url.searchParams.get("return"));
    if (invalid)
      return redirect(new URL(target, url.origin).href, [
        sessionCookie(COOKIE.flow), sessionCookie(COOKIE.site, token, 3600),
      ]);
    const grant = await issueGrant(env, family, randomToken(), challenge, target);
    return redirect(`${url.origin}/auth/complete?grant=${grant}`, [sessionCookie(COOKIE.center, token, 3600)]);
  },
};
