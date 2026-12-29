import { SITE_CONFIG_SCHEMA_VERSION, validateSiteConfig } from "../../../shared/site-config.js";
import { fetchJson } from "./http.js";

export async function fetchSiteConfig({ force = false } = {}) {
  const url = force ? `/api/site-config?refresh=${Date.now()}` : "/api/site-config";
  const payload = await fetchJson(url, { cache: force ? "reload" : "default" });
  if (payload?.schemaVersion !== SITE_CONFIG_SCHEMA_VERSION) throw new TypeError("INVALID_SITE_CONFIG");
  return { updatedAt: payload.updatedAt, overrides: validateSiteConfig(payload.overrides) };
}

export const siteUpdatesPath = "/api/site-config/updates";

export function parseSiteUpdates(payload) {
  const { updatedAt, site } = payload;
  if (updatedAt !== null && !Number.isFinite(Date.parse(updatedAt)))
    throw new TypeError("INVALID_SITE_CONFIG");
  if (site === undefined) return { updatedAt };
  const { topBanner } = validateSiteConfig({ site }).site;
  return { updatedAt, site: { topBanner } };
}

export async function fetchSiteUpdates(since) {
  const url = since ? siteUpdatesPath + "?since=" + encodeURIComponent(since) : siteUpdatesPath;
  return parseSiteUpdates(await fetchJson(url, { cache: "no-store" }));
}
