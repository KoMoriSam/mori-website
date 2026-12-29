import { adminPath } from "../../../shared/admin.js";
import { fetchJson } from "./http.js";

export function adminRequest(path, { method = "GET", data, signal } = {}) {
  return fetchJson(adminPath + "/" + path, {
    method,
    cache: "no-store",
    signal,
    ...(data !== undefined && {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),
  });
}
