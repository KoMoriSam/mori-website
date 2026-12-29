import { sameChangelog } from "../../shared/changelog.js";
import { isImplementedProvider } from "../../shared/auth-providers.js";
import { testAuthPrefix, testCallback, testOrigin } from "../../shared/test-preview.js";
import { discussionRegistry, discussionTarget } from "../../shared/discussions.js";
import {
  AUTH,
  SITE,
  COOKIE,
  appendFlowCookie,
  json,
  privateHeaders,
  readCookie,
  readFlowTokens,
  redirect,
  removeFlowCookie,
  returnPath,
  sessionCookie,
  siteReturnUrl,
} from "../lib/auth-http.js";
import { hash, randomToken } from "../lib/crypto.js";
import { adminPath } from "../../shared/admin.js";
import { serveAdmin } from "./admin-gateway.js";
import { readJsonObject } from "../lib/http.js";
import { serveNovel } from "./novel.js";

async function materializeRpcResponse(response, headOnly = false) {
  const body = await response.arrayBuffer();
  return new Response(headOnly ? null : body, {
    status: response.status,
    headers: response.headers,
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const siteOrigin = env.MORI_SITE_ORIGIN || SITE;
    const authOrigin = env.MORI_AUTH_ORIGIN || AUTH;
    const testPreview = env.MORI_ENV === "test" && siteOrigin === testOrigin && env.TEST_AUTH;
    const override = request.headers.get("Cloudflare-Workers-Version-Overrides");
    const preview = url.origin !== siteOrigin || override !== null;
    if (/^\/(?:pagefind-novel|archive\/article)(?:\/|$)/i.test(path)) return json({ error: "NOT_FOUND" }, 404);
    const shellName = /^\/(admin|account)(?:\.html|\/.*)?$/.exec(path)?.[1];
    if (shellName) {
      if (!["GET", "HEAD"].includes(request.method)) return json({ error: "NOT_FOUND" }, 404);
      // Serve the prerendered /admin or /account shell for all nested client routes.
      const shell = new URL(`/${shellName}`, url);
      const response = await env.ASSETS.fetch(new Request(shell, { method: request.method }));
      const headers = new Headers(response.headers);
      for (const [key, value] of Object.entries(privateHeaders)) headers.set(key, value);
      headers.set("X-Robots-Tag", "noindex, nofollow");
      return new Response(response.body, { status: response.status, headers });
    }
    const publicContent = /^\/content(?:\/|$)/.test(path);
    if (publicContent && !["GET", "HEAD"].includes(request.method))
      return json({ error: "NOT_FOUND" }, 404);
    if (!/^\/(?:api|auth)(?:\/|$)/.test(path)) {
      // 公告 ID 来自运行时数据，直达链接复用公告列表的预渲染页面。
      const assetRequest = /^\/announcements\/[^/]+\/?$/i.test(path)
        ? new Request(new URL("/announcements", url), request)
        : request;
      const response = await env.ASSETS.fetch(assetRequest);
      if (!publicContent && !preview && env.MORI_ENV !== "test") return response;
      const headers = new Headers(response.headers);
      if (publicContent) {
        // Public attachments now share the site's origin. A direct navigation must not execute them as site code.
        headers.set("Content-Security-Policy", "sandbox; default-src 'none'");
        headers.set("X-Content-Type-Options", "nosniff");
        if (path.startsWith("/content/kaiming/")) {
          headers.set(
            "Cache-Control",
            "public, max-age=604800, stale-while-revalidate=86400",
          );
        }
      }
      if (preview || env.MORI_ENV === "test") headers.set("X-Robots-Tag", "noindex, nofollow");
      return new Response(response.body, { status: response.status, headers });
    }
    if (path === "/api/version" && request.method === "GET") {
      const version = env.WEBSITE_VERSION?.id;
      if (version && (!preview || url.origin !== siteOrigin || override === `mori-website="${version}"`))
        return json({ version });
    }
    if (path === adminPath || path.startsWith(adminPath + "/")) {
      try {
        return await serveAdmin(request, env, readCookie(request, COOKIE.site), siteOrigin, preview, ctx);
      } catch (error) {
        console.error(JSON.stringify({ event: "admin_request_failed", error: error.message }));
        return json({ error: "SERVICE_UNAVAILABLE" }, 503);
      }
    }
    if (preview) return json({ error: "NOT_FOUND" }, 404);
    if (path === "/api/changelog" && request.method === "GET") {
      // The bundle defines the public revision. KV can lag after a deployment or
      // still contain a newer revision after a native Worker rollback.
      const snapshot = await env.ASSETS.fetch(new Request(new URL("/changelog.json", url)));
      if (!snapshot.ok) return json({ error: "CHANGELOG_UNAVAILABLE" }, 503);
      const local = await snapshot.json();
      try {
        const remote = await env.PUBLIC_API?.fetch(new Request(new URL("/changelog", url)));
        if (remote?.ok) {
          const payload = await remote.json();
          if (sameChangelog(local, payload)) return json(payload);
        }
      } catch {
        // Serve the active Worker's data during KV outages and propagation.
      }
      return json({ ...local, serverTime: new Date().toISOString() });
    }
    const token = readCookie(request, COOKIE.site);
    if (token && path === "/api/announcements" && request.method === "GET" && url.searchParams.has("refresh")) {
      try {
        const latest = await env.ADMIN_API.refreshAnnouncements(token);
        if (latest) return latest;
      } catch (error) {
        console.error(JSON.stringify({ event: "announcement_refresh_failed", error: error.message }));
      }
    }
    if (token && path === "/api/site-config" && request.method === "GET" && url.searchParams.has("refresh")) {
      try {
        const latest = await env.ADMIN_API.refreshSiteConfig(token);
        if (latest) return latest;
      } catch (error) {
        console.error(JSON.stringify({ event: "site_config_refresh_failed", error: error.message }));
      }
    }
    if (env.PUBLIC_API && /^\/api\/(?:github|games|analytics|announcements|site-config|random-hero|media)(?:\/|$)/.test(path)) {
      url.pathname = path.slice(4);
      // Browsers omit `Origin` on same-origin GET/HEAD requests, while `mori-api`
      // validates `Origin` against `ALLOWED_ORIGIN` (e.g. `/analytics/stats`).
      if (
        ["GET", "HEAD"].includes(request.method) &&
        !request.headers.has("Origin") &&
        !request.headers.has("Upgrade") &&
        request.headers.get("Sec-Fetch-Site") !== "cross-site"
      ) {
        const headers = new Headers(request.headers);
        headers.set("Origin", siteOrigin);
        return env.PUBLIC_API.fetch(new Request(url, { method: request.method, headers }));
      }
      return env.PUBLIC_API.fetch(new Request(url, request));
    }
    if (!["GET", "HEAD"].includes(request.method) && request.headers.get("Origin") !== siteOrigin) {
      return json({ error: "INVALID_ORIGIN" }, 403);
    }
    try {
      if (testPreview && request.method === "GET" && [
        testAuthPrefix + "/start", testCallback, testAuthPrefix + "/logout",
      ].includes(path)) return await env.TEST_AUTH.fetch(request);
      if (
        (path === "/auth/login" ||
          path === "/auth/register" ||
          path === "/auth/complete-profile") &&
        request.method === "GET"
      ) {
        const flow = randomToken();
        const challenge = await hash(flow);
        const targetPath = returnPath(url.searchParams.get("return"));
        const isFixture = Boolean(env.LOCAL_AUTH && url.searchParams.has("fixture"));
        const isReauthorize = url.searchParams.get("reauthorize") === "1";
        const authPrefix = env.LOCAL_AUTH ? "/auth-center" : "";
        let target;
        if (isFixture) {
          target = new URL("/auth/local/login", authOrigin);
        } else if (isReauthorize && testPreview && !env.MORI_AUTH_ORIGIN) {
          target = new URL(testAuthPrefix + "/start", siteOrigin);
        } else if (isReauthorize) {
          target = new URL(`${authPrefix}/oauth/github/start`, authOrigin);
        } else if (testPreview && !env.MORI_AUTH_ORIGIN) {
          target = new URL(testAuthPrefix + "/start", siteOrigin);
        } else {
          const uiPath =
            path === "/auth/register"
              ? "/register"
              : path === "/auth/complete-profile"
                ? "/complete"
                : "/login";
          target = new URL(`${authPrefix}${uiPath}`, authOrigin);
        }
        target.search = new URLSearchParams({ challenge, return: targetPath });
        if (isFixture) target.searchParams.set("fixture", url.searchParams.get("fixture"));
        if (isReauthorize) target.searchParams.set("reauthorize", "1");
        if (url.searchParams.get("switch") === "1") target.searchParams.set("switch", "1");
        const authFailure = url.searchParams.get("auth_error");
        if (authFailure !== null) target.searchParams.set("auth_error", authFailure);
        const theme = url.searchParams.get("theme");
        if (theme && /^[\w-]{1,32}$/.test(theme)) target.searchParams.set("theme", theme);
        const locale = url.searchParams.get("locale");
        if (locale && /^[a-zA-Z-]{2,16}$/.test(locale)) target.searchParams.set("locale", locale);
        return redirect(target.href, [appendFlowCookie(request, flow)]);
      }
      const linkMatch = /^\/auth\/link\/([a-z0-9_-]+)$/.exec(path);
      if (linkMatch && request.method === "GET") {
        const [, provider] = linkMatch;
        const targetPath = returnPath(url.searchParams.get("return"));
        if (!isImplementedProvider(provider))
          return redirect(siteReturnUrl(env, targetPath, { auth_error: "link_unavailable" }).href);
        const flow = randomToken();
        const intent = await env.MORI_AUTH.createLinkIntent(token, provider, await hash(flow), targetPath);
        if (!intent?.ok) {
          if (intent?.status === 401) {
            const login = new URLSearchParams({ return: targetPath, auth_error: "link_session", switch: "1" });
            return redirect(`${siteOrigin}/auth/login?${login}`);
          }
          const auth_error =
            intent?.error === "ACCOUNT_DISABLED"
              ? "disabled"
              : intent?.error === "PROVIDER_NOT_CONFIGURED"
                ? "link_unavailable"
                : "start";
          return redirect(siteReturnUrl(env, targetPath, { auth_error }).href);
        }
        const authPrefix = env.LOCAL_AUTH ? "/auth-center" : "";
        const target = new URL(`${authPrefix}/oauth/${provider}/link`, authOrigin);
        target.search = new URLSearchParams({ intent: intent.intent, return: targetPath });
        return redirect(target.href, [appendFlowCookie(request, flow)]);
      }
      if (path === "/auth/complete" && request.method === "GET") {
        const result = await env.MORI_AUTH.redeem(
          url.searchParams.get("grant"),
          readFlowTokens(request),
          request.headers.get("User-Agent"),
          token,
        );
        const cookies = [];
        if (result) {
          cookies.push(removeFlowCookie(request, result.consumedFlow));
          cookies.push(sessionCookie(COOKIE.site, result.token, result.maxAge));
        }
        return redirect(new URL(result ? returnPath(result.returnTo) : "/?auth_error=grant", siteOrigin).href, cookies);
      }
      if (path === "/api/auth/session" && request.method === "GET") {
        if (env.MORI_AUTH.inspectSession) {
          const { session, disabled } = await env.MORI_AUTH.inspectSession(token);
          if (session) return json(session);
          if (disabled) {
            const headers = new Headers(privateHeaders);
            headers.append("Set-Cookie", sessionCookie(COOKIE.site));
            return Response.json(
              {
                profile: null,
                error: "ACCOUNT_DISABLED",
                disabledAt: disabled.disabledAt ?? null,
                disabledUntil: disabled.disabledUntil ?? null,
                disabledReason: disabled.disabledReason || "",
                account: disabled.account ?? null,
              },
              { status: 401, headers },
            );
          }
          return json({ profile: null }, token ? 401 : 200);
        }
        const session = await env.MORI_AUTH.verify(token);
        if (session) return json(session);
        return json({ profile: null }, token ? 401 : 200);
      }
      if (path === "/api/auth/logout" && request.method === "POST") {
        await env.MORI_AUTH.logout(token);
        const flowClear = new Headers(privateHeaders);
        flowClear.append("Set-Cookie", sessionCookie(COOKIE.site));
        const logoutUrl = testPreview && !env.MORI_AUTH_ORIGIN
          ? siteOrigin + testAuthPrefix + "/logout"
          : authOrigin + (env.LOCAL_AUTH ? "/auth/local/logout" : "/logout");
        return Response.json({ logoutUrl }, { headers: flowClear });
      }
      if (path === "/api/account/avatar") {
        if (request.method === "POST") {
          return await materializeRpcResponse(await env.ADMIN_API.uploadAvatar(request, token));
        }
        if (request.method === "DELETE") {
          return await materializeRpcResponse(await env.ADMIN_API.deleteAvatar(token));
        }
        return json({ error: "METHOD_NOT_ALLOWED" }, 405);
      }
      if (path === "/api/account" && request.method === "DELETE") {
        let input = null;
        try {
          input = await readJsonObject(request, { maxBytes: 4096, requireJsonContentType: true });
        } catch (error) {
          if (error.status && error.status < 500) return json({ error: error.code }, error.status);
          throw error;
        }
        const deleted = await env.MORI_AUTH.deleteAccount(token, input);
        if (!deleted?.ok) {
          return json(
            {
              error: deleted?.error || "LOGIN_REQUIRED",
              ...(deleted?.error === "ACCOUNT_DISABLED" && {
                disabledAt: deleted.disabledAt ?? null,
                disabledUntil: deleted.disabledUntil ?? null,
                disabledReason: deleted.disabledReason || "",
              }),
            },
            deleted?.status || 401,
          );
        }
        if (env.ADMIN_API?.purgeUserAvatars) {
          try {
            await env.ADMIN_API.purgeUserAvatars(deleted.userId, deleted.previousAvatarUrl);
          } catch (error) {
            console.error(JSON.stringify({ event: "account_avatar_purge_failed", error: String(error?.message || error) }));
          }
        }
        const clear = new Headers(privateHeaders);
        clear.append("Set-Cookie", sessionCookie(COOKIE.site));
        const logoutUrl = testPreview && !env.MORI_AUTH_ORIGIN
          ? siteOrigin + testAuthPrefix + "/logout"
          : authOrigin + (env.LOCAL_AUTH ? "/auth/local/logout" : "/logout");
        return Response.json({ ok: true, logoutUrl }, { headers: clear });
      }
      if (path === "/api/account" || path.startsWith("/api/account/")) {
        const read = request.method === "GET" || request.method === "HEAD";
        let input = null;
        const requiresJsonBody =
          !read &&
          (path === "/api/account/profile" ||
            path === "/api/account/sync" ||
            path === "/api/account/password" ||
            (request.method === "POST" && path === "/api/account/email/change") ||
            path === "/api/account/email/verify/confirm" ||
            path === "/api/account/passkeys/register/verify" ||
            (request.method === "PATCH" && path.startsWith("/api/account/passkeys/")));
        const optionalJsonBody =
          !read &&
          !requiresJsonBody &&
          (path === "/api/account/email/verify/send" ||
            path === "/api/account/passkeys/register/options") &&
          (request.headers.get("Content-Type") || "").toLowerCase().includes("application/json");
        if (requiresJsonBody || optionalJsonBody) {
          try {
            input = await readJsonObject(request, {
              maxBytes: path === "/api/account/sync" ? 65_536 : 16_384,
              requireJsonContentType: true,
            });
          } catch (error) {
            if (error.status && error.status < 500) {
              if (optionalJsonBody && error.code === "INVALID_JSON") input = {};
              else return json({ error: error.code }, error.status);
            } else {
              throw error;
            }
          }
        }
        const forwardHeaders = new Headers();
        const ua = request.headers.get("User-Agent");
        const ip = request.headers.get("CF-Connecting-IP");
        if (ua) forwardHeaders.set("User-Agent", ua);
        if (ip) forwardHeaders.set("CF-Connecting-IP", ip);
        const response = await env.MORI_AUTH.account(
          new Request(url, { method: read ? "GET" : request.method, headers: forwardHeaders }),
          token,
          input,
        );
        return await materializeRpcResponse(response, request.method === "HEAD");
      }
      if (path.startsWith("/api/novel/") && ["GET", "HEAD"].includes(request.method)) {
        const session = await env.MORI_AUTH.verify(token, { allowTempDisabled: true });
        if (!session) return json({ error: "LOGIN_REQUIRED" }, 401);
        if (session.restriction) return json({ error: "ACCOUNT_DISABLED", ...session.restriction }, 403);
        if (!session.canReadNovel) return json({ error: "READING_FORBIDDEN" }, 403);
        return await serveNovel(request, env, path.slice("/api/novel/".length));
      }
      if (["/api/comments", "/api/comments/attachments"].includes(path) && ["GET", "POST"].includes(request.method)) {
        const index = await env.ASSETS.fetch(new Request(`${siteOrigin}/${discussionRegistry}`));
        if (!index.ok) return json({ error: "COMMENTS_UNAVAILABLE" }, 503);
        const target = discussionTarget(await index.json(), url.searchParams.get("scope"), url.searchParams.get("target"), env);
        if (!target) return json({ error: "DISCUSSION_NOT_FOUND" }, 404);
        const result = await env.COMMENTS.handle(request, token, target);
        if (result.audit && result.status === 200 && env.MORI_ADMIN_AUTH?.recordAudit) {
          const write = env.MORI_ADMIN_AUTH.recordAudit(token, result.audit).catch((error) => {
            console.error(JSON.stringify({ event: "comment_audit_failed", error: String(error?.message || error) }));
          });
          if (ctx?.waitUntil) ctx.waitUntil(write);
          else await write;
        }
        return json(result.body, result.status, result.headers);
      }
      return json({ error: "NOT_FOUND" }, 404);
    } catch {
      const requestId = crypto.randomUUID();
      console.error(JSON.stringify({ event: "website_request_failed", requestId, route: path.startsWith("/auth/") ? "auth" : "api" }));
      if (path.startsWith("/auth/link/")) {
        return redirect(siteReturnUrl(env, url.searchParams.get("return"), {
          auth_error: "unavailable", auth_request: requestId,
        }).href);
      }
      if (path === "/auth/complete" || path === "/auth/login")
        return redirect(new URL(`/?auth_error=unavailable&auth_request=${requestId}`, siteOrigin).href);
      return json({ error: "SERVICE_UNAVAILABLE", requestId }, 503);
    }
  },
};
