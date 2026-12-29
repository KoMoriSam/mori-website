import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { createIndex } from "pagefind";
import { testAuthPrefix, testCallback, testOrigin } from "../../shared/test-preview.js";
import { discussionScopes, discussionTarget, legacyDiscussionQuery, bookTerm, discussionRegistry } from "../../shared/discussions.js";
import { publicCovers } from "../../shared/novel-release.js";
import { assertNovelRelease, includePublicContent, sealNovelRelease } from "../build/novel-release.mjs";
import { pruneBuildAssets } from "../build/prune-assets.mjs";
import { COOKIE, returnPath } from "../../workers/lib/auth-http.js";
import { decrypt } from "../../workers/auth/crypto.js";
import { hash, randomToken } from "../../workers/lib/crypto.js";
import { findSession } from "../../workers/auth/session.js";
import website from "../../workers/website/index.js";
import raw from "../../workers/content/index.js";
import { sanitizeMarkdownHtml } from "../../src/features/markdown/utils/sanitize-html.js";
import { COMMENT_MARKDOWN } from "../../src/features/comments/utils/comment-markdown.js";
import { MARKDOWN_MODE_CUSTOM, renderMarkdown } from "../../src/features/markdown/utils/render-markdown.js";

import { database, registerWorkerHooks } from "../lib/check-workers.mjs";

registerWorkerHooks();
const { default: auth, SiteAuth, CommentAuth } = await import("../../workers/auth/index.js");
const { CommentsInternal } = await import("../../workers/api/index.js");

const start = "https://komori.cc";
const center = "https://auth.komori.cc";
const cookie = (response, name) => response.headers.getSetCookie().find((line) => line.startsWith(name + "="))?.split(";")[0];
const cookieToken = (header) => header.slice(header.indexOf("=") + 1);

test("Mori OAuth, credential refresh, binding authorization and logout", async () => {
  const db = database();
  db.sqlite.exec(await readFile("migrations/auth/0001_auth.sql", "utf8"));
  db.sqlite.exec(await readFile("migrations/auth/0002_admin_features.sql", "utf8"));
  db.sqlite.exec(await readFile("migrations/auth/0003_user_roles.sql", "utf8"));
  db.sqlite.exec(await readFile("migrations/auth/0004_user_profiles_and_uid.sql", "utf8"));
  db.sqlite.exec(await readFile("migrations/auth/0005_account_self_service.sql", "utf8"));
  db.sqlite.exec(await readFile("migrations/auth/0006_first_party_auth.sql", "utf8"));
  db.sqlite.exec(await readFile("migrations/auth/0007_user_disabled_metadata.sql", "utf8"));
  db.sqlite.exec(await readFile("migrations/auth/0008_user_disabled_until.sql", "utf8"));
  db.sqlite.exec(await readFile("migrations/auth/0009_user_sync_state.sql", "utf8"));
  const secret = Buffer.alloc(32, 7).toString("base64");
  const env = { AUTH_DB: db, GITHUB_CLIENT_ID: "test-id", GITHUB_CLIENT_SECRET: "test-secret", TOKEN_ENCRYPTION_KEY: secret };
  env.MORI_AUTH = new SiteAuth(null, env);
  let pkce;
  let exchanges = 0;
  let refreshes = 0;
  let unlockRefresh;
  const waitForRefresh = new Promise((resolve) => { unlockRefresh = resolve; });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (String(url).startsWith("https://github.com/login/oauth/access_token")) {
      if (options.body.get("grant_type") === "refresh_token") {
        refreshes++;
        assert.equal(options.body.get("refresh_token"), "mock-refresh");
        await waitForRefresh;
        return Response.json({ access_token: "refreshed-access", expires_in: 300, refresh_token: "next-refresh", refresh_token_expires_in: 12000 });
      }
      exchanges++;
      assert.equal(await hash(options.body.get("code_verifier")), pkce);
      assert.equal(options.body.get("redirect_uri"), center + "/callback/github");
      return Response.json({ access_token: "mock-access", expires_in: 120, refresh_token: "mock-refresh", refresh_token_expires_in: 10000 });
    }
    if (String(url) === "https://api.github.com/user") return Response.json({
      id: 42, login: "reader", name: "Mori Reader", email: "reader@example.com", avatar_url: "https://avatars.githubusercontent.com/u/42",
    });
    if (String(url) === "https://api.github.com/graphql") {
      assert.equal(options.headers.Authorization, "Bearer refreshed-access");
      return Response.json({ data: { viewer: { login: "reader" } } });
    }
    throw new Error("Unexpected fetch");
  };

  try {
    for (const value of ["//evil.example", "/\\evil.example", "https://evil.example", "/api/auth/logout", "/auth/complete", "/unknown"]) {
      assert.equal(returnPath(value), "/");
    }
    const returnTo = "/novel/chapter?c=123456#id-2";
    let response = await website.fetch(new Request(start + "/auth/login?" + new URLSearchParams({ return: returnTo })), env);
    const flow = cookie(response, COOKIE.flow);
    const loginPage = new URL(response.headers.get("Location"));
    assert.equal(loginPage.origin, center);
    assert.equal(loginPage.pathname, "/login");
    response = await auth.fetch(new Request(center + "/oauth/github/start" + loginPage.search), env);
    const oauth = cookie(response, COOKIE.oauth);
    const github = new URL(response.headers.get("Location"));
    pkce = github.searchParams.get("code_challenge");
    assert.equal(github.searchParams.get("code_challenge_method"), "S256");
    assert.equal(github.searchParams.get("prompt"), "select_account");
    const callback = center + "/callback/github?" + new URLSearchParams({
      state: github.searchParams.get("state"), code: "test-code",
    });
    await auth.fetch(new Request(callback, { headers: { Cookie: COOKIE.oauth + "=" + randomToken() } }), env);
    assert.equal(exchanges, 0);
    response = await auth.fetch(new Request(callback, { headers: { Cookie: oauth } }), env);
    assert.equal(exchanges, 1);
    const central = cookie(response, COOKIE.center);
    const complete = response.headers.get("Location");
    assert.match(complete, /^https:\/\/komori\.cc\/auth\/complete\?grant=/);
    await auth.fetch(new Request(callback, { headers: { Cookie: oauth } }), env);
    assert.equal(exchanges, 1);
    const wrongBrowser = await website.fetch(new Request(complete, { headers: { Cookie: COOKIE.flow + "=" + randomToken() } }), env);
    assert.equal(cookie(wrongBrowser, COOKIE.site), undefined);
    response = await website.fetch(new Request(complete, { headers: { Cookie: flow } }), env);
    const app = cookie(response, COOKIE.site);
    assert.equal(response.headers.get("Location"), start + returnTo);
    assert.match(response.headers.getSetCookie().find((line) => line.startsWith(app)), /Path=\/; Max-Age=\d+; Secure; HttpOnly; SameSite=Lax$/);
    assert.ok(!response.headers.get("Set-Cookie").includes("Domain="));
    response = await website.fetch(new Request(complete, { headers: { Cookie: flow } }), env);
    assert.equal(cookie(response, COOKIE.site), undefined);

    const token = cookieToken(app);
    const session = await findSession(env, token);
    assert.notEqual(session.id, "42");
    assert.equal(session.email, null);
    assert.equal(session.emailVerifiedAt, null);
    assert.equal(await findSession(env, cookieToken(central)), null);
    assert.equal(await findSession(env, token, "auth"), null);
    assert.equal(db.sqlite.prepare("SELECT hash FROM sessions WHERE audience='website'").get().hash, await hash(token));
    const saved = db.sqlite.prepare("SELECT encrypted FROM oauth_credentials").get().encrypted;
    assert.ok(!saved.includes("mock-access"));
    assert.deepEqual(await decrypt(secret, session.id, saved), { access: "mock-access", refresh: "mock-refresh" });
    await assert.rejects(decrypt(secret, "wrong-user", saved));

    const commentAuth = new CommentAuth(null, env);
    db.sqlite.exec("UPDATE oauth_credentials SET access_expires=0");
    const pending = commentAuth.graphql(token, "query { viewer { login } }", {});
    while (!refreshes) await new Promise((resolve) => setImmediate(resolve));
    assert.equal((await commentAuth.graphql(token, "query { viewer { login } }", {})).status, 503);
    unlockRefresh();
    assert.equal((await pending).data.viewer.login, "reader");
    assert.equal(refreshes, 1);
    response = await website.fetch(new Request(start + "/api/auth/session", { headers: { Cookie: app } }), env);
    assert.equal((await response.json()).profile.id, session.id);

    const protectedURL = start + "/api/novel/" + "a".repeat(64) + "/chapters/book.md";
    db.sqlite.exec("UPDATE users SET role='user', can_read_novel=0");
    assert.equal((await website.fetch(new Request(protectedURL, { headers: { Cookie: app } }), env)).status, 403);
    const logoutURL = start + "/api/auth/logout";
    response = await website.fetch(new Request(logoutURL, { method: "POST", headers: { Cookie: app, Origin: center } }), env);
    assert.equal(response.status, 403);
    assert.ok(await findSession(env, token));
    response = await website.fetch(new Request(logoutURL, { method: "POST", headers: { Cookie: app, Origin: start } }), env);
    assert.equal(response.status, 200);
    assert.equal(await findSession(env, token), null);
    assert.equal(await findSession(env, cookieToken(central), "auth"), null);
    assert.equal((await website.fetch(new Request(protectedURL, { headers: { Cookie: app } }), env)).status, 401);
    response = await auth.fetch(new Request(center + "/logout", { headers: { Cookie: central } }), env);
    assert.match(response.headers.get("Set-Cookie"), /Max-Age=0/);
    const broken = { MORI_AUTH: { verify() { throw new Error("auth unavailable"); } } };
    assert.equal((await website.fetch(new Request(protectedURL, { headers: { Cookie: app } }), broken)).status, 503);
  } finally {
    globalThis.fetch = originalFetch;
    db.sqlite.close();
  }
});

test("OAuth prompt=select_account, switch account and reauthorize semantics", async () => {
  const db = database();
  db.sqlite.exec(await readFile("migrations/auth/0001_auth.sql", "utf8"));
  db.sqlite.exec(await readFile("migrations/auth/0002_admin_features.sql", "utf8"));
  db.sqlite.exec(await readFile("migrations/auth/0003_user_roles.sql", "utf8"));
  db.sqlite.exec(await readFile("migrations/auth/0004_user_profiles_and_uid.sql", "utf8"));
  db.sqlite.exec(await readFile("migrations/auth/0005_account_self_service.sql", "utf8"));
  db.sqlite.exec(await readFile("migrations/auth/0006_first_party_auth.sql", "utf8"));
  db.sqlite.exec(await readFile("migrations/auth/0007_user_disabled_metadata.sql", "utf8"));
  db.sqlite.exec(await readFile("migrations/auth/0008_user_disabled_until.sql", "utf8"));
  db.sqlite.exec(await readFile("migrations/auth/0009_user_sync_state.sql", "utf8"));
  const env = {
    AUTH_DB: db,
    GITHUB_CLIENT_ID: "test-id",
    GITHUB_CLIENT_SECRET: "test-secret",
    TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64"),
  };
  env.MORI_AUTH = new SiteAuth(null, env);
  let activeGithubUser = { id: 42, login: "first-user", name: "First User", avatar_url: "https://avatars.githubusercontent.com/u/42" };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).startsWith("https://github.com/login/oauth/access_token")) {
      return Response.json({ access_token: "acc", expires_in: 120, refresh_token: "ref", refresh_token_expires_in: 10000 });
    }
    if (String(url) === "https://api.github.com/user") return Response.json(activeGithubUser);
    throw new Error("Unexpected fetch: " + url);
  };
  try {
    const oauthStartFrom = (res, extraHeaders = {}) => {
      const target = new URL(res.headers.get("Location"));
      const url = target.pathname === "/login" ? center + "/oauth/github/start" + target.search : target.href;
      return auth.fetch(new Request(url, { headers: extraHeaders }), env);
    };
    // 1. 首次无会话登录带 prompt=select_account
    let res = await website.fetch(new Request(start + "/auth/login?return=/admin"), env);
    let flow = cookie(res, COOKIE.flow);
    res = await oauthStartFrom(res);
    let oauth = cookie(res, COOKIE.oauth);
    let github = new URL(res.headers.get("Location"));
    assert.equal(github.searchParams.get("prompt"), "select_account");
    assert.equal(github.searchParams.get("login"), null);
    res = await auth.fetch(new Request(center + "/callback/github?state=" + github.searchParams.get("state") + "&code=c1", { headers: { Cookie: oauth } }), env);
    const firstCentral = cookie(res, COOKIE.center);
    res = await website.fetch(new Request(res.headers.get("Location"), { headers: { Cookie: flow } }), env);
    const firstSite = cookie(res, COOKIE.site);

    // 2. 已有 central 会话直接登录走静默续期，不跳转 GitHub
    res = await website.fetch(new Request(start + "/auth/login?return=/admin"), env);
    res = await oauthStartFrom(res, { Cookie: firstCentral });
    assert.match(res.headers.get("Location"), /^https:\/\/komori\.cc\/auth\/complete\?grant=/);

    // 3. reauthorize=1 跳过静默复用，但原号续权不附带 prompt=select_account，而是提示原账号 login
    res = await website.fetch(new Request(start + "/auth/login?return=/blog&reauthorize=1"), env);
    res = await oauthStartFrom(res, { Cookie: firstCentral });
    github = new URL(res.headers.get("Location"));
    assert.equal(github.searchParams.get("prompt"), null);
    assert.equal(github.searchParams.get("login"), "first-user");

    // 4. switch=1 跳过静默复用并强制附带 prompt=select_account；取消授权不破坏原会话
    res = await website.fetch(new Request(start + "/auth/login?return=/admin&switch=1"), env);
    flow = cookie(res, COOKIE.flow);
    res = await oauthStartFrom(res, { Cookie: firstCentral });
    oauth = cookie(res, COOKIE.oauth);
    github = new URL(res.headers.get("Location"));
    assert.equal(github.searchParams.get("prompt"), "select_account");
    res = await auth.fetch(new Request(center + "/callback/github?state=" + github.searchParams.get("state") + "&error=access_denied", {
      headers: { Cookie: [oauth, firstCentral].join("; ") },
    }), env);
    assert.match(res.headers.get("Location"), /auth_error=denied/);
    assert.ok(await findSession(env, cookieToken(firstSite)));
    assert.ok(await findSession(env, cookieToken(firstCentral), "auth"));

    // 5. 选定第二个 GitHub 账号后撤销旧站点会话并切换为新账号，同时保留原账号的认证中心会话用于多账号一键切回
    activeGithubUser = { id: 99, login: "second-user", name: "Second User", avatar_url: "https://avatars.githubusercontent.com/u/99" };
    res = await website.fetch(new Request(start + "/auth/login?return=/admin&switch=1"), env);
    flow = cookie(res, COOKIE.flow);
    res = await oauthStartFrom(res, { Cookie: firstCentral });
    oauth = cookie(res, COOKIE.oauth);
    github = new URL(res.headers.get("Location"));
    assert.equal(github.searchParams.get("prompt"), "select_account");
    res = await auth.fetch(new Request(center + "/callback/github?state=" + github.searchParams.get("state") + "&code=c2", {
      headers: { Cookie: [oauth, firstCentral].join("; ") },
    }), env);
    const secondCentral = cookie(res, COOKIE.center);
    const secondTokens = cookieToken(secondCentral).split(".");
    assert.equal(secondTokens.length, 2);
    assert.equal(secondTokens[1], cookieToken(firstCentral));
    res = await website.fetch(new Request(res.headers.get("Location"), {
      headers: { Cookie: [flow, firstSite].join("; ") },
    }), env);
    const secondSite = cookie(res, COOKIE.site);
    assert.equal(await findSession(env, cookieToken(firstSite)), null);
    assert.ok(await findSession(env, cookieToken(firstCentral), "auth"));
    const switched = await findSession(env, cookieToken(secondSite));
    assert.equal(switched.login, "second-user");
    assert.equal(switched.uid, 52);
    assert.ok(await findSession(env, secondTokens[0], "auth"));
    const firstRow = db.sqlite.prepare("SELECT uid, last_login_at FROM users WHERE id IN (SELECT user_id FROM identities WHERE login = 'first-user')").get();
    assert.equal(firstRow.uid, 51);
    assert.ok(firstRow.last_login_at > 0);
    // 自定义昵称与自定义头像不会被后续 OAuth 登录覆盖，且重授权仅轮换当前账号令牌，仍保留另一账号
    db.sqlite.prepare("UPDATE users SET nickname = '自定义昵称', avatar_url = 'https://komori.cc/custom.webp', avatar_source = 'custom' WHERE id = ?").run(switched.id);
    res = await website.fetch(new Request(start + "/auth/login?return=/admin&reauthorize=1"), env);
    flow = cookie(res, COOKIE.flow);
    res = await auth.fetch(new Request(res.headers.get("Location"), { headers: { Cookie: secondCentral } }), env);
    oauth = cookie(res, COOKIE.oauth);
    github = new URL(res.headers.get("Location"));
    res = await auth.fetch(new Request(center + "/callback/github?state=" + github.searchParams.get("state") + "&code=c3", {
      headers: { Cookie: [oauth, secondCentral].join("; ") },
    }), env);
    const thirdCentral = cookie(res, COOKIE.center);
    const thirdTokens = cookieToken(thirdCentral).split(".");
    assert.equal(thirdTokens.length, 2);
    assert.equal(thirdTokens[1], cookieToken(firstCentral));
    const afterRelogin = db.sqlite.prepare("SELECT nickname, avatar_url, avatar_source FROM users WHERE id = ?").get(switched.id);
    assert.equal(afterRelogin.nickname, "自定义昵称");
    assert.equal(afterRelogin.avatar_url, "https://komori.cc/custom.webp");
    assert.equal(afterRelogin.avatar_source, "custom");
    assert.ok(await findSession(env, thirdTokens[0], "auth"));
    assert.equal(await findSession(env, secondTokens[0], "auth"), null);
    assert.ok(await findSession(env, cookieToken(firstCentral), "auth"));
  } finally {
    globalThis.fetch = originalFetch;
    db.sqlite.close();
  }
});

test("test Preview keeps OAuth on its own origin and uses test permissions", async () => {
  const db = database();
  db.sqlite.exec(await readFile("migrations/auth/0001_auth.sql", "utf8"));
  db.sqlite.exec(await readFile("migrations/auth/0002_admin_features.sql", "utf8"));
  db.sqlite.exec(await readFile("migrations/auth/0003_user_roles.sql", "utf8"));
  db.sqlite.exec(await readFile("migrations/auth/0004_user_profiles_and_uid.sql", "utf8"));
  db.sqlite.exec(await readFile("migrations/auth/0005_account_self_service.sql", "utf8"));
  db.sqlite.exec(await readFile("migrations/auth/0006_first_party_auth.sql", "utf8"));
  db.sqlite.exec(await readFile("migrations/auth/0007_user_disabled_metadata.sql", "utf8"));
  db.sqlite.exec(await readFile("migrations/auth/0008_user_disabled_until.sql", "utf8"));
  db.sqlite.exec(await readFile("migrations/auth/0009_user_sync_state.sql", "utf8"));
  const authEnv = {
    AUTH_DB: db, MORI_ENV: "test", MORI_TEST_READER_IDS: "42",
    MORI_SITE_ORIGIN: testOrigin, MORI_AUTH_ORIGIN: "https://auth-test.komori.cc",
    GITHUB_CLIENT_ID: "test-id", GITHUB_CLIENT_SECRET: "test-secret",
    TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  };
  const env = {
    MORI_ENV: "test", MORI_SITE_ORIGIN: testOrigin,
    TEST_AUTH: { fetch: (request) => auth.fetch(request, authEnv) },
    MORI_AUTH: new SiteAuth(null, authEnv),
  };
  const send = (path, options) => website.fetch(new Request(new URL(path, testOrigin), options), env);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (String(url) === "https://api.github.com/user") return Response.json({
      id: 42, login: "reader", name: "Mori Reader", avatar_url: "https://avatars.githubusercontent.com/u/42",
    });
    assert.equal(String(url), "https://github.com/login/oauth/access_token");
    assert.equal(options.body.get("redirect_uri"), testOrigin + testCallback);
    return Response.json({ access_token: "mock-access", refresh_token: "mock-refresh", expires_in: 120, refresh_token_expires_in: 10000 });
  };
  try {
    const login = await send("/auth/login?return=/novel");
    const begin = new URL(login.headers.get("Location"));
    assert.equal(begin.origin, testOrigin);
    assert.equal(begin.pathname, testAuthPrefix + "/start");
    const flow = cookie(login, COOKIE.flow);
    const authorization = await send(begin);
    const github = new URL(authorization.headers.get("Location"));
    assert.equal(github.searchParams.get("redirect_uri"), testOrigin + testCallback);
    const oauth = cookie(authorization, COOKIE.oauth);
    const query = new URLSearchParams({ state: github.searchParams.get("state"), code: "test-code" });
    const wrongHost = await auth.fetch(new Request(authEnv.MORI_AUTH_ORIGIN + "/callback/github?" + query, {
      headers: { Cookie: oauth },
    }), authEnv);
    assert.equal(cookie(wrongHost, COOKIE.center), undefined);
    const callback = await send(testCallback + "?" + query, { headers: { Cookie: oauth } });
    const complete = new URL(callback.headers.get("Location"));
    assert.equal(complete.origin, testOrigin);
    assert.equal(complete.pathname, "/auth/complete");
    const session = await send(complete, { headers: { Cookie: flow } });
    assert.equal(session.headers.get("Location"), testOrigin + "/novel");
    const token = cookieToken(cookie(session, COOKIE.site));
    assert.equal((await env.MORI_AUTH.verify(token)).canReadNovel, true);
    assert.equal((await env.MORI_AUTH.verify(token)).isAdmin, false);
    assert.equal((await send("https://another.dev.komori.cc" + testCallback)).status, 404);
  } finally {
    globalThis.fetch = originalFetch;
    db.sqlite.close();
  }
});

test("legacy discussion mapping, user permissions, reply counts and idempotent mutations", async () => {
  const registry = {
    articles: { 123: { path: "/blog/123" }, 124: { path: "/blog/124" } },
    chapters: { chapter: { path: "/novel/chapter", term: "起点 | 《向远方》第一卷" } },
  };
  const cases = [
    ["article", "123", "123", "Announcements"],
    ["book", bookTerm, bookTerm, "General"],
    ["chapter", "chapter", registry.chapters.chapter.term, "General"],
    ["article-paragraph", "123-2", "123-2", "Ideas"],
    ["novel-paragraph", "chapter-8", "chapter-8", "Ideas"],
  ];
  for (const [scope, id, term, category] of cases) {
    const target = discussionTarget(registry, scope, id);
    assert.equal(target.term, term);
    assert.equal(legacyDiscussionQuery(target), `repo:${target.repo.name.toLowerCase()} category:"${category}" in:title "${term}"`);
  }
  assert.equal(discussionTarget(registry, "article", "other"), null);
  assert.equal(discussionTarget(registry, "novel-paragraph", "123-2"), null);
  assert.equal(discussionTarget(registry, "constructor", "123"), null);

  const target = discussionScopes.article;
  const node = { id: "D_1", title: "123 historical title", locked: false, repository: { id: target.repo.id, isPrivate: false }, category: { id: target.category.id } };
  const comment = { id: "DC_1", body: "before", viewerCanUpdate: true, viewerCanDelete: true, viewerCanReact: true };
  let total = 1;
  let replyCount = 2;
  let emailVerified = false;
  const actions = [];
  let writes = 0;
  let installations = 0;
  let newPosts = 0;
  let creations = 0;
  const links = new Map();
  let categoryMismatch = false;
  const seen = new Set();
  const key = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ format: "pem", type: "pkcs1" });
  const limiter = { limit: async () => ({ success: true }) };
  const env = {
    GITHUB_APP_ID: "101", GITHUB_INSTALLATION_ID: "102", GITHUB_APP_PRIVATE_KEY: key,
    COMMENT_READ_LIMIT: limiter, COMMENT_WRITE_LIMIT: limiter,
    MORI_COMMENT_AUTH: {
      user: async () => ({ id: "authenticated-user", login: "authenticated-user", emailVerified }),
      discussion: async (key) => links.get(key) || null,
      remember: async (key, id) => links.set(key, id),
      release: async () => {},
      claim: async (_token, id) => {
        if (seen.has(id)) return 409;
        seen.add(id);
        return 200;
      },
      graphql: async (_token, query, variables) => {
        if (query.includes("comments(first: 15")) return { data: { node: {
          ...node, reactionGroups: [], comments: {
            totalCount: total, nodes: [comment], pageInfo: { hasNextPage: false, hasPreviousPage: false },
          },
        } } };
        if (query.includes("hasDiscussionsEnabled")) return { data: { repository: { id: target.repo.id, hasDiscussionsEnabled: true } } };
        if (query.includes("addDiscussionComment")) {
          if (variables.input.discussionId === "D_124") {
            newPosts++;
            return { data: { addDiscussionComment: { comment: { id: "DC_124" } } } };
          }
          assert.equal(variables.input.discussionId, "D_1");
          if (variables.input.replyToId) {
            assert.equal(variables.input.replyToId, "DC_1");
            replyCount++;
            actions.push("reply");
          } else {
            assert.equal(variables.input.body, "new comment");
            total++;
            writes++;
          }
          return { data: { addDiscussionComment: { comment: { id: "DC_2" } } } };
        }
        if (query.includes("viewerCanUpdate viewerCanDelete viewerCanReact")) return { data: { node: {
          ...comment, id: variables.id, discussion: { id: variables.id === "DC_other" ? "D_other" : "D_1" },
          replies: { totalCount: variables.id === "DC_1" ? replyCount : 0 },
        } } };
        if (query.includes("updateDiscussionComment")) {
          actions.push("edit");
          return { data: { updateDiscussionComment: { comment: { id: variables.input.commentId } } } };
        }
        if (query.includes("addReaction") || query.includes("removeReaction")) {
          const name = query.includes("addReaction") ? "addReaction" : "removeReaction";
          actions.push(name);
          assert.equal(variables.input.content, "HEART");
          return { data: { [name]: { subject: { id: variables.input.subjectId } } } };
        }
        if (query.includes("deleteDiscussionComment")) {
          assert.deepEqual(Object.keys(variables.input).sort(), ["clientMutationId", "id"]);
          assert.ok(["DC_1", "DC_2"].includes(variables.input.id));
          actions.push("delete:" + variables.input.id);
          if (variables.input.id === "DC_2") replyCount--;
          return { data: { deleteDiscussionComment: { clientMutationId: variables.input.clientMutationId } } };
        }
        throw new Error("Unexpected user query");
      },
    },
    ASSETS: { fetch: async (request) => {
      assert.ok(request.url.endsWith(discussionRegistry));
      return Response.json(registry);
    } },
  };
  env.COMMENTS = new CommentsInternal(null, env);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (String(url).endsWith("/access_tokens")) {
      installations++;
      const { repositories, permissions } = JSON.parse(options.body);
      assert.deepEqual(repositories, ["mori-blog-discussions"]);
      assert.ok(["read", "write"].includes(permissions.discussions));
      return Response.json({ token: "test-installation-" + permissions.discussions, expires_at: new Date(Date.now() + 3600_000).toISOString() });
    }
    const { query, variables } = JSON.parse(options.body);
    if (query.includes("createDiscussion")) {
      assert.equal(options.headers.Authorization, "Bearer test-installation-write");
      assert.equal(variables.input.repositoryId, target.repo.id);
      assert.equal(variables.input.categoryId, target.category.id);
      assert.equal(variables.input.title, "124");
      assert.match(variables.input.body, /^# 124\n\nhttps:\/\/komori\.cc\/blog\/124\n\n<!-- sha1: [a-f0-9]+ -->$/);
      creations++;
      return Response.json({ data: { createDiscussion: { discussion: { ...node, id: "D_124", title: "124" } } } });
    }
    assert.equal(options.headers.Authorization, "Bearer test-installation-read");
    if (query.includes("query DiscussionById")) return Response.json({ data: {
      node: variables.id === "D_124" ? { ...node, id: "D_124", title: "124" } : node,
    } });
    if (query.includes("discussions(first: 100")) {
      assert.equal(variables.category, target.category.id);
      return Response.json({ data: { repository: { discussions: { nodes: [], pageInfo: { hasNextPage: false } } } } });
    }
    if (query.includes("search(type: DISCUSSION")) {
      if (variables.query.endsWith('in:title "124"')) return Response.json({ data: { search: { nodes: [] } } });
      assert.equal(variables.query, 'repo:komorisam/mori-blog-discussions category:"Announcements" in:title "123"');
      return Response.json({ data: { search: { nodes: [categoryMismatch ? { ...node, category: { id: "other" } } : node] } } });
    }
    if (query.includes("comments(first: 100")) return Response.json({ data: { node: {
      comments: variables.discussionId === "D_124"
        ? { totalCount: newPosts, nodes: [], pageInfo: { hasNextPage: false } }
        : { totalCount: total, nodes: [{ replies: { totalCount: replyCount } }], pageInfo: { hasNextPage: false } },
    } } });
    if (query.includes("comments(first: 15")) return Response.json({ data: { node: {
      ...node, reactionGroups: [], comments: {
        totalCount: total, nodes: [comment], pageInfo: { hasNextPage: false, hasPreviousPage: false },
      },
    } } });
    throw new Error("Unexpected installation query");
  };
  try {
    const url = start + "/api/comments?scope=article&target=123";
    const req = (data, token = randomToken()) => new Request(url, {
      method: "POST", headers: { Origin: start, ...(token && { Cookie: COOKIE.site + "=" + token }) },
      body: JSON.stringify(data),
    });
    const read = await website.fetch(new Request(url), env);
    assert.equal(read.status, 200);
    const data = await read.json();
    assert.equal(data.count, 3);
    assert.equal(data.includePermissions, false);
    assert.equal(data.discussion.title, "123 historical title");
    const input = { action: "post", requestId: crypto.randomUUID(), body: "new comment" };
    assert.equal((await website.fetch(req(input, null), env)).status, 401);
    for (const action of ["post", "reply", "edit", "add", "remove", "delete"]) {
      const blocked = await website.fetch(req({ ...input, action }), env);
      assert.equal(blocked.status, 403);
      assert.equal((await blocked.json()).error, "EMAIL_VERIFICATION_REQUIRED");
    }
    assert.equal((await website.fetch(new Request(url, {
      headers: { Cookie: COOKIE.site + "=" + randomToken() },
    }), env)).status, 200);
    emailVerified = true;
    assert.equal((await website.fetch(req([]), env)).status, 400);
    const result = await website.fetch(req(input), env);
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), { ok: true, delta: 1, count: 4 });
    assert.equal((await website.fetch(req(input), env)).status, 409);
    assert.equal((await website.fetch(req({ action: "edit", id: "DC_other", body: "wrong thread", requestId: crypto.randomUUID() }), env)).status, 404);
    const mutation = async (action, fields) => {
      const response = await website.fetch(req({ action, requestId: crypto.randomUUID(), ...fields }), env);
      assert.equal(response.status, 200, action);
      return response.json();
    };
    assert.equal((await mutation("reply", { id: "DC_1", body: "a reply" })).count, 5);
    await mutation("edit", { id: "DC_2", body: "edited" });
    await mutation("add", { id: "DC_2", reaction: "HEART" });
    await mutation("remove", { id: "DC_2", reaction: "HEART" });
    assert.equal((await mutation("delete", { id: "DC_2" })).count, 4);
    assert.deepEqual(await mutation("delete", { id: "DC_1" }), { ok: true, delta: 0, count: 4 });
    assert.deepEqual(actions, ["reply", "edit", "addReaction", "removeReaction", "delete:DC_2", "delete:DC_1"]);
    assert.equal(writes, 1);
    assert.equal(installations, 1);
    const prepared = await website.fetch(new Request(start + "/api/comments?scope=article&target=124", {
      method: "POST", headers: { Origin: start, Cookie: COOKIE.site + "=" + randomToken() },
      body: JSON.stringify({ action: "discussion", requestId: crypto.randomUUID() }),
    }), env);
    assert.equal(prepared.status, 200);
    assert.equal((await prepared.json()).discussionUrl, node.url);
    assert.equal(creations, 1);
    assert.equal(newPosts, 0);
    const creationRequest = new Request(start + "/api/comments?scope=article&target=124", {
      method: "POST", headers: { Origin: start, Cookie: COOKIE.site + "=" + randomToken() },
      body: JSON.stringify({ action: "post", body: "first comment", requestId: crypto.randomUUID() }),
    });
    assert.equal((await website.fetch(creationRequest, env)).status, 200);
    assert.equal(creations, 1);
    assert.equal(newPosts, 1);
    assert.equal(installations, 2);
    assert.deepEqual([...links.values()], ["D_124"]);
    categoryMismatch = true;
    assert.equal((await website.fetch(new Request(url), env)).status, 502);
    const safe = sanitizeMarkdownHtml(renderMarkdown(
      "<img src=x onerror=alert(1)> [x](javascript:alert%281%29) **bold**",
      { mode: MARKDOWN_MODE_CUSTOM, parserOptions: COMMENT_MARKDOWN.parserOptions },
    ));
    assert.ok(!safe.includes("onerror"));
    assert.ok(!safe.includes('href="javascript:'));
    assert.ok(safe.includes("<strong>bold</strong>"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("separate public and private release files, authenticated Pagefind and old path rejection", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "mori-vault-"));
  const secret = "vaultsentinelchaptertext";
  const write = async (file, data) => {
    const target = path.join(root, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, typeof data === "string" ? data : JSON.stringify(data));
  };
  const dir = ".output/content-build";
  const novel = dir + "/novel";
  const search = path.join(root, ".output/novel-search");
  const objects = new Map();
  const orig = globalThis.fetch;
  try {
    await write(novel + "/index.json", { "1": { volumeInfo: { title: "Volume", uuid: "v" }, chapters: [
      { path: "1/chap.md", title: "Chapter", uuid: "chapter", summary: secret, markdown: secret },
    ] } });
    await write(novel + "/1/chap.md", secret);
    await write(novel + "/images/private.webp", "private-image");
    await write(novel + "/images/shared.webp", "already published blog image");
    await write(dir + "/post/images/shared.webp", "already published blog image");
    await write(novel + "/images/_optimized/manifest.json", { version: 1, images: {
      [publicCovers[0]]: { width: 640, height: 480, variants: [{ src: "_optimized/abc-640.webp", width: 640 }] },
      "private.webp": { width: 50, height: 50, variants: [{ src: "_optimized/dead-50.webp", width: 50 }] },
    } });
    await write(novel + "/images/_optimized/abc-640.webp", "cover-variant");
    await write(novel + "/images/_optimized/dead-50.webp", "private-variant");
    for (const cover of publicCovers) await write(novel + "/images/" + cover, cover);
    for (const file of ["post/index.json", "kaiming/index.css", "_headers", "_redirects", "404.html"]) await write(dir + "/" + file, "public");
    await write("dist/site-data/articles.json", []);
    await write("dist/novel/chapter.html", "<main>Chapter</main>");

    for (const [outputPath, content, type] of [
      [search, secret, "novel"], [path.join(root, "dist/pagefind"), "publicsentinelblogtext", "blog"],
    ]) {
      const { index, errors } = await createIndex();
      assert.deepEqual(errors, []);
      assert.deepEqual((await index.addCustomRecord({ url: "/" + type, content, language: "en", meta: { type }, filters: { type: [type] } })).errors, []);
      assert.deepEqual((await index.writeFiles({ outputPath })).errors, []);
      await index.deleteIndex();
    }
    await pruneBuildAssets(path.join(root, "dist"));
    const version = await sealNovelRelease(root);
    assert.equal(await includePublicContent(root), version);
    assert.equal(await assertNovelRelease(root), version);
    assert.equal(await readFile(path.join(root, "dist/content/post/index.json"), "utf8"), "public");
    await assert.rejects(readFile(path.join(root, "dist/content/novel/1/chap.md")), { code: "ENOENT" });
    assert.equal(await readFile(path.join(root, "dist/content/post/images/shared.webp"), "utf8"), "already published blog image");
    await assert.rejects(readFile(path.join(root, "dist/content/novel/images/shared.webp")), { code: "ENOENT" });
    await write("dist/content/novel/index.json", "invalid");
    await assert.rejects(assertNovelRelease(root), /Unverified bundled content/);
    await includePublicContent(root);
    const base = "/api/novel/" + version;
    const manifest = await readFile(path.join(root, ".output/novel-vault.json"));
    objects.set("v1/versions/" + version + ".json", manifest);
    for (const [key, value] of Object.entries(JSON.parse(manifest))) {
      const [kind, ...rest] = key.split("/");
      objects.set("v1/objects/" + value, await readFile(path.join(kind === "search" ? search : path.join(root, novel), ...rest)));
    }
    const publicRoot = path.join(root, ".output/content");
    const rawEnv = { ASSETS: { async fetch(req) {
      const value = await readFile(path.join(publicRoot, new URL(req.url).pathname)).catch(() => null);
      return new Response(value, { status: value ? 200 : 404 });
    } } };
    const contents = await readdir(path.join(publicRoot, "novel"));
    assert.deepEqual(contents.sort(), ["images", "index.json"]);
    assert.ok(!(await readFile(path.join(publicRoot, "novel/index.json"), "utf8")).includes(secret));
    for (const url of ["/novel/1/chap.md", "/novel/images/private.webp", "/novel/images/_optimized/dead-50.webp"]) {
      assert.equal((await raw.fetch(new Request("https://raw.komori.cc" + url), rawEnv)).status, 404);
    }
    assert.equal((await raw.fetch(new Request("https://raw.komori.cc/novel/images/_optimized/abc-640.webp"), rawEnv)).status, 200);
    for (const legacy of ["/pagefind-novel/pagefind.js", "/archive/article/legacy.md"]) {
      assert.equal((await website.fetch(new Request(start + legacy), {})).status, 404);
    }

    const session = randomToken();
    let signedIn = true;
    const env = {
      MORI_AUTH: { verify: async (token) => token === session && signedIn ? { canReadNovel: true } : null },
      NOVEL_VAULT: {
        get: async (key) => objects.has(key) ? { ...new Response(objects.get(key)), body: new Response(objects.get(key)).body,
          size: objects.get(key).length, json: async () => JSON.parse(objects.get(key)) } : null,
        head: async (key) => objects.has(key) ? { size: objects.get(key).length } : null,
      },
    };
    for (const url of ["/chapters/1/chap.md", "/assets/images/private.webp", "/search/pagefind.js", "/search/pagefind-worker.js"]) {
      const response = await website.fetch(new Request(start + base + url), env);
      assert.equal(response.status, 401);
      assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    }
    const request = (resource, method = "GET") => website.fetch(new Request(start + base + resource, {
      method, headers: { Cookie: COOKIE.site + "=" + session },
    }), env);
    assert.equal(await (await request("/chapters/1/chap.md")).text(), secret);
    assert.equal(await (await request("/assets/images/private.webp")).text(), "private-image");
    assert.equal(await (await request("/assets/images/_optimized/dead-50.webp")).text(), "private-variant");
    assert.equal((await request("/assets/images/%2fprivate.webp")).status, 404);
    assert.equal((await request("/assets/images/%252e%252e/1/chap.md")).status, 404);
    assert.equal((await request("/search/pagefind-worker.js")).headers.get("Content-Type"), "text/javascript; charset=utf-8");
    assert.equal((await request("/search/pagefind-entry.json", "HEAD")).body, null);
    assert.equal((await request("/search/wasm.unknown.pagefind")).status, 200);

    const resources = new Set();
    globalThis.fetch = async (url) => {
      const pathname = new URL(String(url), start).pathname;
      resources.add(pathname);
      if (pathname.startsWith(base)) return request(pathname.slice(base.length));
      if (pathname.startsWith("/pagefind/")) return new Response(await readFile(path.join(root, "dist", pathname)));
      throw new Error("Unexpected Pagefind path");
    };
    for (const [dir, basePath, type] of [[search, base + "/search/", "novel"], [path.join(root, "dist/pagefind"), "/pagefind/", "blog"]]) {
      const pagefind = await import(pathToFileURL(path.join(dir, "pagefind.js")));
      const engine = pagefind.createInstance({ basePath });
      try {
        await engine.init();
        assert.deepEqual(Object.keys((await engine.filters()).type), [type]);
        const result = await engine.search(secret);
        assert.equal(result.results.length, type === "novel" ? 1 : 0);
        if (type === "novel") assert.equal((await result.results[0].data()).meta.type, "novel");
      } finally {
        await engine.destroy();
      }
    }
    assert.ok([...resources].some((url) => url.startsWith(base + "/search/fragment/")));
    signedIn = false;
    assert.equal((await request("/search/pagefind-entry.json")).status, 401);
    await write("dist/pagefind-novel/pagefind.js", "stale");
    await assert.rejects(assertNovelRelease(root), /Unexpected public archive, search/);
    await rm(path.join(root, "dist/pagefind-novel"), { recursive: true });
    await write("dist/novel/leak.txt", secret);
    await assert.rejects(assertNovelRelease(root), /Private novel file/);
    await rm(path.join(root, "dist/novel/leak.txt"));
    await write(".output/content/post/leak.md", secret);
    await assert.rejects(assertNovelRelease(root), /Private novel document/);
  } finally {
    globalThis.fetch = orig;
    await rm(root, { recursive: true, force: true });
  }
});


test("native website version previews only serve public assets", async () => {
  const env = {
    WEBSITE_VERSION: { id: "version-id" },
    ASSETS: { fetch: async () => new Response("version content") },
    PUBLIC_API: { fetch: async () => { throw new Error("Preview forwarded to production API"); } },
    MORI_AUTH: { verify: async () => { throw new Error("Preview used production auth"); } },
  };
  const production = await website.fetch(new Request(start + "/api/version"), env);
  assert.deepEqual(await production.json(), { version: "version-id" });
  assert.match(production.headers.get("Cache-Control"), /no-store/);
  const mismatch = await website.fetch(new Request(start + "/api/version", {
    headers: { "Cloudflare-Workers-Version-Overrides": 'mori-website="another-version"' },
  }), env);
  assert.equal(mismatch.status, 404);
  for (const [origin, headers] of [
    ["https://version-mori-website.example.workers.dev", {}],
    [start, { "Cloudflare-Workers-Version-Overrides": 'mori-website="version-id"' }],
  ]) {
    const response = await website.fetch(new Request(origin + "/content/post/index.json", { headers }), env);
    assert.equal(await response.text(), "version content");
    assert.equal(response.headers.get("X-Robots-Tag"), "noindex, nofollow");
    assert.match(response.headers.get("Content-Security-Policy"), /^sandbox/);
    const version = await website.fetch(new Request(origin + "/api/version", { headers }), env);
    assert.deepEqual(await version.json(), { version: "version-id" });
    for (const path of ["/auth/login", "/api/auth/session", "/api/github/discussions/counts", "/api/novel/version/search/pagefind.js"])
      assert.equal((await website.fetch(new Request(origin + path, { headers }), env)).status, 404);
    assert.equal((await website.fetch(new Request(origin + "/api/comments", { method: "POST", headers }), env)).status, 404);
  }
});

test("comment attachments enforce media types, signatures, targets, identity and GitHub limits", async () => {
  const { handleCommentAttachment } = await import("../../workers/api/comments/attachments.js");
  const { attachmentLimits, mediaAttachmentTypes } = await import("../../shared/comment-attachments.js");
  const target = { ...discussionScopes.article, scope: "article" };
  const signatures = {
    png: "\x89PNG\r\n\x1a\n", jpg: "\xff\xd8\xff", jpeg: "\xff\xd8\xff", gif: "GIF89a",
    svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>', webp: "RIFF0000WEBP",
    mp4: "0000ftypisom", mov: "0000ftypqt  ", webm: "\x1aE\xdf\xa3",
  };
  const bytesFor = (extension) => Uint8Array.from(signatures[extension], (character) => character.charCodeAt(0));
  const env = {
    MORI_SITE_ORIGIN: start,
    MORI_COMMENT_AUTH: { user: async () => ({ id: "visitor", login: "visitor", emailVerified: true }) },
    COMMENT_WRITE_LIMIT: { limit: async () => ({ success: true }) },
    COMMENT_READ_LIMIT: { limit: async () => ({ success: true }) },
  };
  const url = "https://github.com/user-attachments/assets/12345678-1234-1234-1234-123456789012";
  let uploads = 0;
  const mock = { upload: async ({ body, size }) => {
    let received = 0;
    for await (const chunk of body) received += chunk.length;
    assert.equal(received, size);
    uploads++;
    return { url };
  } };
  const request = (name, bytes, extra = {}) => new Request(start + "/api/comments/attachments", {
    method: "POST", headers: {
      Origin: start, "X-Attachment-Name": encodeURIComponent(name), "X-Attachment-Size": String(bytes.length),
      "Content-Type": mediaAttachmentTypes[name.split(".").at(-1)]?.mime || "application/octet-stream", ...extra,
    }, body: bytes,
  });
  const send = (name, bytes, extra = {}, overrides = {}) =>
    handleCommentAttachment(request(name, bytes, extra), { ...env, ...overrides }, "session", target, mock);
  const unverified = await send("file.png", bytesFor("png"), {}, {
    MORI_COMMENT_AUTH: { user: async () => ({ id: "visitor", login: "visitor", emailVerified: false }) },
  });
  assert.deepEqual([unverified.status, unverified.body.error], [403, "EMAIL_VERIFICATION_REQUIRED"]);
  for (const extension of Object.keys(mediaAttachmentTypes)) {
    const result = await send("附件." + extension, bytesFor(extension));
    assert.equal(result.status, 201, extension);
    assert.equal(result.body.url, url);
    assert.equal(result.body.kind, mediaAttachmentTypes[extension].kind);
  }
  const originalUploads = uploads;
  assert.equal((await send("file.pdf", new Uint8Array([1]))).status, 415);
  assert.equal((await send("file.png", new TextEncoder().encode("<script>bad</script>"))).status, 400);
  assert.equal((await send("file.png", bytesFor("png"), { "Content-Type": "text/html" })).status, 415);
  assert.equal((await send("../file.png", bytesFor("png"))).status, 400);
  assert.equal((await send("file.png", bytesFor("png"), { "X-Attachment-Name": "%FF" })).status, 400);
  assert.equal((await send("file.png", bytesFor("png"), { Origin: "https://other.example" })).status, 403);
  assert.equal((await send("file.png", bytesFor("png"), {}, { MORI_COMMENT_AUTH: { user: async () => null } })).status, 401);
  assert.equal((await send("file.png", bytesFor("png"), {}, { COMMENT_WRITE_LIMIT: { limit: async () => ({ success: false }) } })).status, 429);
  const png = bytesFor("png");
  assert.equal((await send("file.png", png, { "X-Attachment-Size": String(png.length + 1) })).status, 400);
  assert.equal((await send("file.png", png, { "X-Attachment-Size": "1" })).status, 413);
  assert.equal((await handleCommentAttachment(request("file.png", png), env, "session", {
    ...target, repo: { ...target.repo, name: "someone/else" },
  }, mock)).status, 404);
  assert.equal(uploads, originalUploads);

  for (const [extension, maximum, settings] of [
    ["png", attachmentLimits.image, {}],
    ["mp4", attachmentLimits.video, {}],
    ["mp4", attachmentLimits.paidVideo, { MORI_ATTACHMENT_PAID_VIDEO_REPOS: target.repo.name }],
  ]) {
    const chunk = new Uint8Array(64 * 1024);
    chunk.set(bytesFor(extension));
    let sent = 0;
    const body = new ReadableStream({ pull(controller) {
      if (sent === maximum) { controller.close(); return; }
      const length = Math.min(chunk.length, maximum - sent);
      controller.enqueue(chunk.subarray(0, length));
      sent += length;
    } });
    const big = new Request(start + "/api/comments/attachments", {
      method: "POST", duplex: "half", body, headers: {
        Origin: start, "X-Attachment-Name": "max." + extension, "X-Attachment-Size": String(maximum),
        "Content-Type": mediaAttachmentTypes[extension].mime,
      },
    });
    assert.equal((await handleCommentAttachment(big, { ...env, ...settings }, "session", target, mock)).status, 201);
    assert.equal((await send("max." + extension, bytesFor(extension), { "X-Attachment-Size": String(maximum + 1) }, settings)).status, 413);
  }
});

test("GitHub upload uses the dedicated credential, verified repository id and validated final URL", async () => {
  const { handleCommentAttachment } = await import("../../workers/api/comments/attachments.js");
  const target = { ...discussionScopes.article, scope: "article" };
  const env = {
    GITHUB_ATTACHMENTS_TOKEN: "github_pat_test-only", MORI_SITE_ORIGIN: start,
    MORI_COMMENT_AUTH: { user: async () => ({ id: "visitor", login: "visitor", emailVerified: true }) },
    COMMENT_WRITE_LIMIT: { limit: async () => ({ success: true }) },
  };
  const bytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  const request = () => new Request(start + "/api/comments/attachments", {
    method: "POST", headers: { Origin: start, "X-Attachment-Name": "test.svg", "X-Attachment-Size": String(bytes.length), "Content-Type": "image/svg+xml" }, body: bytes,
  });
  let finalUrl = "https://github.com/user-attachments/assets/12345678-1234-1234-1234-123456789012";
  let uploadStatus = 201;
  const fetchGithub = async (input, options) => {
    assert.equal(options.headers.Authorization, "Bearer " + env.GITHUB_ATTACHMENTS_TOKEN);
    assert.equal(options.redirect, "manual");
    const url = new URL(input);
    if (url.hostname === "api.github.com") return Response.json({ id: 123, node_id: target.repo.id, full_name: target.repo.name, private: false, permissions: { push: true } });
    assert.equal(url.origin, "https://uploads.github.com");
    assert.equal(url.pathname, "/user-attachments/assets");
    assert.equal(url.searchParams.get("repository_id"), "123");
    assert.equal(url.searchParams.get("content_type"), "image/svg+xml");
    assert.equal(await new Response(options.body).text(), new TextDecoder().decode(bytes));
    return Response.json({ url: finalUrl }, { status: uploadStatus });
  };
  const options = { fetchGithub, fixedLength: () => new TransformStream() };
  assert.equal((await handleCommentAttachment(request(), env, "session", target, options)).status, 201);
  finalUrl = "https://example.com/file.svg";
  assert.equal((await handleCommentAttachment(request(), env, "session", target, options)).body.error, "ATTACHMENT_INVALID_RESPONSE");
  uploadStatus = 404;
  assert.equal((await handleCommentAttachment(request(), env, "session", target, options)).body.error, "ATTACHMENT_AUTHORIZATION_FAILED");
  uploadStatus = 422;
  assert.equal((await handleCommentAttachment(request(), env, "session", target, options)).body.error, "ATTACHMENT_REJECTED");
  uploadStatus = 429;
  assert.equal((await handleCommentAttachment(request(), env, "session", target, options)).status, 429);
});

test("attachment queue preserves batch order, draft position, cancellation and already uploaded retries", async () => {
  const { createRenderer, ref, nextTick } = await import("vue");
  const { useCommentAttachments } = await import("../../src/features/comments/composables/useCommentAttachments.js");
  const body = ref("before after");
  let queue;
  let requests = 0;
  let firstUpload;
  const renderer = createRenderer({ createComment: () => ({}), insert() {}, remove() {}, parentNode() {}, nextSibling() {} });
  const app = renderer.createApp({ setup() {
    queue = useCommentAttachments(body, () => ({ scope: "article", target: "example" }), {
      capabilities: async () => ({ available: true, imageMaxBytes: 10 * 1024 * 1024 }),
      upload: async (file) => {
        requests++;
        if (requests === 1) await new Promise((resolve) => { firstUpload = resolve; });
        return { name: file.name, kind: "image", url: `https://github.com/user-attachments/assets/12345678-1234-1234-1234-${String(requests).padStart(12, "0")}` };
      },
    });
    return () => null;
  } });
  app.mount({});
  const wait = async (condition) => {
    for (let attempt = 0; attempt < 100 && !condition(); attempt++) await new Promise((resolve) => setTimeout(resolve, 1));
    assert.ok(condition());
  };
  queue.add([new File(["a"], "one.png"), new File(["b"], "two.png")], 7);
  await wait(() => firstUpload);
  assert.equal(queue.pending, true);
  body.value = "prefix " + body.value;
  firstUpload();
  await wait(() => !queue.pending);
  assert.ok(body.value.startsWith("prefix before "));
  assert.ok(body.value.indexOf("one.png") < body.value.indexOf("two.png"));
  assert.ok(body.value.endsWith("after"));
  assert.equal(queue.previews.size, 2);
  assert.ok(!body.value.includes("blob:"));
  assert.equal(requests, 2);
  body.value = "x".repeat(9990);
  queue.add([new File(["a"], "three.png")], body.value.length);
  await wait(() => !queue.pending);
  const uploaded = queue.items.at(-1);
  assert.equal(uploaded.error, "ATTACHMENT_BODY_TOO_LONG");
  assert.ok(uploaded.attachment);
  body.value = "short";
  queue.retry(uploaded);
  await wait(() => !queue.pending);
  assert.equal(requests, 3);
  assert.ok(body.value.includes("three.png"));
  queue.add([new File(["a"], "four.png"), new File(["b"], "cancel.png")]);
  const cancelled = queue.items.at(-1);
  queue.cancel(cancelled);
  await wait(() => !queue.pending);
  assert.equal(cancelled.status, "cancelled");
  assert.ok(!body.value.includes("cancel.png"));
  assert.deepEqual(queue.add([new File(["a"], "document.pdf")]), ["document.pdf"]);
  await nextTick();
  app.unmount();
  assert.equal(queue.previews.size, 0);
});

test("private comment attachments use signed GitHub resources and minimized comments hide them", async () => {
  const { handleComments } = await import("../../workers/api/comments/comments.js");
  const { mediaAttachmentTypes } = await import("../../shared/comment-attachments.js");
  const target = { ...discussionScopes.article, scope: "article", term: "private attachment fixture", privateRepository: true };
  const discussion = { id: "D_private", title: target.term, repository: { id: target.repo.id, isPrivate: true }, category: target.category };
  let minimized = false;
  const references = Object.keys(mediaAttachmentTypes).map((extension, index) => ({
    extension, uuid: "12345678-1234-1234-1234-" + String(index).padStart(12, "0"),
  }));
  const body = references.map(({ uuid }) => "https://github.com/user-attachments/assets/" + uuid).join("\n\n");
  const html = references.map(({ extension, uuid }) => `<img src="https://private-user-images.githubusercontent.com/123/456-${uuid}.${extension}?jwt=fixture">`).join("");
  const graphql = async (query) => {
    if (query.includes("query DiscussionById")) return { node: discussion };
    assert.ok(query.includes("query DiscussionReplies"));
    assert.ok(query.includes("bodyHTML"));
    return { node: { discussion: { id: discussion.id }, replyTo: null, replies: {
      totalCount: 1, nodes: [{ id: "DC_reply", body, bodyHTML: html, isMinimized: minimized }],
    } } };
  };
  const env = {
    MORI_COMMENT_AUTH: { user: async () => ({ id: "viewer", login: "viewer" }), discussion: async () => discussion.id },
    COMMENT_READ_LIMIT: { limit: async () => ({ success: true }) },
  };
  const request = () => handleComments(new Request("https://komori.cc/api/comments?parent=DC_parent"), env, "session", target, {
    createClient: async () => ({ graphql }), userGraphql: (_viewer, query) => graphql(query),
  });
  const read = await request();
  assert.equal(read.status, 200);
  const reply = read.body.replies.nodes[0];
  assert.equal(reply.body, body);
  assert.equal(Object.keys(reply.attachmentPreviews).length, references.length);
  assert.ok(!Object.hasOwn(reply, "bodyHTML"));
  minimized = true;
  const hidden = (await request()).body.replies.nodes[0];
  assert.equal(hidden.body, "");
  assert.ok(!Object.hasOwn(hidden, "bodyHTML"));
  assert.ok(!Object.hasOwn(hidden, "attachmentPreviews"));
});

test("comment authors and edit history map bound GitHub accounts to site nickname/username and site/GitHub avatar fallback", async () => {
  const { handleComments } = await import("../../workers/api/comments/comments.js");
  const db = database();
  for (const migration of [
    "0001_auth.sql",
    "0002_admin_features.sql",
    "0003_user_roles.sql",
    "0004_user_profiles_and_uid.sql",
    "0005_account_self_service.sql",
    "0006_first_party_auth.sql",
    "0007_user_disabled_metadata.sql",
    "0008_user_disabled_until.sql",
    "0009_user_sync_state.sql",
  ]) {
    db.sqlite.exec(await readFile(`migrations/auth/${migration}`, "utf8"));
  }
  const authEnv = { AUTH_DB: db };
  try {
    const now = Date.now();
    const r2Avatar = "/api/media/avatars/0123456789abcdef/fedcba9876543210.webp";
    authEnv.AUTH_DB.sqlite.prepare(
      "INSERT INTO users (id, name, nickname, username, avatar_url, status, can_read_novel, created_at) VALUES (?, ?, ?, ?, ?, 'active', 1, ?)",
    ).run("u-nick", "GH Alice", "小森", "alice_site", r2Avatar, now);
    authEnv.AUTH_DB.sqlite.prepare(
      "INSERT INTO identities (provider, provider_user_id, user_id, login) VALUES ('github', ?, ?, ?)",
    ).run("1001", "u-nick", "gh-alice");

    authEnv.AUTH_DB.sqlite.prepare(
      "INSERT INTO users (id, name, nickname, username, avatar_url, status, can_read_novel, created_at) VALUES (?, ?, ?, ?, ?, 'active', 1, ?)",
    ).run("u-user", "GH Bob", null, "bob_site", "", now);
    authEnv.AUTH_DB.sqlite.prepare(
      "INSERT INTO identities (provider, provider_user_id, user_id, login) VALUES ('github', ?, ?, ?)",
    ).run("1002", "u-user", "gh-bob");

    const commentAuth = new CommentAuth(null, authEnv);
    const target = { ...discussionScopes.article, scope: "article", term: "comment author mapping fixture", privateRepository: false };
    const discussion = {
      id: "D_map",
      title: target.term,
      url: "https://github.com/KoMoriSam/mori-blog-discussions/discussions/1",
      locked: false,
      repository: { id: target.repo.id, isPrivate: false },
      category: target.category,
    };
    const graphql = async (query) => {
      if (query.includes("query DiscussionById")) return { node: discussion };
      if (query.includes("query DiscussionCommentEdits")) {
        return {
          node: {
            discussion: { id: discussion.id },
            isMinimized: false,
            includesCreatedEdit: false,
            createdAt: "2026-01-01T00:00:00Z",
            userContentEdits: {
              pageInfo: { hasPreviousPage: false, startCursor: null },
              nodes: [
                { id: "E1", editedAt: "2026-01-02T00:00:00Z", deletedAt: null, editor: { login: "gh-alice", databaseId: 1001 } },
                { id: "E2", editedAt: "2026-01-03T00:00:00Z", deletedAt: null, editor: { login: "external-gh", databaseId: 9999 } },
              ],
            },
          },
        };
      }
      if (query.includes("query DiscussionReplies")) {
        return {
          node: {
            discussion: { id: discussion.id },
            replyTo: null,
            replies: {
              totalCount: 3,
              pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null },
              nodes: [
                {
                  id: "DC_1",
                  body: "from nick user",
                  createdAt: "2026-01-01T00:00:00Z",
                  isMinimized: false,
                  author: { login: "gh-alice-renamed", databaseId: 1001, avatarUrl: "https://avatars.githubusercontent.com/u/1001?v=4", url: "https://github.com/gh-alice-renamed" },
                },
                {
                  id: "DC_2",
                  body: "from username fallback user",
                  createdAt: "2026-01-01T00:01:00Z",
                  isMinimized: false,
                  author: { login: "gh-bob", databaseId: 1002, avatarUrl: "https://avatars.githubusercontent.com/u/1002?v=4", url: "https://github.com/gh-bob" },
                },
                {
                  id: "DC_3",
                  body: "from external github user",
                  createdAt: "2026-01-01T00:02:00Z",
                  isMinimized: false,
                  author: { login: "external-gh", databaseId: 9999, avatarUrl: "https://avatars.githubusercontent.com/u/9999?v=4", url: "https://github.com/external-gh" },
                },
              ],
            },
          },
        };
      }
      throw new Error("Unexpected query: " + query);
    };
    const env = {
      MORI_COMMENT_AUTH: {
        user: async () => null,
        discussion: async () => discussion.id,
        resolveAuthors: (actors) => commentAuth.resolveAuthors(actors),
      },
      COMMENT_READ_LIMIT: { limit: async () => ({ success: true }) },
    };

    const res = await handleComments(new Request("https://komori.cc/api/comments?parent=DC_root"), env, null, target, {
      createClient: async () => ({ graphql }),
    });
    assert.equal(res.status, 200);
    const [first, second, third] = res.body.replies.nodes;
    // 1. 优先使用本站昵称与本站 R2 头像（即便 GitHub 改名也通过 databaseId 命中，且不泄露 databaseId）
    assert.equal(first.author.displayName, "小森");
    assert.equal(first.author.avatarUrl, r2Avatar);
    assert.equal(first.author.login, "gh-alice-renamed");
    assert.equal("databaseId" in first.author, false);
    // 2. 无本站昵称回退本站用户名，无本站头像回退 GitHub 头像
    assert.equal(second.author.displayName, "bob_site");
    assert.equal(second.author.avatarUrl, "https://avatars.githubusercontent.com/u/1002?v=4");
    assert.equal("databaseId" in second.author, false);
    // 3. 未绑定本站的外部 GitHub 评论者保持原 GitHub 信息
    assert.equal(third.author.displayName, undefined);
    assert.equal(third.author.login, "external-gh");
    assert.equal(third.author.avatarUrl, "https://avatars.githubusercontent.com/u/9999?v=4");

    // 4. 编辑记录同步显示本站昵称
    const hist = await handleComments(new Request("https://komori.cc/api/comments?history=DC_1"), env, null, target, {
      createClient: async () => ({ graphql }),
    });
    assert.equal(hist.status, 200);
    assert.deepEqual(hist.body.edits.map((item) => item.editor), ["external-gh", "小森"]);
  } finally {
    db.sqlite.close();
  }
});
