import { SITE_CONFIG_SCHEMA_VERSION, validateSiteConfig } from "../../../shared/site-config.js";
import { fetchJson } from "./http.js";

export async function fetchSiteConfig({ force = false } = {}) {
  const url = force ? `/api/site-config?refresh=${Date.now()}` : "/api/site-config";
  const payload = await fetchJson(url, { cache: force ? "reload" : "default" });
  if (payload?.schemaVersion !== SITE_CONFIG_SCHEMA_VERSION) throw new TypeError("INVALID_SITE_CONFIG");
  return validateSiteConfig(payload.overrides);
}
