import { SITE_CONFIG_SCHEMA_VERSION, siteConfigKey, validateSiteConfig } from "../../../shared/site-config.js";
import { isOriginAllowed } from "../../lib/cors.js";
import { SITE } from "../../lib/auth-http.js";
import { jsonResponse } from "../../lib/http.js";

export function siteConfigStorage(env) {
  return env.SITE_CONFIG_KV ?? env.ANNOUNCEMENTS_KV;
}

export function normalizeSiteConfig(value) {
  if (!value) return { schemaVersion: SITE_CONFIG_SCHEMA_VERSION, updatedAt: null, overrides: {} };
  if (value.schemaVersion !== SITE_CONFIG_SCHEMA_VERSION || !Number.isFinite(Date.parse(value.updatedAt)))
    throw new TypeError("INVALID_SITE_CONFIG");
  return { ...value, overrides: validateSiteConfig(value.overrides) };
}

export function publishSiteConfig(current, next, remind) {
  const previous = current.overrides.site?.topBanner;
  const banner = next.overrides.site?.topBanner;
  const existing = previous?.reminderId || (previous?.enabled ? "legacy" : "");
  const active = banner?.enabled && (banner.markdown ?? banner.text)?.trim();
  const reminderId = active && (remind || !existing) ? crypto.randomUUID() : existing;
  if (!banner && !reminderId) return next;
  const site = { ...next.overrides.site, topBanner: { ...banner, reminderId } };
  return { ...next, overrides: { ...next.overrides, site } };
}

export function publicSiteMessages({ updatedAt, overrides }) {
  return {
    updatedAt,
    site: { topBanner: overrides.site?.topBanner },
  };
}

export function handleSiteUpdates(request, env, corsOrigin) {
  if (request.method !== "GET") return jsonResponse({ error: "METHOD_NOT_ALLOWED" }, 405, corsOrigin);
  const allowed = env.MORI_SITE_ORIGIN || env.ALLOWED_ORIGIN || SITE + ",https://www.komori.cc";
  if (!isOriginAllowed(request, allowed)) return jsonResponse({ error: "INVALID_ORIGIN" }, 403, corsOrigin);
  return env.ADMIN_CONTENT.getByName("site-config").fetch(request);
}

export async function getModuleConfig(env, moduleId) {
  const storage = siteConfigStorage(env);
  if (!storage) return { enabled: true, notice: "" };
  try {
    const { overrides } = normalizeSiteConfig(await storage.get(siteConfigKey, "json"));
    const entry = overrides.modules?.[moduleId];
    return entry ? { enabled: entry.enabled !== false, notice: entry.notice || "" } : { enabled: true, notice: "" };
  } catch {
    return { enabled: true, notice: "" };
  }
}

export async function handleSiteConfig(request, env, corsOrigin) {
  if (request.method !== "GET") return jsonResponse({ error: "METHOD_NOT_ALLOWED" }, 405, corsOrigin);
  try {
    const { schemaVersion, updatedAt, overrides } = normalizeSiteConfig(await siteConfigStorage(env).get(siteConfigKey, "json"));
    return jsonResponse({ schemaVersion, updatedAt, overrides }, 200, corsOrigin, {
      "Cache-Control": "public, max-age=30, s-maxage=60, stale-while-revalidate=120",
    });
  } catch (error) {
    console.error(JSON.stringify({ event: "site_config_read_failed", error: error.message }));
    return jsonResponse({ error: "SITE_CONFIG_UNAVAILABLE" }, 503, corsOrigin, { "Cache-Control": "no-store" });
  }
}
