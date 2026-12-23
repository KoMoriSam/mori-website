import { WorkerEntrypoint } from "cloudflare:workers";
import { findAuthProvider } from "../../shared/auth-providers.js";
import { resolveSafeReturnPath } from "../../shared/auth-routes.js";
import { hasCapability } from "../../shared/roles.js";
import { testAuthPrefix, testCallback, testOrigin } from "../../shared/test-preview.js";
import { deleteAccount, handleAccount, resetUserAvatar, setUserAvatar } from "./account.js";
import { handleAdminUsers } from "./admin.js";
import { pruneAuditStatements, recordAuditEntry } from "./audit.js";
import { hash } from "../lib/crypto.js";
import { getEmailDeliveryStatus } from "./email.js";
import { handleFirstPartyApi } from "./first-party.js";
import { userGraphql } from "./github.js";
import { authOrigin, authUiUrl, centerCookie, json, opaque, privateHeaders, redirect, returnPath, siteOrigin } from "../lib/auth-http.js";
import {
  completeOAuthCallback,
  createOAuthLinkIntent,
  loginFailure,
  startOAuthLink,
  startOAuthLogin,
} from "./oauth.js";
import {
  findDisabledSession,
  findSession,
  profile,
  redeemGrant,
  releaseAllExpiredDisables,
  resolveCenterVault,
  revokeFamily,
  SESSION_SECONDS,
} from "./session.js";

const UI_ROUTES = new Set(["/login", "/register", "/forgot-password", "/reset-password", "/complete", "/verify-email"]);

const testPaths = new Map([
  [testAuthPrefix + "/start", "/oauth/github/start"],
  [testCallback, "/callback/github"],
  [testAuthPrefix + "/logout", "/logout"],
]);

async function cleanupExpiredAuth(db, now = Date.now()) {
  const releasedUsers = await releaseAllExpiredDisables(db, now);
  const results = await db.batch([
    db.prepare("DELETE FROM sessions WHERE expires_at <= ? RETURNING hash").bind(now),
    db.prepare("DELETE FROM oauth_transactions WHERE expires_at <= ? RETURNING state_hash").bind(now),
    db.prepare("DELETE FROM login_grants WHERE expires_at <= ? RETURNING hash").bind(now),
    db.prepare("DELETE FROM auth_challenges WHERE expires_at <= ? RETURNING id").bind(now),
    db.prepare("DELETE FROM comment_requests WHERE created_at <= ? RETURNING id").bind(now - 86400_000),
    db.prepare("DELETE FROM comment_locks WHERE expires_at <= ? RETURNING target").bind(now),
    ...pruneAuditStatements(db, now),
  ]);
  return {
    sessions: results[0].results.length,
    transactions: results[1].results.length,
    grants: results[2].results.length,
    challenges: results[3].results.length,
    requests: results[4].results.length,
    locks: results[5].results.length,
    releasedUsers,
  };
}

async function serveAuthAsset(request, env, url) {
  if (!env.ASSETS) return json({ error: "AUTH_UI_UNAVAILABLE" }, 503);
  const assetRequest = UI_ROUTES.has(url.pathname)
    ? new Request(new URL("/index.html", url.origin), { method: request.method })
    : request;
  const response = await env.ASSETS.fetch(assetRequest);
  const headers = new Headers(response.headers);
  if (UI_ROUTES.has(url.pathname) || (headers.get("Content-Type") || "").includes("text/html")) {
    for (const [key, value] of Object.entries(privateHeaders)) headers.set(key, value);
    headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  return new Response(response.body, { status: response.status, headers });
}

export class SiteAuth extends WorkerEntrypoint {
  async verify(token, options = {}) {
    const session = await findSession(this.env, token, "website", {
      allowTempDisabled: Boolean(options?.allowTempDisabled),
    });
    if (!session) return null;
    const emailStatus = await getEmailDeliveryStatus(this.env);
    return {
      profile: profile(session, { emailAvailable: emailStatus.available, emailDeliveryMode: emailStatus.mode }),
      role: session.role,
      capabilities: session.capabilities,
      canReadNovel: Boolean(session.canReadNovel),
      isAdmin: session.isAdmin,
      isOwner: session.isOwner,
      restriction: session.restriction,
    };
  }

  async inspectSession(token) {
    const session = await this.verify(token, { allowTempDisabled: true });
    if (session) return { session, disabled: null };
    const disabled = await findDisabledSession(this.env, token, "website");
    return { session: null, disabled };
  }

  redeem(grant, browser, device, previous) {
    return redeemGrant(this.env, grant, browser, device, previous);
  }

  createLinkIntent(token, provider, challenge, target) {
    return createOAuthLinkIntent(this.env, token, provider, challenge, target);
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
      summary: `sessions=${cleaned.sessions}, grants=${cleaned.grants}, challenges=${cleaned.challenges}, locks=${cleaned.locks}`,
    });
    return cleaned;
  }
}

export class CommentAuth extends WorkerEntrypoint {
  async user(token) {
    const session = await findSession(this.env, token, "website", { allowTempDisabled: true });
    return session && {
      ...profile(session),
      role: session.role,
      isAdmin: session.isAdmin,
      restriction: session.restriction,
    };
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
    if (url.origin !== authOrigin(env) || !path) return json({ error: "NOT_FOUND" }, 404);

    if (path.startsWith("/api/") || path === "/dev/outbox") {
      return handleFirstPartyApi(request, env, url);
    }

    const oauthCallback = /^\/callback\/([a-z0-9_-]+)$/.exec(path);
    const allowPostCallback = Boolean(
      oauthCallback &&
      request.method === "POST" &&
      findAuthProvider(oauthCallback[1])?.callbackMethod === "POST",
    );
    if (!["GET", "HEAD"].includes(request.method) && !allowPostCallback) {
      return json({ error: "NOT_FOUND" }, 404);
    }

    try {
      if (path === "/") {
        return redirect(
          url.searchParams.has("challenge")
            ? authUiUrl(env, "/login", Object.fromEntries(url.searchParams.entries()))
            : `${siteOrigin(env)}/auth/login`,
        );
      }
      if (path === "/logout") {
        const vault = await resolveCenterVault(env, request);
        const remainingTokens = vault.entries.map((entry) => entry.token);
        const cookies = vault.dirty || vault.activeToken
          ? [centerCookie(remainingTokens, { hasActive: false, maxAge: SESSION_SECONDS })]
          : [];
        return redirect(
          new URL(
            resolveSafeReturnPath(returnPath(url.searchParams.get("return"))),
            siteOrigin(env),
          ).href,
          cookies,
        );
      }

      if (path === "/login/github") {
        return await startOAuthLogin(request, env, url, "github");
      }
      const oauthStart = /^\/oauth\/([a-z0-9_-]+)\/start$/.exec(path);
      if (oauthStart) {
        return await startOAuthLogin(request, env, url, oauthStart[1]);
      }
      const oauthLink = /^\/oauth\/([a-z0-9_-]+)\/link$/.exec(path);
      if (oauthLink) {
        return await startOAuthLink(request, env, url, oauthLink[1]);
      }
      if (oauthCallback) {
        return await completeOAuthCallback(request, env, url, oauthCallback[1], requestId);
      }

      if (UI_ROUTES.has(path) || path.startsWith("/assets/") || path.startsWith("/favicon")) {
        return await serveAuthAsset(request, env, url);
      }
      return json({ error: "NOT_FOUND" }, 404);
    } catch {
      if (path === "/login/github" || path.startsWith("/oauth/")) {
        return loginFailure(env, url.searchParams.get("return"), "start", requestId);
      }
      if (path.startsWith("/callback/")) {
        return loginFailure(env, "/", "unavailable", requestId);
      }
      console.warn(JSON.stringify({ event: "mori_auth_failed", stage: "unavailable", requestId }));
      return json({ error: "AUTH_UNAVAILABLE", requestId }, 503);
    }
  },
  async scheduled(_event, env) {
    await cleanupExpiredAuth(env.AUTH_DB);
  },
};
