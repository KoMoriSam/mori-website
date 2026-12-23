import { meetsAdminEmailRequirement } from "../../shared/email-access.js";
import { adminErrors, adminPath } from "../../shared/admin.js";
import { hasCapability } from "../../shared/roles.js";
import { releaseFile } from "../../shared/novel-release.js";
import { json } from "../lib/auth-http.js";
import { readJsonObject } from "../lib/http.js";

function requiredCapability(subpath) {
  if (/^\/games(?:\/|$)/.test(subpath)) return "admin.games";
  if (/^\/(?:site-config|media)(?:\/|$)/.test(subpath)) return "admin.siteConfig";
  if (/^\/system(?:\/|$)/.test(subpath)) return "admin.system";
  return "admin.access";
}

function describeAudit(subpath, method, input) {
  const segments = subpath.replace(/^\//, "").split("/").filter(Boolean);
  const [resource, first, second, third] = segments;
  if (resource === "announcements") {
    if (first === "backups" && third === "restore") return { action: "restore", resource, targetId: second };
    if (first === "batch" && method === "POST") {
      return { action: "batch-" + (input?.action || "update"), resource, targetId: `${input?.ids?.length ?? 0} items` };
    }
    if (method === "POST" && !first) return { action: "create", resource, targetId: input?.item?.id ?? null, summary: input?.item?.title ?? "" };
    if (method === "PUT" && first) return { action: "update", resource, targetId: decodeURIComponent(first), summary: input?.item?.title ?? "" };
    if (method === "DELETE" && first) return { action: "delete", resource, targetId: decodeURIComponent(first) };
    if (method === "POST" && second === "expire") return { action: "expire", resource, targetId: decodeURIComponent(first) };
  }
  if (resource === "site-config") {
    if (first === "backups" && third === "restore") return { action: "restore", resource, targetId: second };
    if (method === "PUT") {
      const keys = Object.keys(input?.overrides || {});
      return { action: "update", resource, summary: keys.length ? keys.join(", ") : "defaults" };
    }
  }
  if (resource === "comments") {
    if (first === "moderate") {
      return { action: input?.action || "moderate", resource, targetId: input?.commentId || input?.discussionId || null, summary: input?.reason || "" };
    }
    if (first === "batch") {
      return { action: "batch-" + (input?.action || "moderate"), resource, targetId: `${input?.items?.length ?? 0} discussions`, summary: input?.reason || "" };
    }
  }
  if (resource === "games") {
    if (first === "rooms" && second) {
      const code = decodeURIComponent(second).toUpperCase();
      if (method === "DELETE" && !third) return { action: "dissolve", resource, targetId: code };
      if (method === "POST" && third === "actions") {
        return { action: input?.action || "action", resource, targetId: code, summary: input?.playerId || "" };
      }
    }
    if (first === "batch" && method === "POST") {
      const action = input?.action === "cleanup-idle" ? "cleanup-idle" : "batch-" + (input?.action || "dissolve");
      const targetId = input?.action === "cleanup-idle" ? "idle rooms" : `${input?.codes?.length ?? 0} rooms`;
      return { action, resource, targetId };
    }
  }
  if (resource === "media") {
    if (method === "DELETE" && first) return { action: "delete", resource, targetId: decodeURIComponent(first) };
    if (method === "POST" && first === "cleanup") return { action: "cleanup", resource };
  }
  if (resource === "system" && first === "actions") {
    return { action: input?.action || "action", resource };
  }
  return null;
}

async function readWebsiteSystem(env, url) {
  let staticVersion = null;
  if (env.ASSETS) {
    try {
      const snapshot = await env.ASSETS.fetch(new Request(new URL("/changelog.json", url)));
      if (snapshot.ok) staticVersion = (await snapshot.json())?.items?.[0]?.version ?? null;
    } catch { /* Asset snapshot unavailable in minimal unit tests. */ }
  }
  let novelVault = { ok: Boolean(env.NOVEL_VAULT), version: null };
  if (env.NOVEL_VAULT && env.ASSETS) {
    try {
      const rel = await env.ASSETS.fetch(new Request(new URL("/" + releaseFile, url)));
      if (rel.ok) {
        const version = (await rel.json())?.version ?? null;
        if (version) {
          const head = await env.NOVEL_VAULT.head(`v1/versions/${version}.json`);
          novelVault = { ok: Boolean(head), version };
        }
      }
    } catch { /* Vault head check best effort. */ }
  }
  return {
    version: env.WEBSITE_VERSION?.id || "local",
    environment: env.MORI_ENV || "production",
    staticChangelogVersion: staticVersion,
    novelVault,
  };
}

export async function serveAdmin(request, env, token, siteOrigin, preview, ctx) {
  if (preview) return json({ error: "NOT_FOUND" }, 404);
  const { method } = request;
  const read = method === "GET" || method === "HEAD";
  if (!read && request.headers.get("Origin") !== siteOrigin)
    return json({ error: "INVALID_ORIGIN" }, 403);
  const session = await env.MORI_AUTH.verify(token, { allowTempDisabled: true });
  if (!session) return json({ error: "LOGIN_REQUIRED" }, 401);
  if (session.restriction) return json({ error: "ACCOUNT_DISABLED", ...session.restriction }, 403);
  const url = new URL(request.url);
  const subpath = url.pathname.slice(adminPath.length);
  if (!session.isAdmin) return json({ error: adminErrors.forbidden }, 403);
  if (!meetsAdminEmailRequirement(session.profile))
    return json({ error: "EMAIL_VERIFICATION_REQUIRED" }, 403);
  if (!hasCapability(session.role, requiredCapability(subpath)))
    return json({ error: adminErrors.forbidden }, 403);
  const isAuthRoute = /^\/(?:users|audit)(?:\/|$)/.test(subpath);
  try {
    if (subpath === "/media" && method === "POST") {
      const response = await env.ADMIN_API.uploadMedia(request, token);
      if (response.ok && env.MORI_ADMIN_AUTH.recordAudit) {
        const payload = await response.clone().json().catch(() => null);
        if (payload?.key) {
          const summary = payload.deduplicated ? `${payload.size} B (reused)` : `${payload.size} B`;
          const write = env.MORI_ADMIN_AUTH.recordAudit(token, {
            action: "upload",
            resource: "media",
            targetId: payload.key,
            summary,
          }).catch((error) => {
            console.error(JSON.stringify({ event: "admin_audit_failed", error: String(error?.message || error) }));
          });
          if (ctx?.waitUntil) ctx.waitUntil(write);
          else await write;
        }
      }
      return response;
    }
    const input = read ? null : await readJsonObject(request, {
      maxBytes: 512_000, requireJsonContentType: true,
    });
    if (subpath === "/system" && read) {
      const [apiResponse, authHealth, websiteInfo] = await Promise.all([
        env.ADMIN_API.handle(new Request(url, { method: "GET" }), token, null),
        env.MORI_ADMIN_AUTH.health?.(token) ?? Promise.resolve(null),
        readWebsiteSystem(env, url),
      ]);
      if (!apiResponse.ok) return apiResponse;
      const apiData = await apiResponse.json();
      const kvVersion = apiData.kv?.changelog?.latestVersion ?? null;
      const payload = {
        ...apiData,
        website: {
          ...websiteInfo,
          changelogInSync: !websiteInfo.staticChangelogVersion || !kvVersion || websiteInfo.staticChangelogVersion === kvVersion,
        },
        authDb: authHealth ?? { ok: true },
      };
      const merged = json(payload);
      return method === "HEAD" ? new Response(null, merged) : merged;
    }
    if (subpath === "/system/actions" && method === "POST" && input?.action === "cleanup-auth") {
      const cleaned = await env.MORI_ADMIN_AUTH.cleanup(token);
      return cleaned ? json({ ok: true, action: "cleanup-auth", cleaned }) : json({ error: adminErrors.forbidden }, 403);
    }
    const rpc = isAuthRoute ? env.MORI_ADMIN_AUTH : env.ADMIN_API;
    const response = await rpc.handle(
      new Request(url, { method: read ? "GET" : method }), token, input,
    );
    if (!read && !isAuthRoute && response.ok && env.MORI_ADMIN_AUTH.recordAudit) {
      const audit = describeAudit(subpath, method, input);
      if (audit) {
        const write = env.MORI_ADMIN_AUTH.recordAudit(token, audit).catch((error) => {
          console.error(JSON.stringify({ event: "admin_audit_failed", error: String(error?.message || error) }));
        });
        if (ctx?.waitUntil) ctx.waitUntil(write);
        else await write;
      }
    }
    return method === "HEAD" ? new Response(null, response) : response;
  } catch (error) {
    if (error.status && error.status < 500) return json({ error: error.code }, error.status);
    throw error;
  }
}
