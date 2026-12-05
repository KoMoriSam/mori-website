import { testAuthPrefix, testCallback, testOrigin } from "../../shared/test-preview.js";
import { hasCapability } from "../../shared/roles.js";
import { WorkerEntrypoint } from "cloudflare:workers";
import { normalizeGithubImageUrl } from "../lib/http.js";
import { AUTH, SITE, COOKIE, json, opaque, readCookie, redirect, returnPath, sessionCookie } from "./http.js";
import { credentials, exchange, githubClient, userGraphql } from "./github.js";
import { hash, randomToken } from "./crypto.js";
import { findSession, issueGrant, profile, redeemGrant, revokeFamily, SESSION_SECONDS } from "./session.js";

import { deleteAccount, handleAccount, resetUserAvatar, setUserAvatar, syncGithubAvatar } from "./account.js";
import { handleAdminUsers } from "./admin.js";
import { pruneAuditStatements, recordAuditEntry } from "./audit.js";
import { createUserWithUid, ensureOwnerUid } from "./uid.js";

async function cleanupExpiredAuth(db, now = Date.now()) {
  const results = await db.batch([
    db.prepare("DELETE FROM sessions WHERE expires_at <= ? RETURNING hash").bind(now),
    db.prepare("DELETE FROM oauth_transactions WHERE expires_at <= ? RETURNING state_hash").bind(now),
    db.prepare("DELETE FROM login_grants WHERE expires_at <= ? RETURNING hash").bind(now),
    db.prepare("DELETE FROM comment_requests WHERE created_at <= ? RETURNING id").bind(now - 86400_000),
    db.prepare("DELETE FROM comment_locks WHERE expires_at <= ? RETURNING target").bind(now),
    ...pruneAuditStatements(db, now),
  ]);
  return {
    sessions: results[0].results.length,
    transactions: results[1].results.length,
    grants: results[2].results.length,
    requests: results[3].results.length,
    locks: results[4].results.length,
  };
}

const transactionSeconds = 600;
const testPaths = new Map([
  [testAuthPrefix + "/start", "/login/github"],
  [testCallback, "/callback/github"],
  [testAuthPrefix + "/logout", "/logout"],
]);
const siteOrigin = (env) => env.MORI_SITE_ORIGIN || SITE;
const authOrigin = (env) => env.MORI_AUTH_ORIGIN || AUTH;
const callback = (env) => authOrigin(env) + (authOrigin(env) === testOrigin ? testCallback : "/callback/github");
const browserHash = (env, browser) => hash(authOrigin(env) === testOrigin ? testOrigin + ":" + browser : browser);
const grantRedirect = (env, grant, cookies) =>
  redirect(`${siteOrigin(env)}/auth/complete?grant=${grant}`, cookies);

function loginFailure(env, path, stage, requestId) {
  console.warn(JSON.stringify({ event: "mori_auth_failed", stage, requestId }));
  const target = new URL(returnPath(path), siteOrigin(env));
  target.searchParams.set("auth_error", stage);
  target.searchParams.set("auth_request", requestId);
  return redirect(target.href, [sessionCookie(COOKIE.oauth)]);
}

async function login(request, env, url) {
  if (env.AUTH_START_LIMIT && !(await env.AUTH_START_LIMIT.limit({ key: request.headers.get("CF-Connecting-IP") || "unknown" })).success) {
    return json({ error: "AUTH_RATE_LIMITED" }, 429, { "Retry-After": "60" });
  }
  const challenge = url.searchParams.get("challenge");
  if (!opaque(challenge)) return json({ error: "INVALID_LOGIN" }, 400);
  const target = returnPath(url.searchParams.get("return"));
  const reauthorize = url.searchParams.get("reauthorize") === "1";
  const switchAccount = url.searchParams.get("switch") === "1";
  const central = await findSession(env, readCookie(request, COOKIE.center), "auth");
  if (central && !reauthorize && !switchAccount) {
    return grantRedirect(env, await issueGrant(env, central.family, randomToken(), challenge, target));
  }
  if (!env.GITHUB_CLIENT_ID) throw new Error("OAuth initialization failed");
  const state = randomToken();
  const verifier = randomToken();
  const browser = randomToken();
  await env.AUTH_DB.prepare(`
    INSERT INTO oauth_transactions
      (state_hash, browser_hash, website_challenge, return_to, verifier, audience, expires_at)
    VALUES (?, ?, ?, ?, ?, 'website', ?)
  `).bind(await hash(state), await browserHash(env, browser), challenge, target, verifier,
    Date.now() + transactionSeconds * 1000).run();

  const authorize = new URL("https://github.com/login/oauth/authorize");
  const params = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID,
    redirect_uri: callback(env),
    state,
    code_challenge: await hash(verifier),
    code_challenge_method: "S256",
  });
  if (reauthorize && !switchAccount) {
    if (central?.login) params.set("login", central.login);
  } else {
    params.set("prompt", "select_account");
  }
  authorize.search = params;
  return redirect(authorize.href, [sessionCookie(COOKIE.oauth, browser, transactionSeconds)]);
}

async function complete(request, env, url, requestId) {
  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");
  const browser = readCookie(request, COOKIE.oauth);
  if (!opaque(state) || !browser) return loginFailure(env, "/", "state", requestId);
  const db = env.AUTH_DB;
  const stateHash = await hash(state);
  const transaction = await db.prepare(`
    DELETE FROM oauth_transactions WHERE state_hash = ? AND browser_hash = ?
      AND audience = 'website' AND expires_at > ?
    RETURNING verifier, website_challenge, return_to
  `).bind(stateHash, await browserHash(env, browser), Date.now()).first();
  if (!transaction) return loginFailure(env, "/", "state", requestId);
  const fail = (stage) => loginFailure(env, transaction.return_to, stage, requestId);
  if (url.searchParams.get("error") === "access_denied") return fail("denied");
  if (!code || code.length > 256 || url.searchParams.has("error")) return fail("exchange");

  let stage = "exchange";
  try {
    const access = await exchange(env, { code, redirect_uri: callback(env), code_verifier: transaction.verifier });
    stage = "profile";
    const { data: user } = await githubClient(access.access_token).rest("/user");
    if (!Number.isSafeInteger(user.id) || !user.login) return fail(stage);
    const userId = crypto.randomUUID();
    const name = String(user.name || user.login).slice(0, 160);
    const avatarUrl = normalizeGithubImageUrl(user.avatar_url);
    if (!avatarUrl) return fail(stage);
    const now = Date.now();
    const identityId = String(user.id);
    stage = "database";
    const { userId: id, created } = await createUserWithUid(env, {
      id: userId,
      name,
      avatarUrl,
      provider: "github",
      providerUserId: identityId,
      login: user.login,
      now,
    });
    if (!created) await ensureOwnerUid(env, id, identityId);
    if (env.MORI_ENV === "test") {
      const allowed = (env.MORI_TEST_READER_IDS || "").split(",").includes(identityId);
      await db.prepare("UPDATE users SET role = ?, can_read_novel = ? WHERE id = ? AND role != 'admin'")
        .bind(allowed ? "member" : "user", Number(allowed), id).run();
    }
    stage = "session";
    const encrypted = await credentials(env, id, access);
    const token = randomToken();
    const family = crypto.randomUUID();
    const old = await findSession(env, readCookie(request, COOKIE.center), "auth");
    const [, , session] = await db.batch([
      db.prepare(`
        UPDATE users
        SET name = ?,
            oauth_avatar_url = ?,
            avatar_url = CASE WHEN avatar_source = 'oauth' THEN ? ELSE avatar_url END,
            last_login_at = ?,
            updated_at = CASE WHEN updated_at = 0 THEN created_at ELSE updated_at END
        WHERE id = ?
      `).bind(name, avatarUrl, avatarUrl, now, id),
      db.prepare("UPDATE identities SET login = ? WHERE provider = 'github' AND user_id = ?").bind(user.login, id),
      db.prepare(`
        INSERT INTO sessions (hash, user_id, family, audience, device, created_at, expires_at)
        SELECT ?, id, ?, 'auth', ?, ?, ? FROM users WHERE id = ? AND status = 'active'
        RETURNING hash
      `).bind(await hash(token), family, request.headers.get("User-Agent")?.slice(0, 200) || "",
        now, now + SESSION_SECONDS * 1000, id),
      db.prepare(`
        INSERT INTO oauth_credentials (user_id, provider, encrypted, access_expires, refresh_expires, generation)
        SELECT id, 'github', ?, ?, ?, ? FROM users WHERE id = ? AND status = 'active'
        ON CONFLICT (user_id, provider) DO UPDATE SET encrypted = excluded.encrypted,
          access_expires = excluded.access_expires, refresh_expires = excluded.refresh_expires,
          generation = excluded.generation, refresh_lock_until = 0
      `).bind(...encrypted, id),
    ]);
    if (!session.results.length) return fail(stage);
    await revokeFamily(env, old);
    const grant = await issueGrant(env, family, stateHash, transaction.website_challenge, transaction.return_to);
    return grantRedirect(env, grant, [
      sessionCookie(COOKIE.center, token, SESSION_SECONDS), sessionCookie(COOKIE.oauth),
    ]);
  } catch (error) {
    console.error(JSON.stringify({
      event: "mori_auth_complete_failed",
      stage,
      requestId,
      error: String(error?.message || error),
    }));
    return fail(stage);
  }
}

export class SiteAuth extends WorkerEntrypoint {
  async verify(token) {
    const session = await findSession(this.env, token);
    return session && {
      profile: profile(session),
      role: session.role,
      capabilities: session.capabilities,
      canReadNovel: Boolean(session.canReadNovel),
      isAdmin: session.isAdmin,
      isOwner: session.isOwner,
    };
  }

  redeem(grant, browser, device, previous) {
    return redeemGrant(this.env, grant, browser, device, previous);
  }

  async logout(token) {
    if (!opaque(token)) return;
    const session = await this.env.AUTH_DB.prepare(
      "SELECT family FROM sessions WHERE hash = ? AND audience = 'website'",
    ).bind(await hash(token)).first();
    await revokeFamily(this.env, session);
  }

  account(request, token, input) {
    return handleAccount(this.env, request, token, input);
  }

  setAvatar(token, url) {
    return setUserAvatar(this.env, token, url);
  }

  resetAvatar(token) {
    return resetUserAvatar(this.env, token);
  }

  syncGithubAvatar(token) {
    return syncGithubAvatar(this.env, token);
  }

  deleteAccount(token, input) {
    return deleteAccount(this.env, token, input);
  }
}

export class AdminAuth extends WorkerEntrypoint {
  handle(request, token, input) {
    return handleAdminUsers(this.env, request, token, input);
  }

  async recordAudit(token, entry) {
    const operator = await findSession(this.env, token);
    if (!operator?.isAdmin) return false;
    await recordAuditEntry(this.env, operator, entry);
    return true;
  }

  async health(token) {
    const operator = await findSession(this.env, token);
    if (!operator || !hasCapability(operator.role, "admin.system")) return null;
    const now = Date.now();
    const db = this.env.AUTH_DB;
    const [row] = (await db.batch([
      db.prepare(`SELECT
        (SELECT count(*) FROM users) AS users,
        (SELECT count(*) FROM sessions WHERE audience = 'website' AND revoked_at IS NULL AND expires_at > ?) AS activeSessions,
        (SELECT count(*) FROM sessions WHERE expires_at <= ?) AS expiredSessions,
        (SELECT count(*) FROM login_grants WHERE expires_at <= ?) AS expiredGrants,
        (SELECT count(*) FROM comment_locks WHERE expires_at <= ?) AS expiredLocks,
        (SELECT count(*) FROM admin_audit_logs) AS auditLogs
      `).bind(now, now, now, now),
    ]))[0].results;
    return { ok: true, ...row };
  }

  async cleanup(token) {
    const operator = await findSession(this.env, token);
    if (!operator || !hasCapability(operator.role, "admin.system")) return null;
    const cleaned = await cleanupExpiredAuth(this.env.AUTH_DB);
    await recordAuditEntry(this.env, operator, {
      action: "cleanup-auth", resource: "system",
      summary: `sessions=${cleaned.sessions}, grants=${cleaned.grants}, locks=${cleaned.locks}`,
    });
    return cleaned;
  }
}

export class CommentAuth extends WorkerEntrypoint {
  async user(token) {
    const session = await findSession(this.env, token);
    return session && { ...profile(session), role: session.role, isAdmin: session.isAdmin };
  }

  async graphql(token, query, variables) {
    const session = await findSession(this.env, token);
    if (!session) return { status: 401 };
    return userGraphql(this.env, session.id, query, variables);
  }

  async claim(token, requestId, target, owner) {
    const session = await findSession(this.env, token);
    if (!session) return 401;
    const db = this.env.AUTH_DB;
    const now = Date.now();
    const lock = await db.prepare(`
      INSERT INTO comment_locks (target, owner, expires_at) VALUES (?, ?, ?)
      ON CONFLICT (target) DO UPDATE SET owner = excluded.owner, expires_at = excluded.expires_at
        WHERE comment_locks.expires_at <= ?
      RETURNING owner
    `).bind(target, owner, now + 180_000, now).first();
    if (!lock) return 429;
    const claimed = await db.prepare(`
      INSERT INTO comment_requests (user_id, id, created_at)
      SELECT ?, ?, ? WHERE (
        SELECT count(*) FROM comment_requests WHERE user_id = ? AND created_at > ?
      ) < 12
      ON CONFLICT DO NOTHING RETURNING id
    `).bind(session.id, requestId, now, session.id, now - 60_000).first();
    if (claimed) return 200;
    await this.release(target, owner);
    const prior = await db.prepare("SELECT id FROM comment_requests WHERE user_id = ? AND id = ?")
      .bind(session.id, requestId).first();
    return prior ? 409 : 429;
  }

  async release(target, owner) {
    await this.env.AUTH_DB.prepare("DELETE FROM comment_locks WHERE target = ? AND owner = ?").bind(target, owner).run();
  }

  async discussion(target) {
    const link = await this.env.AUTH_DB.prepare("SELECT discussion_id FROM discussion_links WHERE target = ?").bind(target).first();
    return link?.discussion_id || null;
  }

  async remember(target, id) {
    await this.env.AUTH_DB.prepare(`
      INSERT INTO discussion_links (target, discussion_id) VALUES (?, ?)
      ON CONFLICT (target) DO UPDATE SET discussion_id = excluded.discussion_id
    `).bind(target, id).run();
  }

  async resolveAuthors(actors = []) {
    if (!Array.isArray(actors) || !actors.length) return {};
    const ids = new Set();
    const logins = new Set();
    for (const actor of actors) {
      if (!actor || typeof actor !== "object") continue;
      if (actor.providerUserId != null) {
        const id = String(actor.providerUserId).trim();
        if (id && id.length <= 64) ids.add(id);
      }
      if (typeof actor.login === "string") {
        const login = actor.login.trim().toLowerCase();
        if (login && login.length <= 100) logins.add(login);
      }
      if (ids.size >= 100 && logins.size >= 100) break;
    }
    const idList = [...ids].slice(0, 100);
    const loginList = [...logins].slice(0, 100);
    if (!idList.length && !loginList.length) return {};

    const conditions = [];
    const params = [];
    if (idList.length) {
      conditions.push(`i.provider_user_id IN (${idList.map(() => "?").join(", ")})`);
      params.push(...idList);
    }
    if (loginList.length) {
      conditions.push(`LOWER(i.login) IN (${loginList.map(() => "?").join(", ")})`);
      params.push(...loginList);
    }

    const { results } = await this.env.AUTH_DB.prepare(`
      SELECT i.provider_user_id AS providerUserId,
             i.login AS githubLogin,
             u.nickname,
             u.username,
             u.avatar_url AS avatarUrl
      FROM identities i
      JOIN users u ON u.id = i.user_id
      WHERE i.provider = 'github' AND (${conditions.join(" OR ")})
    `).bind(...params).all();

    const resolved = {};
    for (const row of results || []) {
      const displayName = (row.nickname || "").trim() || (row.username || "").trim() || "";
      const avatarUrl = (row.avatarUrl || "").trim();
      const entry = { displayName, avatarUrl };
      if (row.providerUserId) resolved[`id:${row.providerUserId}`] = entry;
      if (row.githubLogin) resolved[`login:${row.githubLogin.toLowerCase()}`] = entry;
    }
    return resolved;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const requestId = crypto.randomUUID();
    let path = url.pathname;
    if (env.MORI_ENV === "test" && url.origin === testOrigin) {
      path = testPaths.get(path);
      env = { ...env, MORI_SITE_ORIGIN: testOrigin, MORI_AUTH_ORIGIN: testOrigin };
    }
    if (url.origin !== authOrigin(env) || request.method !== "GET") return json({ error: "NOT_FOUND" }, 404);
    try {
      if (path === "/login/github") return await login(request, env, url);
      if (path === "/callback/github") return await complete(request, env, url, requestId);
      if (path === "/logout") {
        const current = await findSession(env, readCookie(request, COOKIE.center), "auth");
        return redirect(new URL(returnPath(url.searchParams.get("return")), siteOrigin(env)).href, current ? [] : [sessionCookie(COOKIE.center)]);
      }
      if (path === "/") return redirect(siteOrigin(env) + "/auth/login");
      return json({ error: "NOT_FOUND" }, 404);
    } catch {
      if (path === "/login/github") return loginFailure(env, url.searchParams.get("return"), "start", requestId);
      if (path === "/callback/github") return loginFailure(env, "/", "unavailable", requestId);
      console.warn(JSON.stringify({ event: "mori_auth_failed", stage: "unavailable", requestId }));
      return json({ error: "AUTH_UNAVAILABLE", requestId }, 503);
    }
  },
  async scheduled(_event, env) {
    await cleanupExpiredAuth(env.AUTH_DB);
  },
};
