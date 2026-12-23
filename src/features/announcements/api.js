import { normalizeAnnouncementsPayload } from "../../../shared/announcements.js";
import { fetchJson, normalizeEndpoint } from "../../core/api/http.js";

const ENDPOINT = normalizeEndpoint(
  import.meta.env?.VITE_ANNOUNCEMENTS_API ||
    (import.meta.env?.PROD
      ? "https://api.komori.cc/announcements"
      : "/api/announcements"),
);
const REQUEST_TIMEOUT_MS = 6000;

export async function fetchAnnouncements({ force = false, sameOrigin = false } = {}) {
  if (typeof window === "undefined") return null;

  const url = new URL(sameOrigin ? "/api/announcements" : ENDPOINT, window.location.origin);
  if (force) url.searchParams.set("refresh", Date.now());
  const payload = await fetchJson(url, {
    cache: force ? "reload" : "default",
    headers: { Accept: "application/json" },
    mode: "cors",
    timeout: REQUEST_TIMEOUT_MS,
    errorMessage: "公告接口请求失败",
  });

  return normalizeAnnouncementsPayload(payload);
}
