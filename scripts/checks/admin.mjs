import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { database, registerWorkerHooks } from "../lib/check-workers.mjs";
import { formatAnnouncementMarkdown } from "../../shared/announcements.js";
import { parseAnnouncementMarkdown } from "../release/announcement.mjs";
import { mergeSiteConfig, siteMessageLimit, validateSiteConfig } from "../../shared/site-config.js";
import { formatUid, parseUidQuery } from "../../shared/users.js";
import { isAdminIdentity } from "../../workers/auth/session.js";
import { createUserWithUid } from "../../workers/auth/uid.js";
import { hash, randomToken } from "../../workers/lib/crypto.js";
import { COOKIE, returnPath } from "../../workers/lib/auth-http.js";
import { getAnalyticsDateKey } from "../../workers/api/analytics/analytics.js";
import { moderateComment, validateModeration } from "../../workers/api/comments/moderation.js";
import website from "../../workers/website/index.js";

registerWorkerHooks();
const { default: publicApi } = await import("../../workers/api/router.js");
const { AdminAuth, SiteAuth } = await import("../../workers/auth/index.js");
const { AdminContent } = await import("../../workers/api/admin/content.js");
const { AdminInternal } = await import("../../workers/api/admin/internal.js");
const { GameRoom } = await import("../../workers/api/games/room.js");
globalThis.WebSocketRequestResponsePair ??= class {
  constructor(request, response) { this.request = request; this.response = response; }
};

const origin = "https://komori.cc";
const rawRequest = (path, options) => new Request(origin + path, options);
const memory = () => {
  const values = new Map();
  return {
    async get(key, type) {
      const value = values.get(key) ?? null;
      return type === "json" ? (value == null ? null : JSON.parse(value)) : value;
    },
    async put(key, value) {
      if (typeof key === "string") values.set(key, value);
      else for (const [name, entry] of Object.entries(key)) values.set(name, entry);
    },
    async delete(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) values.delete(key);
    },
    async list({ prefix = "" } = {}) {
      return { keys: [...values.keys()].filter((name) => name.startsWith(prefix)).map((name) => ({ name })) };
    },
    async transaction(callback) { return callback(this); },
  };
};

const memoryR2 = () => {
  const store = new Map();
  let seq = 0;
  const metaOf = (key, entry) => ({
    key,
    size: entry.bytes.byteLength,
    httpEtag: entry.httpEtag,
    uploaded: entry.uploaded,
    httpMetadata: entry.httpMetadata,
    customMetadata: entry.customMetadata,
  });
  return {
    store,
    async put(key, value, options = {}) {
      const bytes = value instanceof Uint8Array
        ? new Uint8Array(value)
        : new Uint8Array(await new Response(value).arrayBuffer());
      const entry = {
        bytes,
        httpEtag: `"etag-${++seq}"`,
        uploaded: new Date(),
        httpMetadata: options.httpMetadata || {},
        customMetadata: options.customMetadata || {},
      };
      store.set(key, entry);
      return metaOf(key, entry);
    },
    async head(key) {
      const entry = store.get(key);
      return entry ? metaOf(key, entry) : null;
    },
    async get(key) {
      const entry = store.get(key);
      if (!entry) return null;
      return { ...metaOf(key, entry), body: entry.bytes };
    },
    async delete(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) store.delete(key);
    },
    async list({ prefix = "", limit = 1000, cursor } = {}) {
      const all = [...store.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, entry]) => metaOf(key, entry));
      const start = cursor ? Number(cursor) : 0;
      const objects = all.slice(start, start + limit);
      const next = start + objects.length;
      return {
        objects,
        truncated: next < all.length,
        cursor: next < all.length ? String(next) : undefined,
      };
    },
  };
};

async function fixture() {
  const authDb = database();
  const stats = database();
  for (const [file, db] of [
    ["auth/0001_auth.sql", authDb],
    ["auth/0002_admin_features.sql", authDb],
    ["auth/0003_user_roles.sql", authDb],
    ["auth/0004_user_profiles_and_uid.sql", authDb],
    ["auth/0005_account_self_service.sql", authDb],
    ["auth/0006_first_party_auth.sql", authDb],
    ["auth/0007_user_disabled_metadata.sql", authDb],
    ["auth/0008_user_disabled_until.sql", authDb],
    ["auth/0009_user_sync_state.sql", authDb],
    ["analytics/0001_create_analytics.sql", stats],
  ]) {
    db.sqlite.exec(await readFile(new URL("../../migrations/" + file, import.meta.url), "utf8"));
  }
  const tokens = {};
  for (const [name, githubId] of [["owner", "1234"], ["reader", "4567"]]) {
    const now = Date.now();
    const token = randomToken();
    tokens[name] = token;
    authDb.sqlite.prepare("INSERT INTO users (id, name, avatar_url, created_at) VALUES (?, ?, '', ?)").run(name, name, now);
    authDb.sqlite.prepare("INSERT INTO identities (provider, provider_user_id, user_id, login) VALUES ('github', ?, ?, ?)").run(githubId, name, name);
    authDb.sqlite.prepare("INSERT INTO sessions VALUES (?, ?, ?, 'website', '', ?, ?, NULL)").run(
      await hash(token), name, name, now, now + 120_000,
    );
    authDb.sqlite.prepare("INSERT INTO login_grants VALUES (?, ?, 'challenge', ?, '/', 'website', ?)").run(
      name, name, name, now + 120_000,
    );
  }
  const changelogKv = memory();
  await changelogKv.put("changelog:v1", JSON.stringify({ schemaVersion: 1, items: [{ version: "1.2.3" }] }));
  const env = {
    AUTH_DB: authDb, ANALYTICS_DB: stats,
    MORI_ADMIN_GITHUB_IDS: "1234",
    WEBSITE_VERSION: { id: "1.2.3" },
    ANNOUNCEMENTS_KV: memory(), SITE_CONFIG_KV: memory(),
    CHANGELOG_KV: changelogKv, RATE_LIMIT_KV: memory(), LOCAL_COMMENTS: memory(),
    MEDIA_BUCKET: memoryR2(),
    MEDIA_UPLOAD_LIMIT: { async limit() { return { success: true }; } },
    MEDIA_READ_LIMIT: { async limit() { return { success: true }; } },
    NOVEL_VAULT: { async get(key) { return key === "current.json" ? { async json() { return { version: "v-test" }; } } : null; } },
    ASSETS: { fetch: async (request) => {
      const { pathname } = new URL(request.url);
      if (pathname === "/site-data/changelog.json") return Response.json({ items: [{ version: "1.2.3" }] });
      return new Response(pathname);
    } },
  };
  const objects = new Map();
  env.ADMIN_CONTENT = { getByName(resource) {
    if (!objects.has(resource)) objects.set(resource,
      new AdminContent({ storage: memory(), getWebSockets: () => [], waitUntil(pending) { void pending; } }, env));
    return objects.get(resource);
  } };
  const roomObjects = new Map();
  const createRoomStorage = () => {
    const db = database();
    return {
      sql: {
        exec(sql, ...args) {
          const statement = db.sqlite.prepare(sql);
          if (/^\s*SELECT\b/i.test(sql)) {
            const rows = statement.all(...args);
            return { toArray: () => rows };
          }
          statement.run(...args);
          return { toArray: () => [] };
        },
      },
      async setAlarm() {},
      async deleteAlarm() {},
      async deleteAll() {
        db.sqlite.exec("DROP TABLE IF EXISTS room; DROP TABLE IF EXISTS tickets; DROP TABLE IF EXISTS limits; DROP TABLE IF EXISTS rooms_index;");
      },
    };
  };
  env.GAME_ROOMS = { getByName(name) {
    if (!roomObjects.has(name)) {
      const storage = createRoomStorage();
      roomObjects.set(name, new GameRoom({
        storage,
        blockConcurrencyWhile(fn) { return fn(); },
        setWebSocketAutoResponse() {},
        getWebSockets() { return []; },
      }, env));
    }
    return roomObjects.get(name);
  } };
  env.MORI_AUTH = new SiteAuth(null, env);
  env.MORI_ADMIN_AUTH = new AdminAuth(null, env);
  env.ADMIN_API = new AdminInternal(null, env);
  env.PUBLIC_API = { fetch: (request) => publicApi.fetch(request, env, {}) };
  const background = [];
  const ctx = { waitUntil(promise) { background.push(promise); } };
  const flush = () => Promise.allSettled(background.splice(0));
  function request(path, { user = "owner", method = "GET", data, source = origin, host = origin } = {}) {
    return website.fetch(new Request(host + path, {
      method, headers: {
        ...(tokens[user] && { Cookie: COOKIE.site + "=" + tokens[user] }),
        ...(method !== "GET" && { Origin: source, "Content-Type": "application/json" }),
      },
      ...(data !== undefined && { body: JSON.stringify(data) }),
    }), env, ctx);
  }
  function rawFetch(path, { user = "owner", method = "GET", body, headers = {}, source = origin, host = origin } = {}) {
    return website.fetch(new Request(host + path, {
      method,
      headers: {
        ...(tokens[user] && { Cookie: COOKIE.site + "=" + tokens[user] }),
        ...(!["GET", "HEAD"].includes(method) && { Origin: source }),
        ...headers,
      },
      ...(body !== undefined && { body }),
    }), env, ctx);
  }
  return { env, tokens, request, rawFetch, flush };
}

test("身份只匹配 GitHub 数字 ID，网关限制来源与后台缓存", async () => {
  assert.equal(isAdminIdentity({}, "1234"), false);
  assert.equal(isAdminIdentity({ MORI_ADMIN_GITHUB_IDS: "owner,01234,1234e0" }, "1234"), false);
  assert.equal(isAdminIdentity({ MORI_ADMIN_GITHUB_IDS: "45, 1234" }, "1234"), true);
  assert.equal(isAdminIdentity({ MORI_ADMIN_GITHUB_IDS: "owner" }, "owner"), false);
  assert.equal(isAdminIdentity({ MORI_ADMIN_GITHUB_IDS: "local-admin" }, "local-admin"), false);
  assert.equal(isAdminIdentity({ MORI_ENV: "local", MORI_ADMIN_GITHUB_IDS: "local-admin" }, "local-admin"), true);
  assert.equal(returnPath("/admin/users?filter=all"), "/admin/users?filter=all");
  const { request, env, tokens } = await fixture();
  const path = "/api/admin/users";
  for (const [options, status] of [
    [{ user: null }, 401], [{ user: "reader" }, 403], [{}, 200],
    [{ host: "https://preview.example" }, 404],
    [{ method: "PATCH", data: {}, source: "https://other.example" }, 403],
  ]) {
    const response = await request(path, options);
    assert.equal(response.status, status);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  }
  const shell = await request("/admin/users");
  assert.equal(await shell.text(), "/admin");
  assert.equal(shell.headers.get("X-Robots-Tag"), "noindex, nofollow");
  assert.equal((await publicApi.fetch(rawRequest("/admin/users"), env, {})).status, 404);
  assert.equal((await env.MORI_ADMIN_AUTH.handle(rawRequest(path), tokens.reader)).status, 403);
  assert.equal((await env.ADMIN_API.handle(rawRequest("/api/admin/announcements"), tokens.reader)).status, 403);
});

test("公告排程、并发保护、Markdown 导出与快照恢复", async () => {
  const { request } = await fixture();
  const path = "/api/admin/announcements";
  const announcement = {
    id: "测试", title: "公告 | 冒号: 示例", summary: "两行\n摘要", body: "公告正文",
    tone: "info", priority: "important", pinned: true,
    startsAt: new Date(Date.now() + 3_600_000).toISOString(),
    action: { href: "/tools/image-converter", label: "立即体验" },
  };
  const { updatedAt } = await request(path).then((response) => response.json());
  const options = { method: "POST", data: { expectedUpdatedAt: updatedAt, item: announcement } };
  const attempts = await Promise.all([request(path, options), request(path, options)]);
  assert.deepEqual(attempts.map((response) => response.status).sort(), [200, 409]);
  const created = await attempts.find((response) => response.ok).json();
  assert.equal(created.counts.scheduled, 1);
  assert.equal(created.items[0].revision, 1);
  assert.deepEqual(created.items[0].action, announcement.action);
  const badAction = await request(path, {
    method: "POST",
    data: { expectedUpdatedAt: created.updatedAt, item: { ...announcement, id: "bad-action", action: { href: "javascript:alert(1)" } } },
  });
  assert.equal(badAction.status, 400);
  assert.equal((await badAction.json()).error, "INVALID_ANNOUNCEMENT");
  const duplicate = await request(path, { method: "POST", data: { expectedUpdatedAt: created.updatedAt, item: announcement } });
  assert.equal(duplicate.status, 409);
  assert.equal((await duplicate.json()).error, "DUPLICATE_ANNOUNCEMENT_ID");
  for (const invalidId of ["backups", "batch", "a/b"]) {
    const invalid = await request(path, { method: "POST", data: { expectedUpdatedAt: created.updatedAt, item: { ...announcement, id: invalidId } } });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).error, "INVALID_ANNOUNCEMENT");
  }
  const markdown = parseAnnouncementMarkdown(formatAnnouncementMarkdown(created.items[0]));
  assert.equal(markdown.summary, announcement.summary);
  assert.deepEqual(markdown.action, announcement.action);
  assert.equal(await request("/announcements/" + encodeURIComponent(announcement.id)).then((response) => response.text()), "/announcements");
  assert.deepEqual((await request("/api/announcements?refresh=now").then((response) => response.json())).items, []);
  assert.deepEqual((await request("/api/announcements?refresh=now", { user: "reader" }).then((response) => response.json())).items, []);
  const entry = path + "/" + encodeURIComponent(announcement.id);
  assert.equal((await request(entry + "/expire", { method: "POST", data: { expectedUpdatedAt: created.updatedAt } })).status, 400);
  const changed = await request(entry, { method: "PUT", data: {
    expectedUpdatedAt: created.updatedAt, item: { startsAt: new Date(Date.now() - 10_000).toISOString(), action: null },
    bumpRevision: true,
  } }).then((response) => response.json());
  assert.equal(changed.items[0].revision, 2);
  assert.equal(changed.items[0].action, null);
  assert.equal(changed.counts.active, 1);
  const expired = await request(entry + "/expire", { method: "POST", data: { expectedUpdatedAt: changed.updatedAt } }).then((response) => response.json());
  assert.equal(expired.counts.expired, 1);
  const { backups } = await request(path + "/backups").then((response) => response.json());
  const backup = path + "/backups/" + backups[0].id;
  assert.equal((await request(backup).then((response) => response.json())).items[0].status, "active");
  const restored = await request(backup + "/restore", { method: "POST", data: { expectedUpdatedAt: expired.updatedAt } }).then((response) => response.json());
  assert.equal(restored.items[0].endsAt, null);
  const deleted = await request(entry, { method: "DELETE", data: { expectedUpdatedAt: restored.updatedAt } }).then((response) => response.json());
  assert.deepEqual(deleted.items, []);

  // 批量置顶、取消置顶、下线与删除
  let batchState = deleted;
  for (const id of ["batch-a", "batch-b"]) {
    batchState = await request(path, {
      method: "POST",
      data: {
        expectedUpdatedAt: batchState.updatedAt,
        item: {
          id, title: id, summary: "批量测试", body: "内容", tone: "info", priority: "normal", pinned: false,
          startsAt: new Date(Date.now() - 60_000).toISOString(),
        },
      },
    }).then((response) => response.json());
  }
  const pinnedBatch = await request(path + "/batch", {
    method: "POST", data: { expectedUpdatedAt: batchState.updatedAt, action: "pin", ids: ["batch-a", "batch-b"] },
  }).then((response) => response.json());
  assert.equal(pinnedBatch.items.every((item) => item.pinned), true);
  const unpinnedBatch = await request(path + "/batch", {
    method: "POST", data: { expectedUpdatedAt: pinnedBatch.updatedAt, action: "unpin", ids: ["batch-a"] },
  }).then((response) => response.json());
  assert.equal(unpinnedBatch.items.find((item) => item.id === "batch-a").pinned, false);
  const expiredBatch = await request(path + "/batch", {
    method: "POST", data: { expectedUpdatedAt: unpinnedBatch.updatedAt, action: "expire", ids: ["batch-a", "batch-b"] },
  }).then((response) => response.json());
  assert.equal(expiredBatch.counts.expired, 2);
  const deletedBatch = await request(path + "/batch", {
    method: "POST", data: { expectedUpdatedAt: expiredBatch.updatedAt, action: "delete", ids: ["batch-a", "batch-b"] },
  }).then((response) => response.json());
  assert.deepEqual(deletedBatch.items, []);
});

test("用户列表与强制注销，保护当前管理员", async () => {
  const { request, env } = await fixture();
  const path = "/api/admin/users";
  const list = await request(path + "?q=READ&filter=member").then((response) => response.json());
  assert.equal(list.total, 1);
  assert.deepEqual(list.stats, {
    users: 2, staff: 1, members: 2, disabled: 0, unassignedUid: 1, reservedUid: 0, activeSessions: 2,
  });
  assert.equal(list.users[0].activeSessions, 1);
  assert.equal(list.users[0].role, "member");
  assert.equal((await request(path + "/owner", { method: "PATCH", data: { status: "disabled" } })).status, 403);
  assert.equal((await request(path + "/owner/revoke-sessions", { method: "POST", data: {} })).status, 403);
  assert.equal((await request(path + "/reader", { method: "PATCH", data: { role: "user" } })).status, 200);
  const readerSession = await request("/api/auth/session", { user: "reader" }).then((response) => response.json());
  assert.equal(readerSession.role, "user");
  assert.equal(readerSession.canReadNovel, false);
  assert.equal((await request(path + "/reader/revoke-sessions", { method: "POST", data: {} })).status, 200);
  assert.equal((await request("/api/auth/session", { user: "reader" })).status, 401);
  assert.equal(env.AUTH_DB.sqlite.prepare("SELECT count(*) AS n FROM login_grants WHERE family = 'reader'").get().n, 0);
  assert.equal((await request(path + "/reader", { method: "PATCH", data: { status: "disabled", disabledReason: "x".repeat(201) } })).status, 400);
  assert.equal((await request(path + "/reader", { method: "PATCH", data: { status: "disabled", disabledReason: "违反社区规范" } })).status, 200);
  const disabled = await request(path + "?filter=disabled").then((response) => response.json());
  assert.equal(disabled.total, 1);
  assert.equal(disabled.stats.disabled, 1);
  assert.equal(disabled.stats.members, 1);
  assert.equal(typeof disabled.users[0].disabledAt, "number");
  assert.equal(disabled.users[0].disabledReason, "违反社区规范");
  assert.equal((await request(path + "/reader", { method: "PATCH", data: { status: "active" } })).status, 200);
  const reenabled = await request(path + "?q=reader").then((response) => response.json());
  assert.equal(reenabled.users[0].disabledAt, null);
  assert.equal(reenabled.users[0].disabledReason, "");
  assert.equal((await request(path + "/reader", { method: "PATCH", data: { status: "disabled" } })).status, 200);
});

test("四级用户角色与管理员/站长权限边界", async () => {
  const { request, env, tokens } = await fixture();
  const now = Date.now();
  const helperToken = randomToken();
  tokens.helper = helperToken;
  env.AUTH_DB.sqlite.prepare("INSERT INTO users (id, name, avatar_url, role, can_read_novel, created_at) VALUES ('helper', 'Helper', '', 'user', 0, ?)").run(now);
  env.AUTH_DB.sqlite.prepare("INSERT INTO identities (provider, provider_user_id, user_id, login) VALUES ('github', '7890', 'helper', 'helper')").run();
  env.AUTH_DB.sqlite.prepare("INSERT INTO sessions VALUES (?, 'helper', 'helper', 'website', '', ?, ?, NULL)")
    .run(await hash(helperToken), now, now + 120_000);

  // 站长将 reader 提升为管理员
  assert.equal((await request("/api/admin/users/reader", { method: "PATCH", data: { role: "admin" } })).status, 200);
  const promoted = await request("/api/auth/session", { user: "reader" }).then((r) => r.json());
  assert.equal(promoted.role, "admin");
  assert.equal(promoted.isAdmin, true);
  assert.equal(promoted.isOwner, false);
  assert.equal(promoted.canReadNovel, true);

  env.AUTH_DB.sqlite.prepare("UPDATE users SET email = ?, email_verified_at = ? WHERE id = ?")
    .run("reader@example.com", now, "reader");

  // 管理员可访问常规后台接口，但禁止访问站长专属资源
  for (const allowedPath of ["/api/admin/announcements", "/api/admin/comments", "/api/admin/users", "/api/admin/analytics?days=7", "/api/admin/audit"]) {
    assert.equal((await request(allowedPath, { user: "reader" })).status, 200, allowedPath);
  }
  for (const [forbiddenPath, opts] of [
    ["/api/admin/site-config", {}],
    ["/api/admin/system", {}],
    ["/api/admin/system/actions", { method: "POST", data: { action: "cleanup-auth" } }],
    ["/api/admin/users/policy", { method: "PATCH", data: { defaultRole: "user" } }],
  ]) {
    assert.equal((await request(forbiddenPath, { user: "reader", ...opts })).status, 403, forbiddenPath);
  }

  // 管理员可调整普通用户与受邀成员，不可授予 admin，不可操作站长
  assert.equal((await request("/api/admin/users/helper", { user: "reader", method: "PATCH", data: { role: "member" } })).status, 200);
  assert.equal((await request("/api/admin/users/helper", { user: "reader", method: "PATCH", data: { role: "admin" } })).status, 400);
  assert.equal((await request("/api/admin/users/owner", { user: "reader", method: "PATCH", data: { role: "user" } })).status, 403);

  // 站长降级后立即失去后台权限
  assert.equal((await request("/api/admin/users/reader", { method: "PATCH", data: { role: "member" } })).status, 200);
  assert.equal((await request("/api/admin/users", { user: "reader" })).status, 403);
  assert.equal((await request("/api/admin/announcements", { user: "reader" })).status, 403);
});

test("后台邮箱权限仅在未配置发信时豁免主站长", async () => {
  const { request, env } = await fixture();
  const path = "/api/admin/users";
  const db = env.AUTH_DB.sqlite;
  db.prepare("UPDATE users SET role = 'admin' WHERE id = 'reader'").run();
  assert.equal((await request(path)).status, 200);
  const response = await request(path, { user: "reader" });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "EMAIL_VERIFICATION_REQUIRED");
  db.prepare("UPDATE users SET is_owner = 1 WHERE id = 'reader'").run();
  assert.equal((await request(path, { user: "reader" })).status, 403);
  env.MORI_ENV = "local";
  assert.equal((await request(path)).status, 403);
  db.prepare("UPDATE users SET email = 'owner@example.com', email_verified_at = ? WHERE id = 'owner'").run(Date.now());
  assert.equal((await request(path)).status, 200);
  env.MORI_ENV = "production";
  env.RESEND_API_KEY = "test";
  env.MORI_EMAIL_FROM = "noreply@komori.cc";
  env.MORI_EMAIL_DAILY_LIMIT = "1";
  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  db.prepare("INSERT INTO auth_settings (key, value, updated_at) VALUES ('email_quota_state', ?, ?)")
    .run(JSON.stringify({ day, dayUsed: 1 }), now);
  db.prepare("UPDATE users SET email_verified_at = NULL WHERE id = 'owner'").run();
  const paused = await request("/api/auth/session").then((r) => r.json());
  assert.equal(paused.profile.emailDeliveryMode, "resend");
  assert.equal(paused.profile.emailDeliveryAvailable, false);
  assert.equal((await request(path)).status, 403);
});

test("站点配置公开读取、数据校验、版本冲突及快照恢复", async () => {
  const { request } = await fixture();
  const path = "/api/admin/site-config";
  assert.deepEqual((await request("/api/site-config").then((response) => response.json())).overrides, {});
  assert.throws(() => validateSiteConfig({ socials: { github: { href: "javascript:alert(1)" } } }));
  assert.throws(() => validateSiteConfig({ emails: { issue: { enabled: true, address: "not-an-email" } } }));
  assert.throws(() => validateSiteConfig({ emails: { unknown: { enabled: true, address: "a@b.cc" } } }));
  assert.deepEqual(
    validateSiteConfig({
      socials: { github: { enabled: true, href: "https://github.com/KoMoriSam" }, email: { enabled: true, href: "issue@komori.cc" } },
      emails: { contact: { enabled: true, address: "contact@komori.cc" }, feedback: { enabled: true, address: "feedback@komori.cc" } },
    }),
    {
      socials: { github: { enabled: true, href: "https://github.com/KoMoriSam" } },
      emails: { contact: { enabled: true, address: "contact@komori.cc" }, feedback: { enabled: true, address: "feedback@komori.cc" } },
    },
  );
  const overrides = { tools: { defaultMinecraftServer: "mc.example.net:25565" } };
  const response = await request(path, { method: "PUT", data: { expectedUpdatedAt: null, overrides } });
  assert.equal(response.status, 200);
  const { updatedAt } = await response.json();
  assert.deepEqual((await request("/api/site-config").then((response) => response.json())).overrides, overrides);
  const refreshedConfig = await request("/api/site-config?refresh=now");
  assert.equal(refreshedConfig.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual((await refreshedConfig.json()).overrides, overrides);
  assert.equal((await request(path, { method: "PUT", data: { expectedUpdatedAt: null, overrides } })).status, 409);
  const { backups } = await request(path + "/backups").then((response) => response.json());
  const restored = await request(path + "/backups/" + backups[0].id + "/restore", {
    method: "POST", data: { expectedUpdatedAt: updatedAt },
  });
  assert.deepEqual((await restored.json()).overrides, {});
});

test("统计补齐每日数据并区分内容排行", async () => {
  const { request, env } = await fixture();
  const db = env.ANALYTICS_DB.sqlite;
  db.exec(await readFile("migrations/analytics/0002_analytics_indexes.sql", "utf8"));
  db.exec("INSERT INTO analytics_content(content_type, content_id, reads) VALUES ('article', 'post', 5), ('novel', 'chapter', 3)");
  const add = db.prepare("INSERT INTO analytics_content(content_type, content_id, reads) VALUES ('article', ?, 1)");
  for (let index = 0; index < 21; index++) add.run("extra-" + index);
  db.prepare("INSERT INTO analytics_daily(stat_date, visits, reads) VALUES (?, 9, 7)").run(getAnalyticsDateKey(env));
  const path = "/api/admin/analytics";
  assert.equal((await request(path + "?days=8")).status, 400);
  const body = await request(path + "?days=7").then((response) => response.json());
  assert.equal(body.daily.length, 7);
  assert.equal(body.daily[0].visits, 0);
  assert.equal(body.daily.at(-1).visits, 9);
  assert.equal(body.periods[0].reads, 7);
  assert.equal(body.articles[0].id, "post");
  assert.equal(body.novels[0].id, "chapter");
  assert.equal(body.articles.length, 22);
  assert.deepEqual(body.contentTotals, { article: 26, novel: 3 });
});

test("评论治理动作验证本人身份、GitHub 权限和操作原因", async () => {
  const target = { repo: { name: "owner/repo", id: "repo" } };
  const discussion = { id: "thread" };
  const calls = [];
  const user = { async graphql(query, { input }) {
    if (!input) return { repository: { id: "repo", viewerPermission: "ADMIN" } };
    calls.push([query.match(/mutation (\w+)/)[1], input]);
  } };
  assert.throws(() => validateModeration({ action: "lock" }, false), { status: 403 });
  assert.throws(() => validateModeration({ action: "minimize", id: "comment" }, true), { status: 400 });
  const subject = { id: "comment", isMinimized: false, viewerCanMinimize: true };
  for (const [action, reason, item] of [
    ["lock", "SPAM"], ["unlock"], ["minimize", "ABUSE", subject],
    ["unminimize", undefined, { ...subject, isMinimized: true, viewerCanUnminimize: true }],
  ]) {
    const input = { action, reason, id: item?.id };
    validateModeration(input, true);
    assert.deepEqual(await moderateComment(user, target, discussion, item, input), { ok: true });
  }
  assert.deepEqual(calls.map(([name]) => name), ["lockLockable", "unlockLockable", "minimizeComment", "unminimizeComment"]);
  assert.equal(calls[0][1].lockableId, "thread");
  assert.equal(Object.hasOwn(calls[0][1], "lockReason"), false);
  assert.equal(calls[2][1].classifier, "ABUSE");
  await assert.rejects(moderateComment(user, target, discussion, { ...subject, viewerCanMinimize: false }, { action: "minimize" }), { status: 403 });
});

test("快照写入中断后恢复，并清理超过上限的历史键", async () => {
  const { request, env } = await fixture();
  const path = "/api/admin/site-config";
  const put = env.SITE_CONFIG_KV.put.bind(env.SITE_CONFIG_KV);
  let shouldFail = true;
  env.SITE_CONFIG_KV.put = async (key, value) => {
    if (key === "site-config:backups:index" && shouldFail) {
      shouldFail = false;
      throw new Error("mock KV index write failure");
    }
    await put(key, value);
  };
  const save = (expectedUpdatedAt, text) => request(path, { method: "PUT", data: {
    expectedUpdatedAt, overrides: { site: { footerCopyright: text } },
  } });
  assert.equal((await save(null, "Recovered")).status, 503);
  let config = await request(path).then((response) => response.json());
  assert.equal(config.overrides.site.footerCopyright, "Recovered");
  const history = () => request(path + "/backups").then((response) => response.json());
  const original = (await history()).backups[0];
  for (let index = 0; index < 20; index++) {
    const result = await save(config.updatedAt, "Version " + index);
    assert.equal(result.status, 200);
    config = await result.json();
  }
  assert.equal((await history()).backups.length, 20);
  assert.equal((await request(path + "/backups/" + original.id)).status, 404);
  assert.equal(await env.SITE_CONFIG_KV.get("site-config:backups:" + original.id), null);
});

test("默认角色策略、批量操作与单设备会话管理", async () => {
  const { request, env } = await fixture();
  const initial = await request("/api/admin/users").then((r) => r.json());
  assert.equal(initial.policy.defaultRole, "member");
  assert.equal(initial.policy.defaultCanReadNovel, true);
  assert.equal((await request("/api/admin/users/policy", { method: "PATCH", data: { defaultRole: "user" } })).status, 200);
  const afterPolicy = await request("/api/admin/users").then((r) => r.json());
  assert.equal(afterPolicy.policy.defaultRole, "user");
  assert.equal(afterPolicy.policy.defaultCanReadNovel, false);

  assert.equal((await request("/api/admin/users/batch", { method: "POST", data: { action: "role", ids: ["owner"], role: "user" } })).status, 403);
  assert.equal((await request("/api/admin/users/batch", { method: "POST", data: { action: "role", ids: ["reader"], role: "user" } })).status, 200);
  assert.equal((await request("/api/auth/session", { user: "reader" }).then((r) => r.json())).canReadNovel, false);
  assert.equal((await request("/api/admin/users/batch", { method: "POST", data: { action: "role", ids: ["reader"], role: "member" } })).status, 200);
  assert.equal((await request("/api/auth/session", { user: "reader" }).then((r) => r.json())).canReadNovel, true);
  assert.equal((await request("/api/admin/users/batch", { method: "POST", data: { action: "disable", ids: ["reader"] } })).status, 200);
  assert.equal((await request("/api/auth/session", { user: "reader" })).status, 401);
  assert.equal((await request("/api/admin/users/batch", { method: "POST", data: { action: "enable", ids: ["reader"] } })).status, 200);

  const now = Date.now();
  const freshToken = randomToken();
  env.AUTH_DB.sqlite.prepare("INSERT INTO sessions VALUES (?, 'reader', 'reader-desktop', 'website', 'Chrome', ?, ?, NULL)")
    .run(await hash(freshToken), now, now + 120_000);
  env.AUTH_DB.sqlite.prepare("INSERT INTO sessions VALUES (?, 'reader', 'reader-mobile', 'website', 'Mozilla/5.0 iPhone', ?, ?, NULL)")
    .run(await hash(randomToken()), now, now + 120_000);
  const details = await request("/api/admin/users/reader/sessions").then((r) => r.json());
  assert.equal(details.oauth.connected, false);
  assert.equal(details.sessions.length, 2);
  assert.equal((await request("/api/admin/users/reader/sessions/reader-mobile", { method: "DELETE", data: {} })).status, 200);
  assert.equal((await request("/api/admin/users/reader/sessions").then((r) => r.json())).sessions.length, 1);
  assert.equal((await request("/api/admin/users/batch", { method: "POST", data: { action: "revoke", ids: ["reader"] } })).status, 200);
  assert.equal((await request("/api/admin/users/reader/sessions").then((r) => r.json())).sessions.length, 0);
  assert.equal((await request("/api/admin/users/owner/sessions/owner", { method: "DELETE", data: {} })).status, 403);
});

test("站点扩展配置校验：顶部横幅、微信展示与模块开关", async () => {
  const { request } = await fixture();
  const overrides = {
    site: {
      topBanner: { enabled: true, tone: "warning", text: "系统维护通知", href: "https://komori.cc/announcements", dismissible: true },
      wechat: { enabled: false, hint: "暂时请通过邮件联系" },
    },
    modules: {
      avalon: { enabled: false, notice: "桌游房间升级中" },
    },
  };
  validateSiteConfig(overrides);
  assert.throws(() => validateSiteConfig({ site: { topBanner: { enabled: true, tone: "purple", text: "x", href: "", dismissible: true } } }));
  assert.throws(() => validateSiteConfig({ site: { topBanner: { enabled: true, tone: "info", text: "x", href: "javascript:alert(1)", dismissible: true } } }));
  assert.throws(() => validateSiteConfig({ modules: { unknownModule: { enabled: false, notice: "" } } }));
  const saved = await request("/api/admin/site-config", { method: "PUT", data: { expectedUpdatedAt: null, overrides } });
  assert.equal(saved.status, 200);
  const published = await saved.json();
  assert.ok(published.overrides.site.topBanner.reminderId);
  assert.deepEqual((await request("/api/site-config").then((r) => r.json())).overrides, published.overrides);
  assert.deepEqual(published.overrides.site.topBanner, {
    ...overrides.site.topBanner, reminderId: published.overrides.site.topBanner.reminderId,
  });
});

test("横幅只推送已保存内容，普通修订和还原保留提醒版本", async () => {
  const { request, rawFetch, env } = await fixture();
  const path = "/api/admin/site-config";
  const updates = "/api/site-config/updates";
  const messages = [];
  env.ADMIN_CONTENT.getByName("site-config").ctx.getWebSockets = () => [{
    readyState: 1, send: (data) => messages.push(JSON.parse(data)),
  }];
  const site = {
    topBanner: { enabled: true, markdown: "**维护** [详情](/announcements)", tone: "info", dismissible: true },
    footerCopyright: "Copyright",
  };
  const save = (expectedUpdatedAt, remindBanner = false) => request(path, {
    method: "PUT", data: { expectedUpdatedAt, remindBanner, overrides: { site } },
  });
  const first = await (await save(null)).json();
  const initialId = first.overrides.site.topBanner.reminderId;
  assert.ok(initialId);
  assert.deepEqual(messages, [{
    updatedAt: first.updatedAt,
    site: { topBanner: first.overrides.site.topBanner },
  }]);
  assert.equal((await save(null, true)).status, 409);
  assert.equal((await save(first.updatedAt, "true")).status, 400);
  assert.equal(messages.length, 1);
  site.topBanner.markdown = "维护结束";
  const edit = await (await save(first.updatedAt)).json();
  assert.equal(edit.overrides.site.topBanner.reminderId, initialId);
  const reminder = await (await save(edit.updatedAt, true)).json();
  const reminderId = reminder.overrides.site.topBanner.reminderId;
  assert.notEqual(reminderId, initialId);
  const { backups } = await (await request(path + "/backups")).json();
  const restored = await (await request(path + "/backups/" + backups[1].id + "/restore", {
    method: "POST", data: { expectedUpdatedAt: reminder.updatedAt },
  })).json();
  assert.equal(restored.overrides.site.topBanner.reminderId, reminderId);
  assert.equal(restored.overrides.site.topBanner.markdown, first.overrides.site.topBanner.markdown);
  assert.deepEqual(await (await request(updates)).json(), messages.at(-1));
  assert.deepEqual(await (await request(updates + "?since=" + restored.updatedAt)).json(), {
    updatedAt: restored.updatedAt,
  });
  assert.equal((await rawFetch(updates, { headers: { Origin: "https://example.org" } })).status, 403);
});

test("旧站点配置和历史快照移除近况便签，保留横幅原文和长链接", async () => {
  const href = "https://example.com/" + "x".repeat(2028);
  const legacy = { site: {
    topBanner: { enabled: true, text: "原文 [*注*]", href },
    homeStatusNote: { enabled: true, text: "a_b", label: "近况" },
  } };
  const overrides = validateSiteConfig(legacy);
  assert.deepEqual(overrides.site, { topBanner: legacy.site.topBanner });
  const defaults = { site: { topBanner: {} }, modules: {}, socials: {}, emails: {}, homeSlides: {} };
  const { site } = mergeSiteConfig(defaults, overrides);
  assert.equal(site.topBanner.markdown, "[原文 \\[\\*注\\*\\]](<" + href + ">)");
  assert.doesNotThrow(() => validateSiteConfig({ site }));
  assert.throws(() => validateSiteConfig({ site: { topBanner: { markdown: "x".repeat(siteMessageLimit + 1) } } }));
  assert.throws(() => validateSiteConfig({ site: { topBanner: { markdown: "a", href } } }));

  const { request, env } = await fixture();
  const path = "/api/admin/site-config";
  const state = env.ADMIN_CONTENT.getByName("site-config").ctx.storage;
  const value = { schemaVersion: 1, updatedAt: "2026-01-01T00:00:00.000Z", overrides: legacy };
  await env.SITE_CONFIG_KV.put("site-config:v1", JSON.stringify(value));
  await state.put({ latest: value, index: [{ id: "old" }], "backup:old": { value } });
  for (const endpoint of ["/api/site-config", path, path + "/backups/old"]) {
    assert.deepEqual((await (await request(endpoint)).json()).overrides, overrides);
  }
  const restored = await request(path + "/backups/old/restore", {
    method: "POST", data: { expectedUpdatedAt: value.updatedAt },
  });
  assert.equal(restored.status, 200);
  const { site: restoredSite } = (await restored.json()).overrides;
  assert.equal(restoredSite.topBanner.href, href);
  assert.equal(Object.hasOwn(restoredSite, "homeStatusNote"), false);
});

test("评论治理中心聚合列表、筛选与锁定折叠", async () => {
  const { request, env, flush } = await fixture();
  const { configuredDiscussionScopes } = await import("../../shared/discussions.js");
  const articleScope = configuredDiscussionScopes(env).article;
  const now = new Date().toISOString();
  await env.LOCAL_COMMENTS.put("thread:D_sample", JSON.stringify({
    id: "D_sample",
    title: "测试文章讨论",
    url: "https://github.com/example/discussions/1",
    locked: false,
    repository: { id: articleScope.repo.id },
    category: { id: articleScope.category.id },
    comments: [{
      id: "DC_1",
      author: { login: "reader", avatarUrl: "" },
      body: "**加粗评论**\n\n" + "内容 ".repeat(90) + "\n```js\nconst ok = true;\n```",
      createdAt: now,
      isMinimized: false,
      minimizedReason: null,
      replies: [],
    }],
  }));
  const list = await request("/api/admin/comments?scope=all").then((r) => r.json());
  assert.equal(list.counts.all, 1);
  assert.equal(list.counts.article, 1);
  assert.equal(list.discussions[0].id, "D_sample");
  assert.match(list.discussions[0].comments[0].body, /```js\nconst ok = true;\n```$/);
  const lockRes = await request("/api/admin/comments/moderate", {
    method: "POST",
    data: { repo: articleScope.repo.name, discussionId: "D_sample", action: "lock", reason: "RESOLVED" },
  });
  assert.equal(lockRes.status, 200);
  const minRes = await request("/api/admin/comments/moderate", {
    method: "POST",
    data: { repo: articleScope.repo.name, discussionId: "D_sample", commentId: "DC_1", action: "minimize", reason: "SPAM" },
  });
  assert.equal(minRes.status, 200);
  const locked = await request("/api/admin/comments?scope=locked").then((r) => r.json());
  assert.equal(locked.discussions.length, 1);
  assert.equal(locked.discussions[0].locked, true);
  assert.equal(locked.discussions[0].comments[0].isMinimized, true);

  // 批量解锁与批量锁定讨论主题
  await env.LOCAL_COMMENTS.put("thread:D_sample_2", JSON.stringify({
    id: "D_sample_2", title: "第二条讨论", url: "https://github.com/example/discussions/2",
    locked: false, repository: { id: articleScope.repo.id }, category: { id: articleScope.category.id }, comments: [],
  }));
  const batchLock = await request("/api/admin/comments/batch", {
    method: "POST",
    data: {
      action: "lock", reason: "OFF_TOPIC",
      items: [
        { repo: articleScope.repo.name, discussionId: "D_sample" },
        { repo: articleScope.repo.name, discussionId: "D_sample_2" },
      ],
    },
  });
  assert.equal(batchLock.status, 200);
  assert.equal((await request("/api/admin/comments?scope=locked").then((r) => r.json())).discussions.length, 2);
  const batchUnlock = await request("/api/admin/comments/batch", {
    method: "POST",
    data: {
      action: "unlock",
      items: [
        { repo: articleScope.repo.name, discussionId: "D_sample" },
        { repo: articleScope.repo.name, discussionId: "D_sample_2" },
      ],
    },
  });
  assert.equal(batchUnlock.status, 200);
  assert.equal((await request("/api/admin/comments?scope=locked").then((r) => r.json())).discussions.length, 0);
  await flush();
  const { logs } = await request("/api/admin/audit?resource=comments").then((r) => r.json());
  assert.equal(logs.find(({ action }) => action === "lock")?.summary, "RESOLVED");
  assert.equal(logs.find(({ action }) => action === "batch-lock")?.summary, "OFF_TOPIC");
});

test("系统运维健康状态、清理动作与操作审计日志", async () => {
  const { request, env, flush } = await fixture();
  const oldTime = Date.now() - 10 * 86_400_000;
  env.AUTH_DB.sqlite.prepare("INSERT INTO sessions VALUES (?, 'reader', 'expired-fam', 'website', '', ?, ?, NULL)")
    .run(await hash(randomToken()), oldTime, oldTime + 1000);
  env.ANALYTICS_DB.sqlite.prepare("INSERT INTO analytics_events (session_id, event_type, content_type, content_id, stat_date, created_at) VALUES ('00000000-0000-4000-8000-000000000001', 'visit', '', '', '2026-01-01', ?)")
    .run(oldTime);

  const system = await request("/api/admin/system").then((r) => r.json());
  assert.equal(system.website.version, "1.2.3");
  assert.equal(system.website.changelogInSync, true);
  assert.equal(system.website.novelVault.ok, true);
  assert.equal(system.authDb.ok, true);
  assert.equal(system.authDb.expiredSessions, 1);
  assert.equal(system.analyticsDb.ok, true);
  assert.equal(system.kv.siteConfigMode, "dedicated");
  assert.equal(system.github.mode, "local");

  for (const action of ["purge-github-cache", "cleanup-analytics", "cleanup-auth"]) {
    const res = await request("/api/admin/system/actions", { method: "POST", data: { action } });
    assert.equal(res.status, 200, action);
  }
  assert.equal((await request("/api/admin/system/actions", { method: "POST", data: { action: "unknown" } })).status, 400);
  assert.equal(env.AUTH_DB.sqlite.prepare("SELECT count(*) AS n FROM sessions WHERE family = 'expired-fam'").get().n, 0);

  await request("/api/admin/users/policy", { method: "PATCH", data: { defaultCanReadNovel: false } });
  await flush();
  const allLogs = await request("/api/admin/audit").then((r) => r.json());
  assert.ok(allLogs.total >= 4);
  const sysLogs = await request("/api/admin/audit?resource=system").then((r) => r.json());
  assert.equal(sysLogs.total, 3);
  assert.equal(sysLogs.logs[0].actorLogin, "owner");
  const userLogs = await request("/api/admin/audit?resource=users").then((r) => r.json());
  assert.equal(userLogs.total, 1);
  assert.equal((await request("/api/admin/audit?resource=invalid")).status, 400);
});

test("后台游戏房间管理：列表统计、详情、运维动作、批量清理与审计日志", async () => {
  const { request, env, flush } = await fixture();
  assert.equal((await request("/api/admin/games", { user: "reader" })).status, 403);

  // 创建一个阿瓦隆和一个雾港房间
  const roomA = await env.GAME_ROOMS.getByName("room:ABCDEF23").create("ABCDEF23", "avalon", { profileSource: "anonymous" });
  const peerA = await env.GAME_ROOMS.getByName("room:ABCDEF23").join("avalon", { profileSource: "anonymous" });
  const roomB = await env.GAME_ROOMS.getByName("room:WXYZ4567").create("WXYZ4567", "fogport", { profileSource: "anonymous" });
  assert.equal(roomA.code, "ABCDEF23");
  assert.equal(roomB.code, "WXYZ4567");

  const list = await request("/api/admin/games").then((r) => r.json());
  assert.equal(list.stats.activeRooms, 2);
  assert.equal(list.stats.idleRooms, 2);
  assert.equal(list.stats.totalPlayers, 3);
  assert.equal(list.byGame.avalon, 1);
  assert.equal(list.byGame.fogport, 1);
  assert.equal(list.counts.lobby, 2);

  const fogOnly = await request("/api/admin/games?game=fogport").then((r) => r.json());
  assert.equal(fogOnly.rooms.length, 1);
  assert.equal(fogOnly.rooms[0].code, "WXYZ4567");

  const detail = await request("/api/admin/games/rooms/ABCDEF23").then((r) => r.json());
  assert.equal(detail.room.code, "ABCDEF23");
  assert.equal(detail.room.players.length, 2);
  assert.equal("tokenHash" in detail.room.players[0], false);

  const hostRes = await request("/api/admin/games/rooms/ABCDEF23/actions", {
    method: "POST",
    data: { action: "transfer-host", playerId: peerA.playerId },
  });
  assert.equal(hostRes.status, 200);
  assert.equal((await hostRes.json()).room.hostId, peerA.playerId);

  // 非对局态结束对局应返回 409 ROOM_PHASE_CONFLICT
  const badEnd = await request("/api/admin/games/rooms/ABCDEF23/actions", {
    method: "POST",
    data: { action: "end" },
  });
  assert.equal(badEnd.status, 409);
  assert.equal((await badEnd.json()).error, "ROOM_PHASE_CONFLICT");

  const kickRes = await request("/api/admin/games/rooms/ABCDEF23/actions", {
    method: "POST",
    data: { action: "kick", playerId: peerA.playerId },
  });
  assert.equal(kickRes.status, 200);
  const kickPayload = await kickRes.json();
  assert.equal(kickPayload.dissolved, false);
  assert.equal(kickPayload.room.players.length, 1);

  const delRes = await request("/api/admin/games/rooms/ABCDEF23", { method: "DELETE", data: {} });
  assert.equal(delRes.status, 200);
  assert.equal((await request("/api/admin/games/rooms/ABCDEF23")).status, 404);

  const cleanupRes = await request("/api/admin/games/batch", {
    method: "POST",
    data: { action: "cleanup-idle" },
  });
  assert.equal(cleanupRes.status, 200);
  assert.equal((await cleanupRes.json()).dissolvedCount, 1);
  assert.equal((await request("/api/admin/games").then((r) => r.json())).stats.activeRooms, 0);

  await flush();
  const gameLogs = await request("/api/admin/audit?resource=games").then((r) => r.json());
  assert.equal(gameLogs.total, 4);
  assert.deepEqual(
    gameLogs.logs.map((entry) => entry.action),
    ["cleanup-idle", "dissolve", "kick", "transfer-host"],
  );
});

test("测试环境动态解析讨论仓库：评论治理、配额查询与清理缓存", async () => {
  const { handleAdminComments } = await import("../../workers/api/comments/admin.js");
  const { handleAdminSystem } = await import("../../workers/api/admin/system.js");
  const { env } = await fixture();
  const resolveAuthors = async (actors) => {
    assert.deepEqual(actors, [{ providerUserId: "123", login: "tester" }]);
    return { "id:123": { displayName: "测试作者" } };
  };
  // Worker RPC exposes the method directly and does not implement Function.prototype.call.
  Object.defineProperty(resolveAuthors, "call", { value: undefined });
  const testEnv = {
    ...env,
    LOCAL_COMMENTS: undefined,
    MORI_COMMENT_AUTH: { resolveAuthors },
    MORI_ENV: "test",
    MORI_TEST_DISCUSSION_REPO: "KoMoriSam/mori-test-discussions",
  };
  const mutations = [];
  const createClient = async (_env, repository) => {
    assert.equal(repository, "KoMoriSam/mori-test-discussions");
    return {
      async graphql(query) {
        if (query.includes("discussionCategories")) {
          return {
            repository: {
              id: "R_test_repo_1",
              nameWithOwner: "KoMoriSam/mori-test-discussions",
              isPrivate: true,
              hasDiscussionsEnabled: true,
              discussionCategories: {
                nodes: [
                  { id: "DIC_test_general", name: "General" },
                  { id: "DIC_test_ideas", name: "Ideas" },
                ],
              },
            },
          };
        }
        if (query.includes("AdminDiscussions")) {
          return {
            repository: {
              discussions: {
                nodes: [{
                  id: "D_test_1",
                  title: "测试环境文章讨论",
                  url: "https://github.com/KoMoriSam/mori-test-discussions/discussions/1",
                  locked: false,
                  updatedAt: "2026-11-26T00:00:00.000Z",
                  category: { id: "DIC_test_general", name: "General" },
                  comments: {
                    totalCount: 1,
                    nodes: [{
                      id: "DC_test_1",
                      body: "测试评论内容",
                      createdAt: "2026-11-26T00:00:00.000Z",
                      isMinimized: false,
                      minimizedReason: null,
                      author: { databaseId: 123, login: "tester", avatarUrl: "" },
                    }],
                  },
                }],
              },
            },
          };
        }
        if (query.includes("AdminRateLimit")) {
          return { rateLimit: { limit: 5000, remaining: 4990, used: 10, resetAt: "2026-11-26T01:00:00Z" } };
        }
        throw new Error("Unexpected query: " + query);
      },
    };
  };
  const userGraphql = async (query, variables) => {
    if (query.includes("DiscussionModerationPermission")) {
      return { repository: { id: "R_test_repo_1", viewerPermission: "ADMIN" } };
    }
    mutations.push({ query, variables });
    return { lockLockable: { clientMutationId: variables.input.clientMutationId } };
  };

  const listRes = await handleAdminComments(
    testEnv, "GET", [], new URL("https://test.dev.komori.cc/api/admin/comments"), "tok", null, { createClient },
  );
  assert.equal(listRes.status, 200);
  const listData = await listRes.json();
  assert.equal(listData.mode, "github");
  assert.equal(listData.counts.all, 1);
  assert.equal(listData.discussions[0].repo, "KoMoriSam/mori-test-discussions");
  assert.equal(listData.discussions[0].comments[0].displayName, "测试作者");

  const modRes = await handleAdminComments(
    testEnv, "POST", ["moderate"], new URL("https://test.dev.komori.cc/api/admin/comments/moderate"), "tok",
    { repo: "KoMoriSam/mori-test-discussions", discussionId: "D_test_1", action: "lock", reason: "RESOLVED" },
    { createClient, userGraphql },
  );
  assert.equal(modRes.status, 200);
  assert.equal(mutations.length, 1);

  const batchRes = await handleAdminComments(
    testEnv, "POST", ["batch"], new URL("https://test.dev.komori.cc/api/admin/comments/batch"), "tok",
    { action: "unlock", items: [{ repo: "KoMoriSam/mori-test-discussions", discussionId: "D_test_1" }] },
    { createClient, userGraphql },
  );
  assert.equal(batchRes.status, 200);
  assert.equal((await batchRes.json()).updated, 1);

  const sysRes = await handleAdminSystem(testEnv, "GET", [], null, { createClient });
  assert.equal(sysRes.status, 200);
  const sysData = await sysRes.json();
  assert.equal(sysData.github.ok, true);
  assert.equal(sysData.github.remaining, 4990);

  const purgeRes = await handleAdminSystem(testEnv, "POST", ["actions"], { action: "purge-github-cache" }, { createClient });
  assert.equal(purgeRes.status, 200);
  assert.equal((await purgeRes.json()).purged, 4);

  const brokenClient = async () => { throw new Error("GitHub unavailable"); };
  const brokenComments = await handleAdminComments(
    testEnv, "GET", [], new URL("https://test.dev.komori.cc/api/admin/comments"), "tok", null, { createClient: brokenClient },
  );
  assert.equal(brokenComments.status, 503);
  assert.equal((await brokenComments.json()).error, "GITHUB_UNAVAILABLE");

  const brokenSys = await handleAdminSystem(testEnv, "GET", [], null, { createClient: brokenClient });
  assert.equal(brokenSys.status, 200);
  assert.equal((await brokenSys.json()).github.ok, false);

  const brokenPurge = await handleAdminSystem(testEnv, "POST", ["actions"], { action: "purge-github-cache" }, { createClient: brokenClient });
  assert.equal(brokenPurge.status, 503);
  assert.equal((await brokenPurge.json()).error, "GITHUB_UNAVAILABLE");
});

test("首页轮播配置校验、多语文案与旧格式自动迁移、缩放与拍摄日期", async () => {
  const { resolveSlideLocalizedText, slideImageStyle, slideYearOf } = await import("../../shared/media.js");
  const { request } = await fixture();

  // 旧格式（legacy banner 路径 + 字符串文案 + year 数值 + 无 scale）自动迁移
  const migrated = validateSiteConfig({
    homeSlides: {
      intervalMs: 8000,
      order: "sequential",
      items: [
        {
          id: "ginkgo",
          enabled: true,
          src: "/assets/images/banners/ginkgo_leaves.jpg",
          location: "",
          description: "",
          year: 2023,
          focusX: 43,
          focusY: 50,
        },
        {
          id: "remote-photo",
          enabled: true,
          src: "https://cdn.example.com/photo.webp",
          location: { "zh-CN": "远方", en: "Faraway" },
          description: { "zh-CN": "外部 HTTPS 照片", en: "External HTTPS photo" },
          shotDate: "2024-10-15",
          focusX: 60,
          focusY: 35,
          scale: 135,
        },
      ],
    },
  });
  assert.equal(migrated.homeSlides.items[0].src, "/api/media/slides/ginkgo.webp");
  assert.deepEqual(migrated.homeSlides.items[0].location, {});
  assert.deepEqual(migrated.homeSlides.items[0].description, {});
  assert.equal(migrated.homeSlides.items[0].shotDate, "2023");
  assert.equal(migrated.homeSlides.items[0].scale, 100);
  assert.equal(slideYearOf(migrated.homeSlides.items[1].shotDate), "2024");
  assert.equal(resolveSlideLocalizedText(migrated.homeSlides.items[1].location, "zh-CN"), "远方");
  assert.equal(resolveSlideLocalizedText(migrated.homeSlides.items[1].location, "fr"), "Faraway");
  assert.equal(resolveSlideLocalizedText({}, "en", "Kunming"), "Kunming");
  assert.deepEqual(slideImageStyle(migrated.homeSlides.items[0]), { objectPosition: "43% 50%" });
  assert.deepEqual(slideImageStyle(migrated.homeSlides.items[1]), {
    objectPosition: "60% 35%",
    transformOrigin: "60% 35%",
    transform: "scale(1.35)",
  });

  const validItem = migrated.homeSlides.items[0];
  for (const bad of [
    { homeSlides: { intervalMs: 1000, order: "shuffle", items: [validItem] } },
    { homeSlides: { intervalMs: 60_000, order: "shuffle", items: [validItem] } },
    { homeSlides: { intervalMs: 6000, order: "random", items: [validItem] } },
    { homeSlides: { intervalMs: 6000, order: "shuffle", items: [{ ...validItem, src: "javascript:alert(1)" }] } },
    { homeSlides: { intervalMs: 6000, order: "shuffle", items: [{ ...validItem, src: "http://example.com/a.webp" }] } },
    { homeSlides: { intervalMs: 6000, order: "shuffle", items: [{ ...validItem, src: "/api/media/../secret.webp" }] } },
    { homeSlides: { intervalMs: 6000, order: "shuffle", items: [{ ...validItem, focusX: 101 }] } },
    { homeSlides: { intervalMs: 6000, order: "shuffle", items: [{ ...validItem, scale: 99 }] } },
    { homeSlides: { intervalMs: 6000, order: "shuffle", items: [{ ...validItem, scale: 251 }] } },
    { homeSlides: { intervalMs: 6000, order: "shuffle", items: [{ ...validItem, shotDate: "1899-01-01" }] } },
    { homeSlides: { intervalMs: 6000, order: "shuffle", items: [{ ...validItem, shotDate: "2024-02-31" }] } },
    { homeSlides: { intervalMs: 6000, order: "shuffle", items: [{ ...validItem, location: { ja: "東京" } }] } },
    { homeSlides: { intervalMs: 6000, order: "shuffle", items: [validItem, { ...validItem, src: "/api/media/slides/pavilion.webp" }] } },
  ]) {
    assert.throws(() => validateSiteConfig(bad), TypeError);
  }

  const saved = await request("/api/admin/site-config", {
    method: "PUT",
    data: {
      expectedUpdatedAt: null,
      overrides: {
        homeSlides: {
          intervalMs: 8000,
          order: "sequential",
          items: [
            { ...validItem, src: "/assets/images/banners/ginkgo_leaves.jpg", shotDate: null },
            migrated.homeSlides.items[1],
          ],
        },
      },
    },
  });
  assert.equal(saved.status, 200);
  const publicConfig = await request("/api/site-config").then((r) => r.json());
  assert.equal(publicConfig.overrides.homeSlides.items[0].src, "/api/media/slides/ginkgo.webp");
  assert.equal(publicConfig.overrides.homeSlides.items[0].shotDate, null);
  assert.equal(publicConfig.overrides.homeSlides.items[1].scale, 135);
});

test("R2 公开媒体上传、魔数校验、防滥用限流、配额上限、引用保护与清理审计", async () => {
  const { request, rawFetch, env, flush } = await fixture();
  const fakeWebp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20]);
  const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
  const fakeJpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01]);
  const upload = (bytes, name, contentType, opts = {}) => rawFetch("/api/admin/media", {
    method: "POST",
    body: bytes,
    headers: {
      "Content-Type": contentType,
      "X-Media-Name": encodeURIComponent(name),
      "X-Media-Size": String(opts.declaredSize ?? bytes.byteLength),
    },
    ...opts,
  });

  // 权限边界：非站长（含普通管理员）禁止访问媒体管理
  assert.equal((await request("/api/admin/media", { user: "reader" })).status, 403);
  assert.equal((await upload(fakeWebp, "photo.webp", "image/webp", { user: "reader" })).status, 403);
  assert.equal((await request("/api/admin/users/reader", { method: "PATCH", data: { role: "admin" } })).status, 200);
  assert.equal((await request("/api/admin/media", { user: "reader" })).status, 403);
  assert.equal((await upload(fakeWebp, "photo.webp", "image/webp", { user: "reader" })).status, 403);

  // 格式、魔数与大小校验
  const svgRes = await upload(new TextEncoder().encode("<svg></svg>"), "evil.svg", "image/svg+xml");
  assert.equal(svgRes.status, 415);
  assert.equal((await svgRes.json()).error, "MEDIA_UNSUPPORTED_TYPE");

  const spoofRes = await upload(new TextEncoder().encode("<html><script>alert(1)</script></html>"), "fake.webp", "image/webp");
  assert.equal(spoofRes.status, 400);
  assert.equal((await spoofRes.json()).error, "MEDIA_INVALID_FILE");

  const oversizedRes = await upload(fakeWebp, "huge.webp", "image/webp", { declaredSize: 6 * 1024 * 1024 });
  assert.equal(oversizedRes.status, 413);
  assert.equal((await oversizedRes.json()).error, "MEDIA_TOO_LARGE");

  // 正常上传与内容去重
  const firstUpload = await upload(fakeWebp, "autumn.webp", "image/webp");
  assert.equal(firstUpload.status, 201);
  const webpMeta = await firstUpload.json();
  assert.equal(webpMeta.deduplicated, false);
  assert.match(webpMeta.key, /^slides\/[a-f0-9]{24}\.webp$/);
  assert.equal(webpMeta.url, "/api/media/" + webpMeta.key);

  const dupUpload = await upload(fakeWebp, "copy.webp", "image/webp");
  assert.equal(dupUpload.status, 200);
  const dupMeta = await dupUpload.json();
  assert.equal(dupMeta.deduplicated, true);
  assert.equal(dupMeta.key, webpMeta.key);

  const pngMeta = await upload(fakePng, "park.png", "image/png").then((r) => {
    assert.equal(r.status, 201);
    return r.json();
  });
  const jpgMeta = await upload(fakeJpg, "hutong.jpg", "image/jpeg").then((r) => {
    assert.equal(r.status, 201);
    return r.json();
  });

  // 公开媒体读取、安全响应头、ETag 304 与非法路径拒绝
  const publicRes = await rawFetch(webpMeta.url, { user: null });
  assert.equal(publicRes.status, 200);
  assert.equal(publicRes.headers.get("Content-Type"), "image/webp");
  assert.equal(publicRes.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(publicRes.headers.get("Content-Security-Policy"), "default-src 'none'; sandbox");
  assert.equal(publicRes.headers.get("Cross-Origin-Resource-Policy"), "same-site");
  assert.equal(publicRes.headers.get("Cache-Control"), "public, max-age=31536000, immutable");
  const etag = publicRes.headers.get("ETag");
  assert.ok(etag);
  const notModified = await rawFetch(webpMeta.url, { user: null, headers: { "If-None-Match": etag } });
  assert.equal(notModified.status, 304);
  const headRes = await rawFetch(webpMeta.url, { user: null, method: "HEAD" });
  assert.equal(headRes.status, 200);
  assert.equal((await request("/api/media/slides/evil.svg", { user: null })).status, 404);
  assert.equal((await request("/api/media/other/file.webp", { user: null })).status, 404);

  // 上传与读取限流保护
  const originalUploadLimiter = env.MEDIA_UPLOAD_LIMIT;
  env.MEDIA_UPLOAD_LIMIT = { async limit() { return { success: false }; } };
  const limitedUpload = await upload(fakeWebp, "again.webp", "image/webp");
  assert.equal(limitedUpload.status, 429);
  assert.equal((await limitedUpload.json()).error, "MEDIA_RATE_LIMITED");
  env.MEDIA_UPLOAD_LIMIT = originalUploadLimiter;

  const originalReadLimiter = env.MEDIA_READ_LIMIT;
  env.MEDIA_READ_LIMIT = { async limit() { return { success: false }; } };
  const limitedRead = await rawFetch(webpMeta.url, { user: null });
  assert.equal(limitedRead.status, 429);
  env.MEDIA_READ_LIMIT = originalReadLimiter;

  // 引用保护：已保存配置引用的图片禁止删除，未引用图片支持单删与一键清理
  assert.equal((await request("/api/admin/site-config", {
    method: "PUT",
    data: {
      expectedUpdatedAt: null,
      overrides: {
        homeSlides: {
          intervalMs: 6000,
          order: "shuffle",
          items: [{
            id: "uploaded-one",
            enabled: true,
            src: webpMeta.url,
            location: { "zh-CN": "银杏大道", en: "Ginkgo Avenue" },
            description: { "zh-CN": "新上传照片", en: "Newly uploaded photo" },
            shotDate: "2026-11-26",
            focusX: 43,
            focusY: 50,
            scale: 115,
          }],
        },
      },
    },
  })).status, 200);

  const list = await request("/api/admin/media").then((r) => r.json());
  assert.equal(list.totalCount, 3);
  assert.equal(list.unusedCount, 2);
  assert.equal(list.items.find((i) => i.key === webpMeta.key).inUse, true);
  assert.equal(list.items.find((i) => i.key === pngMeta.key).inUse, false);

  const delInUse = await request("/api/admin/media/" + encodeURIComponent(webpMeta.key.slice("slides/".length)), {
    method: "DELETE",
    data: {},
  });
  assert.equal(delInUse.status, 409);
  assert.equal((await delInUse.json()).error, "MEDIA_IN_USE");

  const delUnused = await request("/api/admin/media/" + encodeURIComponent(pngMeta.key.slice("slides/".length)), {
    method: "DELETE",
    data: {},
  });
  assert.equal(delUnused.status, 200);
  assert.equal(await env.MEDIA_BUCKET.head(pngMeta.key), null);

  const cleaned = await request("/api/admin/media/cleanup", { method: "POST", data: {} }).then((r) => r.json());
  assert.equal(cleaned.deletedCount, 1);
  assert.deepEqual(cleaned.keys, [jpgMeta.key]);
  assert.ok(await env.MEDIA_BUCKET.head(webpMeta.key));

  // 系统健康检查包含 MEDIA_BUCKET 状态，审计日志记录媒体操作
  const system = await request("/api/admin/system").then((r) => r.json());
  assert.equal(system.mediaBucket.ok, true);
  assert.equal(system.mediaBucket.count, 1);
  assert.equal(system.mediaBucket.totalBytes, fakeWebp.byteLength);

  await flush();
  const mediaLogs = await request("/api/admin/audit?resource=media").then((r) => r.json());
  assert.ok(mediaLogs.total >= 5);
  assert.ok(mediaLogs.logs.some((log) => log.action === "upload"));
  assert.ok(mediaLogs.logs.some((log) => log.action === "delete"));
  assert.ok(mediaLogs.logs.some((log) => log.action === "cleanup"));

  // 存储桶配额上限（200 个对象）
  for (let i = 0; i < 199; i++) {
    await env.MEDIA_BUCKET.put(`slides/quota-${String(i).padStart(3, "0")}.webp`, fakeWebp);
  }
  const uniqueWebp = new Uint8Array([...fakeWebp, 0x01, 0x02, 0x03]);
  const quotaRes = await upload(uniqueWebp, "over-quota.webp", "image/webp");
  assert.equal(quotaRes.status, 409);
  assert.equal((await quotaRes.json()).error, "MEDIA_QUOTA_EXCEEDED");
});

test("用户与审计日志服务端白名单排序与参数校验", async () => {
  const { request, env } = await fixture();
  const now = Date.now();
  env.AUTH_DB.sqlite
    .prepare("INSERT INTO users (id, name, avatar_url, status, role, can_read_novel, created_at) VALUES ('alpha', 'Alpha', '', 'disabled', 'user', 0, ?)")
    .run(now - 5000);
  env.AUTH_DB.sqlite
    .prepare("INSERT INTO identities (provider, provider_user_id, user_id, login) VALUES ('github', '3001', 'alpha', 'alpha')")
    .run();

  const byAccountAsc = await request("/api/admin/users?sort=account&dir=asc").then((r) => r.json());
  assert.equal(byAccountAsc.users[0].id, "alpha");

  const byRoleDesc = await request("/api/admin/users?sort=role&dir=desc").then((r) => r.json());
  assert.equal(byRoleDesc.users[0].id, "owner");
  assert.equal(byRoleDesc.users.at(-1).id, "alpha");

  const byStatusAsc = await request("/api/admin/users?sort=status&dir=asc").then((r) => r.json());
  assert.equal(byStatusAsc.users[0].id, "alpha");

  assert.equal((await request("/api/admin/users?sort=invalid&dir=asc")).status, 400);
  assert.equal((await request("/api/admin/users?sort=account&dir=sideways")).status, 400);

  env.AUTH_DB.sqlite
    .prepare("INSERT INTO admin_audit_logs VALUES ('a1', 'owner', 'zoe', 'update', 'users', 'u1', 'first', ?)")
    .run(now - 2000);
  env.AUTH_DB.sqlite
    .prepare("INSERT INTO admin_audit_logs VALUES ('a2', 'owner', 'amy', 'create', 'announcements', 'n1', 'second', ?)")
    .run(now - 1000);

  const auditByActorAsc = await request("/api/admin/audit?sort=actor&dir=asc").then((r) => r.json());
  assert.equal(auditByActorAsc.logs[0].actorLogin, "amy");

  const auditByResourceDesc = await request("/api/admin/audit?sort=resource&dir=desc").then((r) => r.json());
  assert.equal(auditByResourceDesc.logs[0].resource, "users");

  assert.equal((await request("/api/admin/audit?sort=invalid&dir=asc")).status, 400);
  assert.equal((await request("/api/admin/audit?sort=actor&dir=down")).status, 400);
});

test("专属 UID 分配、预留号段保护、老用户手动指定、资料校验与排序搜索", async () => {
  const { request, env, tokens } = await fixture();
  const now = Date.now();
  // 额外创建一个普通管理员与老用户（未分配 UID）
  const staffToken = randomToken();
  tokens.staff = staffToken;
  env.AUTH_DB.sqlite.prepare("INSERT INTO users (id, name, email, email_verified_at, avatar_url, role, can_read_novel, created_at) VALUES ('staff', 'Staff', 'staff@example.com', ?, '', 'admin', 1, ?)").run(now - 3000, now - 3000);
  env.AUTH_DB.sqlite.prepare("INSERT INTO identities (provider, provider_user_id, user_id, login) VALUES ('github', '2001', 'staff', 'staff')").run();
  env.AUTH_DB.sqlite.prepare("INSERT INTO sessions VALUES (?, 'staff', 'staff', 'website', '', ?, ?, NULL)").run(await hash(staffToken), now, now + 120_000);

  // 1. 首次读取用户列表：主站长自动认领 UID 1，其余已注册老用户保留 uid=null 待手动指定
  assert.equal(formatUid(1), "#1");
  assert.equal(formatUid(53), "#53");
  assert.equal(formatUid(null), "");
  assert.equal(parseUidQuery("UID 1"), 1);
  assert.equal(parseUidQuery("53"), 53);
  assert.equal(parseUidQuery("#7"), 7);
  const initial = await request("/api/admin/users?sort=uid&dir=asc").then((r) => r.json());
  const ownerRow = initial.users.find((u) => u.id === "owner");
  const readerRow = initial.users.find((u) => u.id === "reader");
  const staffRow = initial.users.find((u) => u.id === "staff");
  assert.equal(ownerRow.uid, 1);
  assert.equal(readerRow.uid, null);
  assert.equal(staffRow.uid, null);
  assert.equal(initial.users[0].id, "owner");
  assert.equal(initial.stats.unassignedUid, 2);
  assert.equal(initial.policy.canEditUid, true);

  // 2. 普通管理员无权查看预留号池、分配 UID 或修改资料，且列表/详情按角色视角收敛私密字段与号段计数
  assert.equal((await request("/api/admin/users/uid-pool", { user: "staff" })).status, 403);
  assert.equal((await request("/api/admin/users/reader/uid", { user: "staff", method: "PATCH", data: { uid: 7 } })).status, 403);
  assert.equal((await request("/api/admin/users/reader/profile", { user: "staff", method: "PATCH", data: { nickname: "Nope" } })).status, 403);
  const staffList = await request("/api/admin/users", { user: "staff" }).then((r) => r.json());
  assert.equal(staffList.policy.canEditUid, false);
  assert.equal(staffList.policy.canEditProfile, false);
  assert.equal("unassignedUid" in staffList.stats, false);
  assert.equal("reservedUid" in staffList.stats, false);
  for (const row of staffList.users) {
    assert.equal("email" in row, false);
    assert.equal("adminNote" in row, false);
    assert.equal("providerUserId" in row, false);
  }
  const staffReaderDetail = await request("/api/admin/users/reader/sessions", { user: "staff" }).then((r) => r.json());
  assert.equal("email" in staffReaderDetail.user, false);
  assert.equal("adminNote" in staffReaderDetail.user, false);
  assert.equal("providerUserId" in staffReaderDetail.user, false);

  // 3. 站长查看 2-50 预留号池，并手动为老用户指定 #7
  const pool0 = await request("/api/admin/users/uid-pool").then((r) => r.json());
  assert.equal(pool0.min, 2);
  assert.equal(pool0.max, 50);
  assert.equal(pool0.total, 49);
  assert.equal(pool0.availableCount, 49);
  assert.equal(pool0.nextAutoUid, 51);

  const assign7 = await request("/api/admin/users/reader/uid", { method: "PATCH", data: { uid: 7 } });
  assert.equal(assign7.status, 200);
  assert.equal((await assign7.json()).uid, 7);

  // 4. UID #1 严格保护 & 冲突返回占用者信息
  assert.equal((await request("/api/admin/users/staff/uid", { method: "PATCH", data: { uid: 1 } })).status, 403);
  assert.equal((await request("/api/admin/users/owner/uid", { method: "PATCH", data: { uid: 2 } })).status, 403);
  assert.equal((await request("/api/admin/users/staff/uid", { method: "PATCH", data: { uid: 0 } })).status, 400);
  const conflictRes = await request("/api/admin/users/staff/uid", { method: "PATCH", data: { uid: 7 } });
  assert.equal(conflictRes.status, 409);
  const conflictBody = await conflictRes.json();
  assert.equal(conflictBody.error, "UID_TAKEN");
  assert.equal(conflictBody.holder.id, "reader");

  // 5. 支持手动指定 51+ 空闲靓号（如 #52），且不拉高 next_auto_uid；新注册用户顺序拿到 #51 并自动跳过 #52 拿到 #53
  assert.equal((await request("/api/admin/users/staff/uid", { method: "PATCH", data: { uid: 52 } })).status, 200);
  const pool1 = await request("/api/admin/users/uid-pool").then((r) => r.json());
  assert.equal(pool1.occupiedCount, 1);
  assert.equal(pool1.nextAutoUid, 51);

  const newA = await createUserWithUid(env, { id: "new-a", name: "New A", providerUserId: "9001", login: "new-a", now });
  const newB = await createUserWithUid(env, { id: "new-b", name: "New B", providerUserId: "9002", login: "new-b", now: now + 1 });
  assert.equal(newA.uid, 51);
  assert.equal(newB.uid, 53);

  // 6. 将预留号 #7 退回自动号段：reader 拿到 #54，#7 立即释放回预留号池
  const reclaimRes = await request("/api/admin/users/reader/uid", { method: "PATCH", data: { mode: "auto" } });
  assert.equal(reclaimRes.status, 200);
  assert.equal((await reclaimRes.json()).uid, 54);
  const pool2 = await request("/api/admin/users/uid-pool").then((r) => r.json());
  assert.equal(pool2.occupiedCount, 0);
  assert.equal(pool2.availableCount, 49);

  // 7. 站内资料编辑、保留用户名策略、唯一性约束、邮箱变更重置验证态与会话即时反映
  const ownerProfile = await request("/api/admin/users/owner/profile", {
    method: "PATCH",
    data: {
      nickname: "远方站长",
      username: "komori",
      email: "Owner@Komori.cc",
      bio: "远方之森作者",
      website: "https://komori.cc",
      location: "Shanghai",
      locale: "zh-CN",
      adminNote: "主站长账号",
    },
  });
  assert.equal(ownerProfile.status, 200);
  const sessionData = await request("/api/auth/session").then((r) => r.json());
  assert.equal(sessionData.profile.uid, 1);
  assert.equal(sessionData.profile.name, "远方站长");
  assert.equal(sessionData.profile.username, "komori");
  assert.equal(sessionData.profile.bio, "远方之森作者");

  // 非站长不可使用系统/品牌保留词，重复用户名（大小写不敏感）与重复邮箱返回 409
  assert.equal((await request("/api/admin/users/reader/profile", { method: "PATCH", data: { username: "admin" } })).status, 400);
  assert.equal((await request("/api/admin/users/reader/profile", { method: "PATCH", data: { username: "komori" } })).status, 400);
  assert.equal((await request("/api/admin/users/staff/profile", { method: "PATCH", data: { username: "forest_staff" } })).status, 200);
  assert.equal((await request("/api/admin/users/reader/profile", { method: "PATCH", data: { username: "FOREST_STAFF" } })).status, 409);
  assert.equal((await request("/api/admin/users/reader/profile", { method: "PATCH", data: { email: "owner@komori.cc" } })).status, 409);

  // 邮箱变更自动清空 email_verified_at
  env.AUTH_DB.sqlite.prepare("UPDATE users SET email_verified_at = ? WHERE id = 'owner'").run(now);
  assert.equal((await request("/api/admin/users/owner/profile", { method: "PATCH", data: { email: "new@komori.cc" } })).status, 200);
  assert.equal(env.AUTH_DB.sqlite.prepare("SELECT email_verified_at FROM users WHERE id = 'owner'").get().email_verified_at, null);

  // 8. UID 搜索、昵称/用户名搜索与排序、审计日志验证
  const byUidSearch = await request("/api/admin/users?q=%2354").then((r) => r.json());
  assert.deepEqual(byUidSearch.users.map((u) => u.id), ["reader"]);
  const byNickSearch = await request("/api/admin/users?q=" + encodeURIComponent("远方站长")).then((r) => r.json());
  assert.deepEqual(byNickSearch.users.map((u) => u.id), ["owner"]);
  const byUidDesc = await request("/api/admin/users?sort=uid&dir=desc").then((r) => r.json());
  assert.equal(byUidDesc.users[0].uid, 54);
  assert.equal(byUidDesc.users.at(-1).uid, 1);

  const auditLogs = await request("/api/admin/audit?resource=users").then((r) => r.json());
  assert.ok(auditLogs.logs.some((log) => log.action === "assign-uid" && log.summary.includes("7 -> 54")));
  assert.ok(auditLogs.logs.some((log) => log.action === "update-profile"));
});

test("用户账户中心：/account 壳子、自助资料与 30 天改名冷却期、会话管理和 R2 自定义头像防滥用", async () => {
  const { AVATAR_KEY_PATTERN, AVATAR_MAX_BYTES } = await import("../../shared/media.js");
  const { USERNAME_COOLDOWN_MS } = await import("../../shared/users.js");
  const { env, tokens, request } = await fixture();
  const now = Date.now();

  // 1. /account 私有壳子路由与安全回跳白名单
  assert.equal(returnPath("/account"), "/account");
  assert.equal(returnPath("/account/security"), "/account/security");
  const shellRes = await website.fetch(rawRequest("/account/security"), env);
  assert.equal(shellRes.status, 200);
  assert.equal(await shellRes.text(), "/account");
  assert.equal(shellRes.headers.get("X-Robots-Tag"), "noindex, nofollow");
  assert.equal(shellRes.headers.get("Cache-Control"), "private, no-store");

  // 2. 未登录拦截 & 登录后脱敏读取（不返回 adminNote / providerUserId）
  const anon = await website.fetch(rawRequest("/api/account"), env);
  assert.equal(anon.status, 401);
  env.AUTH_DB.sqlite
    .prepare("UPDATE users SET admin_note = 'internal secret', avatar_url = 'https://avatars.githubusercontent.com/u/4567', oauth_avatar_url = 'https://avatars.githubusercontent.com/u/4567' WHERE id = 'reader'")
    .run();
  const initial = await request("/api/account", { user: "reader" }).then((r) => r.json());
  assert.equal(initial.user.id, "reader");
  assert.equal(initial.user.hasOauthAvatar, true);
  assert.equal("adminNote" in initial.user, false);
  assert.equal("providerUserId" in initial.user, false);

  // 3. 越权字段拦截（不可自助修改 adminNote / role / uid）
  for (const forbidden of [{ adminNote: "hack" }, { role: "owner" }, { uid: 2 }]) {
    const res = await request("/api/account/profile", { user: "reader", method: "PATCH", data: forbidden });
    assert.equal(res.status, 400);
  }

  // 4. 站内用户名首次设置成功，随后进入 30 天改名冷却期
  const setFirst = await request("/api/account/profile", {
    user: "reader",
    method: "PATCH",
    data: { nickname: "林间读者", username: "forest_reader", bio: "喜欢读书", location: "Kunming", locale: "en" },
  });
  assert.equal(setFirst.status, 200);
  const firstBody = await setFirst.json();
  assert.equal(firstBody.user.username, "forest_reader");
  assert.ok(firstBody.user.usernameNextChangeAt > now);

  // 冷却期内再次修改或清空用户名被 429 拦截
  const secondChange = await request("/api/account/profile", {
    user: "reader",
    method: "PATCH",
    data: { username: "another_name" },
  });
  assert.equal(secondChange.status, 429);
  const secondBody = await secondChange.json();
  assert.equal(secondBody.error, "USERNAME_COOLDOWN");
  assert.ok(secondBody.nextAvailableAt > now);

  const clearAttempt = await request("/api/account/profile", {
    user: "reader",
    method: "PATCH",
    data: { username: "" },
  });
  assert.equal(clearAttempt.status, 429);

  // 冷却期内编辑其他资料字段（即使附带未变更的原 username）正常通过
  const editOther = await request("/api/account/profile", {
    user: "reader",
    method: "PATCH",
    data: { nickname: "远方读者", username: "forest_reader", website: "https://example.com" },
  });
  assert.equal(editOther.status, 200);
  assert.equal((await editOther.json()).user.nickname, "远方读者");

  // 站长后台修改不受冷却期限制
  const ownerOverride = await request("/api/admin/users/reader/profile", {
    method: "PATCH",
    data: { username: "staff_assigned" },
  });
  assert.equal(ownerOverride.status, 200);

  // 冷却期满 30 天后恢复自助改名
  env.AUTH_DB.sqlite
    .prepare("UPDATE users SET username_updated_at = ? WHERE id = 'reader'")
    .run(now - USERNAME_COOLDOWN_MS - 1000);
  const afterCooldown = await request("/api/account/profile", {
    user: "reader",
    method: "PATCH",
    data: { username: "forest_reader_2" },
  });
  assert.equal(afterCooldown.status, 200);
  assert.equal((await afterCooldown.json()).user.username, "forest_reader_2");

  // 5. 自助会话管理（禁止下线当前设备、单设备下线、跨用户隔离、下线全部其他设备）
  const extraTok1 = randomToken();
  const extraTok2 = randomToken();
  for (const [family, tok, device] of [
    ["reader-dev-1", extraTok1, "Firefox / Linux"],
    ["reader-dev-2", extraTok2, "Safari / iOS"],
  ]) {
    env.AUTH_DB.sqlite
      .prepare("INSERT INTO sessions VALUES (?, 'reader', ?, 'website', ?, ?, ?, NULL)")
      .run(await hash(tok), family, device, now - 1000, now + 120_000);
  }
  const selfRevoke = await request("/api/account/sessions/reader", { user: "reader", method: "DELETE" });
  assert.equal(selfRevoke.status, 403);
  const crossUserRevoke = await request("/api/account/sessions/owner", { user: "reader", method: "DELETE" });
  assert.equal(crossUserRevoke.status, 404);
  const revokeOne = await request("/api/account/sessions/reader-dev-1", { user: "reader", method: "DELETE" });
  assert.equal(revokeOne.status, 200);
  const revokeOthers = await request("/api/account/sessions/revoke-others", { user: "reader", method: "POST" });
  assert.equal(revokeOthers.status, 200);
  assert.equal((await revokeOthers.json()).revokedCount, 1);
  const afterSessions = await request("/api/account", { user: "reader" }).then((r) => r.json());
  assert.deepEqual(afterSessions.sessions.map((s) => s.family), ["reader"]);

  // 6. R2 自定义头像上传、校验、边缘读取、单活旧文件清理、轮播清理隔离、每日 5 次限额与恢复 GitHub 头像
  const makeWebp = (seedByte) => {
    const bytes = new Uint8Array(64);
    bytes.set([0x52, 0x49, 0x46, 0x46, 0x38, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20]);
    bytes.fill(seedByte, 16);
    return bytes;
  };
  const uploadAvatar = (bytes, { type = "image/webp", name = "avatar.webp", user = "reader", withOrigin = true } = {}) => {
    const headers = { "Content-Type": type, "X-Media-Name": name, "X-Media-Size": String(bytes.byteLength) };
    if (withOrigin) headers.Origin = origin;
    if (user) headers.Cookie = `${COOKIE.site}=${tokens[user]}`;
    return website.fetch(rawRequest("/api/account/avatar", { method: "POST", headers, body: bytes }), env);
  };

  assert.equal((await uploadAvatar(makeWebp(1), { user: null })).status, 401);
  assert.equal((await uploadAvatar(makeWebp(1), { withOrigin: false })).status, 403);
  assert.equal((await uploadAvatar(new TextEncoder().encode("<svg/>"), { type: "image/svg+xml", name: "x.svg" })).status, 415);
  assert.equal((await uploadAvatar(new Uint8Array(32), { type: "image/webp", name: "fake.webp" })).status, 400);
  assert.equal((await uploadAvatar(new Uint8Array(AVATAR_MAX_BYTES + 1), { type: "image/webp", name: "big.webp" })).status, 413);

  const up1 = await uploadAvatar(makeWebp(10));
  assert.equal(up1.status, 201);
  const up1Body = await up1.json();
  assert.match(up1Body.key, AVATAR_KEY_PATTERN);
  assert.ok(!up1Body.key.includes("reader"));
  assert.equal(up1Body.avatarSource, "custom");

  // 通过公开媒体路由可读且带 immutable 与安全响应头
  const mediaRes = await website.fetch(rawRequest(up1Body.avatarUrl), env);
  assert.equal(mediaRes.status, 200);
  assert.equal(mediaRes.headers.get("Cache-Control"), "public, max-age=31536000, immutable");
  assert.equal(mediaRes.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(mediaRes.headers.get("Content-Security-Policy"), "default-src 'none'; sandbox");
  assert.equal(mediaRes.headers.get("Cross-Origin-Resource-Policy"), "same-site");

  // 上传第二个头像自动删除第一个旧对象（单用户单活对象）
  const up2 = await uploadAvatar(makeWebp(20));
  assert.equal(up2.status, 201);
  const up2Body = await up2.json();
  assert.notEqual(up2Body.key, up1Body.key);
  assert.equal(await env.MEDIA_BUCKET.head(up1Body.key), null);
  assert.ok(await env.MEDIA_BUCKET.head(up2Body.key));

  // 首页轮播清理绝不误删 avatars/ 对象
  const slideCleanup = await request("/api/admin/media/cleanup", { method: "POST", data: {} });
  assert.equal(slideCleanup.status, 200);
  assert.ok(await env.MEDIA_BUCKET.head(up2Body.key));

  // 每日 5 次配额（已用 2 次，再传 3 次后第 6 次触发 429 AVATAR_DAILY_LIMIT）
  for (const seed of [30, 40, 50]) {
    assert.equal((await uploadAvatar(makeWebp(seed))).status, 201);
  }
  const overDaily = await uploadAvatar(makeWebp(60));
  assert.equal(overDaily.status, 429);
  assert.equal((await overDaily.json()).error, "AVATAR_DAILY_LIMIT");

  // 移除头像：清空 avatar_url / oauth_avatar_url 并清理用户全部 R2 头像对象
  const resetRes = await request("/api/account/avatar", { user: "reader", method: "DELETE" });
  assert.equal(resetRes.status, 200);
  const resetBody = await resetRes.json();
  assert.equal(resetBody.avatarSource, "oauth");
  assert.equal(resetBody.avatarUrl, "");
  assert.equal((await env.MEDIA_BUCKET.list({ prefix: "avatars/" })).objects.length, 0);
});

test("账户中心进阶能力：设备解析、同步 GitHub 头像、个人数据导出与账号注销（UID 规则与站长保护）", async () => {
  const { parseSessionDevice } = await import("../../src/features/auth/utils/session-device.js");
  const { encrypt } = await import("../../workers/auth/crypto.js");
  const { env, tokens, request } = await fixture();
  const now = Date.now();
  env.TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString("base64");

  // 1. User-Agent 设备解析
  assert.equal(parseSessionDevice("local").label, "Local dev");
  assert.equal(
    parseSessionDevice("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128.0.0.0 Safari/537.36").label,
    "Chrome · Windows",
  );
  assert.equal(
    parseSessionDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 Version/17.6 Mobile/15E148 Safari/604.1").label,
    "Safari · iPhone",
  );
  assert.equal(
    parseSessionDevice("Mozilla/5.0 (X11; Linux x86_64; rv:129.0) Gecko/20100101 Firefox/129.0").label,
    "Firefox · Linux",
  );
  assert.equal(parseSessionDevice("").label, "");

  // 2. 导出个人数据 JSON（附带下载头且严格排除内部私有字段）
  env.AUTH_DB.sqlite.prepare("UPDATE users SET admin_note = 'top secret note' WHERE id = 'reader'").run();
  const exportRes = await request("/api/account/export", { user: "reader" });
  assert.equal(exportRes.status, 200);
  assert.match(exportRes.headers.get("Content-Disposition") || "", /^attachment; filename="mori-account-/);
  const exported = await exportRes.json();
  assert.equal(exported.account.id, "reader");
  assert.equal("adminNote" in exported.account, false);
  assert.equal("providerUserId" in exported.account, false);
  assert.ok(Array.isArray(exported.activeSessions));

  // 3. 注销账号：站长受保护 403、确认名不匹配 400、预留号归还号池 & 51+ 自动号永久退役
  const ownerDel = await request("/api/account", { method: "DELETE", data: { confirm: "owner" } });
  assert.equal(ownerDel.status, 403);
  assert.equal((await ownerDel.json()).error, "OWNER_CANNOT_DELETE");

  const wrongConfirm = await request("/api/account", { user: "reader", method: "DELETE", data: { confirm: "wrong" } });
  assert.equal(wrongConfirm.status, 400);
  assert.equal((await wrongConfirm.json()).error, "CONFIRMATION_MISMATCH");

  // 给 reader 分配预留号 #12 并上传头像后注销，验证 D1 + R2 + Cookie 全部清除且 #12 归还预留池
  assert.equal((await request("/api/admin/users/reader/uid", { method: "PATCH", data: { uid: 12 } })).status, 200);
  const webp = new Uint8Array(48);
  webp.set([0x52, 0x49, 0x46, 0x46, 0x28, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20]);
  const upBeforeDel = await website.fetch(rawRequest("/api/account/avatar", {
    method: "POST",
    headers: {
      Origin: origin,
      Cookie: `${COOKIE.site}=${tokens.reader}`,
      "Content-Type": "image/webp",
      "X-Media-Name": "avatar.webp",
      "X-Media-Size": String(webp.byteLength),
    },
    body: webp,
  }), env);
  assert.equal(upBeforeDel.status, 201);

  const delReader = await request("/api/account", { user: "reader", method: "DELETE", data: { confirm: "@reader" } });
  assert.equal(delReader.status, 200);
  const delBody = await delReader.json();
  assert.equal(delBody.ok, true);
  assert.ok(delBody.logoutUrl);
  assert.ok(delReader.headers.getSetCookie().some((c) => c.startsWith(`${COOKIE.site}=;`) && c.includes("Max-Age=0")));
  assert.equal(env.AUTH_DB.sqlite.prepare("SELECT id FROM users WHERE id = 'reader'").get(), undefined);
  assert.equal(env.AUTH_DB.sqlite.prepare("SELECT user_id FROM identities WHERE user_id = 'reader'").get(), undefined);
  assert.equal((await env.MEDIA_BUCKET.list({ prefix: "avatars/" })).objects.length, 0);
  const poolAfterDel = await request("/api/admin/users/uid-pool").then((r) => r.json());
  assert.equal(poolAfterDel.occupiedCount, 0);

  // 新注册用户拿到 #51，注销后下一个新注册用户拿到 #52（#51 永久退役）
  const autoA = await createUserWithUid(env, { id: "auto-a", name: "Auto A", providerUserId: "8801", login: "auto-a", now });
  assert.equal(autoA.uid, 51);
  const autoTok = randomToken();
  tokens.autoA = autoTok;
  env.AUTH_DB.sqlite.prepare("INSERT INTO sessions VALUES (?, 'auto-a', 'auto-a-fam', 'website', 'local', ?, ?, NULL)")
    .run(await hash(autoTok), now, now + 120_000);
  const delAuto = await request("/api/account", { user: "autoA", method: "DELETE", data: { confirm: "auto-a" } });
  assert.equal(delAuto.status, 200);
  const autoB = await createUserWithUid(env, { id: "auto-b", name: "Auto B", providerUserId: "8802", login: "auto-b", now: now + 1 });
  assert.equal(autoB.uid, 52);
});

test("账户中心扩充能力：社交链接与云端偏好合并、GitHub 资料导入、OAuth 主动撤销、历史会话与阅读备份", async () => {
  const { resolveSocialLinkIcon } = await import("../../src/features/account/utils/social-links.js");
  const {
    createReadingBackupPayload,
    parseReadingBackupPayload,
  } = await import("../../src/features/account/utils/reading-backup.js");

  // 1. 社交图标识别与阅读备份校验
  assert.equal(resolveSocialLinkIcon("https://github.com/komorisam"), "ri-github-fill");
  assert.equal(resolveSocialLinkIcon("https://x.com/mori"), "ri-twitter-x-line");
  assert.equal(resolveSocialLinkIcon("https://space.bilibili.com/123"), "ri-bilibili-line");
  assert.equal(resolveSocialLinkIcon("https://example.org/me"), "ri-links-line");

  const backup = createReadingBackupPayload({ READ_CHS: ["ch-1"] }, { STYLE_FONT_SIZE: 20 });
  const parsedOk = parseReadingBackupPayload(JSON.stringify(backup));
  assert.equal(parsedOk.ok, true);
  assert.deepEqual(parsedOk.readingState, { READ_CHS: ["ch-1"] });
  assert.equal(parseReadingBackupPayload("{bad").ok, false);
  assert.equal(parseReadingBackupPayload(JSON.stringify({ version: 2 })).ok, false);

  const { encrypt } = await import("../../workers/auth/crypto.js");
  const { env, request, tokens } = await fixture();
  const now = Date.now();
  env.TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString("base64");

  // 2. profileMeta 社交链接与云端偏好分步合并互不覆盖 + 严格校验
  const badLinks = await request("/api/account/profile", {
    user: "reader",
    method: "PATCH",
    data: { profileMeta: { links: [{ url: "javascript:alert(1)" }] } },
  });
  assert.equal(badLinks.status, 400);

  const tooManyLinks = await request("/api/account/profile", {
    user: "reader",
    method: "PATCH",
    data: {
      profileMeta: {
        links: [
          { url: "https://a.example" },
          { url: "https://b.example" },
          { url: "https://c.example" },
          { url: "https://d.example" },
          { url: "https://e.example" },
        ],
      },
    },
  });
  assert.equal(tooManyLinks.status, 400);

  const saveLinks = await request("/api/account/profile", {
    user: "reader",
    method: "PATCH",
    data: {
      profileMeta: {
        links: [
          { url: "https://github.com/reader" },
          { url: "https://github.com/reader" },
          { url: "https://x.com/reader" },
        ],
      },
    },
  });
  assert.equal(saveLinks.status, 200);
  const afterLinks = await saveLinks.json();
  assert.deepEqual(afterLinks.user.profileMeta.links, [
    { url: "https://github.com/reader" },
    { url: "https://x.com/reader" },
  ]);

  const savePrefs = await request("/api/account/profile", {
    user: "reader",
    method: "PATCH",
    data: {
      profileMeta: {
        preferences: {
          theme: "forest",
          followSystem: false,
          commentMonospace: true,
          gameAudio: false,
          gameProfileSource: "anonymous",
          reader: { fontStyle: "font-song", fontSize: 22, lineHeight: 1.85, mobileReadingMode: "scroll" },
        },
      },
    },
  });
  assert.equal(savePrefs.status, 200);
  const afterPrefs = await savePrefs.json();
  assert.equal(afterPrefs.user.profileMeta.links.length, 2);
  assert.equal(afterPrefs.user.profileMeta.preferences.theme, "forest");
  assert.equal(afterPrefs.user.profileMeta.preferences.gameProfileSource, "anonymous");
  assert.equal(afterPrefs.user.profileMeta.preferences.reader.fontSize, 22);

  // 再次只改社交链接，不应清空云端偏好
  const updateLinksOnly = await request("/api/account/profile", {
    user: "reader",
    method: "PATCH",
    data: { profileMeta: { links: [{ url: "https://bilibili.com/reader" }] } },
  });
  assert.equal(updateLinksOnly.status, 200);
  const afterLinksOnly = await updateLinksOnly.json();
  assert.deepEqual(afterLinksOnly.user.profileMeta.links, [{ url: "https://bilibili.com/reader" }]);
  assert.equal(afterLinksOnly.user.profileMeta.preferences.gameProfileSource, "anonymous");

  // 3. 主动撤销 GitHub OAuth 凭证：仅清凭证，保持登录会话有效
  const encrypted = await encrypt(env.TOKEN_ENCRYPTION_KEY, "reader", { access: "gh-acc", refresh: "gh-ref" });
  env.AUTH_DB.sqlite
    .prepare("INSERT INTO oauth_credentials (user_id, provider, encrypted, access_expires, refresh_expires, generation) VALUES ('reader', 'github', ?, ?, ?, 'g2')")
    .run(encrypted, now + 600_000, now + 3600_000);

  const revokeOauth = await request("/api/account/oauth/github", { user: "reader", method: "DELETE" });
  assert.equal(revokeOauth.status, 200);
  const afterRevoke = await request("/api/account", { user: "reader" }).then((r) => r.json());
  assert.equal(afterRevoke.oauth.connected, false);
  assert.equal(afterRevoke.user.id, "reader");

  // 5. GET /api/account 返回近期登录历史（包含活跃、已下线与已过期状态）
  env.AUTH_DB.sqlite
    .prepare("INSERT INTO sessions VALUES ('revoked-h', 'reader', 'fam-rev', 'website', 'Mozilla/5.0 Firefox/129.0', ?, ?, ?)")
    .run(now - 5000, now + 60_000, now - 1000);
  env.AUTH_DB.sqlite
    .prepare("INSERT INTO sessions VALUES ('expired-h', 'reader', 'fam-exp', 'website', 'Mozilla/5.0 Safari/604.1', ?, ?, NULL)")
    .run(now - 9000, now - 2000);
  const accWithHistory = await request("/api/account", { user: "reader" }).then((r) => r.json());
  const statuses = accWithHistory.sessionHistory.map((item) => item.status);
  assert.ok(statuses.includes("active"));
  assert.ok(statuses.includes("revoked"));
  assert.ok(statuses.includes("expired"));

  // 6. /api/auth/session 直接返回云端偏好，且 theme="default" 自动规范为 "system"
  const sessionWithPrefs = await request("/api/auth/session", { user: "reader" }).then((r) => r.json());
  assert.equal(sessionWithPrefs.profile.preferences.theme, "forest");
  assert.equal(sessionWithPrefs.profile.preferences.reader.fontSize, 22);
  const saveDefaultTheme = await request("/api/account/profile", {
    user: "reader",
    method: "PATCH",
    data: { profileMeta: { preferences: { theme: "default", followSystem: true } } },
  });
  assert.equal(saveDefaultTheme.status, 200);
  assert.equal((await saveDefaultTheme.json()).user.profileMeta.preferences.theme, "system");

  // 7. 导出数据包含 profileMeta
  const exp = await request("/api/account/export", { user: "reader" }).then((r) => r.json());
  assert.deepEqual(exp.account.profileMeta.links, [{ url: "https://bilibili.com/reader" }]);
  assert.equal(exp.account.profileMeta.preferences.theme, "system");
  assert.ok(tokens.reader);
});

test("管理后台支持临时禁用时限、保留会话、调整续期、升级永久禁用与到期自动解禁", async () => {
  const { request, env } = await fixture();
  const now = Date.now();

  // 1. 非法 disabledUntil 在单用户与批量接口均返回 400 INVALID_DISABLED_UNTIL
  const badPast = await request("/api/admin/users/reader", {
    method: "PATCH",
    data: { status: "disabled", disabledUntil: now - 5_000 },
  });
  assert.equal(badPast.status, 400);
  assert.equal((await badPast.json()).error, "INVALID_DISABLED_UNTIL");

  const badTooFar = await request("/api/admin/users/batch", {
    method: "POST",
    data: {
      action: "disable",
      ids: ["reader"],
      disabledUntil: now + 6 * 365 * 86_400_000,
    },
  });
  assert.equal(badTooFar.status, 400);
  assert.equal((await badTooFar.json()).error, "INVALID_DISABLED_UNTIL");

  // 2. 临时禁用 reader（1 小时）：不吊销会话，/api/auth/session 保持 200 并降级能力
  const firstUntil = now + 3_600_000;
  const tempRes = await request("/api/admin/users/reader", {
    method: "PATCH",
    data: {
      status: "disabled",
      disabledUntil: firstUntil,
      disabledReason: "冷却 1 小时",
    },
  });
  assert.equal(tempRes.status, 200);
  const readerAfterTemp = (await request("/api/admin/users").then((r) => r.json())).users.find(
    (u) => u.id === "reader",
  );
  assert.equal(readerAfterTemp.status, "disabled");
  assert.ok(readerAfterTemp.disabledAt);
  assert.equal(readerAfterTemp.disabledUntil, firstUntil);
  assert.equal(readerAfterTemp.disabledReason, "冷却 1 小时");
  assert.ok(readerAfterTemp.activeSessions >= 1);

  const readerSession = await request("/api/auth/session", { user: "reader" });
  assert.equal(readerSession.status, 200);
  const readerSessBody = await readerSession.json();
  assert.equal(readerSessBody.canReadNovel, false);
  assert.equal(readerSessBody.restriction.disabledUntil, firstUntil);
  assert.equal(readerSessBody.restriction.disabledReason, "冷却 1 小时");

  // 3. 调整已有临时禁用的时限与理由：保留原始 disabledAt，不踢会话
  const extendedUntil = now + 7 * 86_400_000;
  const adjustRes = await request("/api/admin/users/reader", {
    method: "PATCH",
    data: {
      status: "disabled",
      disabledUntil: extendedUntil,
      disabledReason: "延长至 7 天",
    },
  });
  assert.equal(adjustRes.status, 200);
  const readerAfterAdjust = (await request("/api/admin/users").then((r) => r.json())).users.find(
    (u) => u.id === "reader",
  );
  assert.equal(readerAfterAdjust.disabledAt, readerAfterTemp.disabledAt);
  assert.equal(readerAfterAdjust.disabledUntil, extendedUntil);
  assert.equal(readerAfterAdjust.disabledReason, "延长至 7 天");
  assert.equal((await request("/api/auth/session", { user: "reader" })).status, 200);

  // 4. 将临时禁用升级为永久禁用（disabledUntil: null）：立即吊销全部会话，/api/auth/session 返回 401
  const permRes = await request("/api/admin/users/reader", {
    method: "PATCH",
    data: {
      status: "disabled",
      disabledUntil: null,
      disabledReason: "升级为永久禁用",
    },
  });
  assert.equal(permRes.status, 200);
  const readerAfterPerm = (await request("/api/admin/users").then((r) => r.json())).users.find(
    (u) => u.id === "reader",
  );
  assert.equal(readerAfterPerm.disabledUntil, null);
  assert.equal(readerAfterPerm.activeSessions, 0);
  const permSess = await request("/api/auth/session", { user: "reader" });
  assert.equal(permSess.status, 401);
  assert.equal((await permSess.json()).disabledUntil, null);

  // 5. 启用账号清空所有禁用元数据
  assert.equal(
    (await request("/api/admin/users/reader", { method: "PATCH", data: { status: "active" } })).status,
    200,
  );
  const readerEnabled = (await request("/api/admin/users").then((r) => r.json())).users.find(
    (u) => u.id === "reader",
  );
  assert.equal(readerEnabled.status, "active");
  assert.equal(readerEnabled.disabledAt, null);
  assert.equal(readerEnabled.disabledUntil, null);
  assert.equal(readerEnabled.disabledReason, "");

  // 6. 批量临时禁用保留会话，且到期后 GET /api/admin/users 自动懒释放
  const batchToken = randomToken();
  env.AUTH_DB.sqlite
    .prepare("INSERT INTO sessions VALUES (?, 'reader', 'reader-batch', 'website', 'Chrome', ?, ?, NULL)")
    .run(await hash(batchToken), now, now + 120_000);
  const batchUntil = now + 2 * 3_600_000;
  const batchTemp = await request("/api/admin/users/batch", {
    method: "POST",
    data: {
      action: "disable",
      ids: ["reader"],
      disabledUntil: batchUntil,
      disabledReason: "批量临时限制",
    },
  });
  assert.equal(batchTemp.status, 200);
  const afterBatch = (await request("/api/admin/users").then((r) => r.json())).users.find(
    (u) => u.id === "reader",
  );
  assert.equal(afterBatch.disabledUntil, batchUntil);
  assert.ok(afterBatch.activeSessions >= 1);

  // 模拟到期
  env.AUTH_DB.sqlite
    .prepare("UPDATE users SET disabled_until = ? WHERE id = 'reader'")
    .run(now - 1000);
  const afterExpiry = (await request("/api/admin/users").then((r) => r.json())).users.find(
    (u) => u.id === "reader",
  );
  assert.equal(afterExpiry.status, "active");
  assert.equal(afterExpiry.disabledAt, null);
  assert.equal(afterExpiry.disabledUntil, null);
  assert.equal(afterExpiry.disabledReason, "");

  // 7. 管理员被临时禁用时访问 /api/admin/* 返回 403 ACCOUNT_DISABLED（含 disabledUntil），不返回 401
  const adminUntil = now + 3_600_000;
  env.AUTH_DB.sqlite
    .prepare("UPDATE users SET role = 'admin', status = 'disabled', disabled_at = ?, disabled_until = ?, disabled_reason = '审计暂停' WHERE id = 'reader'")
    .run(now - 5_000, adminUntil);
  const adminBlocked = await website.fetch(
    new Request(origin + "/api/admin/users", {
      headers: { Cookie: `${COOKIE.site}=${batchToken}` },
    }),
    env,
  );
  assert.equal(adminBlocked.status, 403);
  const adminBlockedBody = await adminBlocked.json();
  assert.equal(adminBlockedBody.error, "ACCOUNT_DISABLED");
  assert.equal(adminBlockedBody.disabledUntil, adminUntil);
});
