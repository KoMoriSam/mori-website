const HTTPS_PREFIX_RE = /^https:\/\//i;
const HTTP_OR_HTTPS_RE = /^https?:\/\//i;

// Unicode `v`-flag safe HTML pattern for inputs rendered after a `https://` prefix label.
export const HTTPS_HOST_PATTERN =
  "(?:https?://)?[^\\s\\\\\\/@:?#]+(?:\\.[^\\s\\\\\\/@:?#]+)+(?::\\d{1,5})?(?:[\\/?#][^\\s\\\\]*)?";

export function stripHttpsPrefix(value) {
  return value ? String(value).replace(HTTPS_PREFIX_RE, "") : "";
}

export function applyHttpsPrefix(raw) {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return "";
  return HTTP_OR_HTTPS_RE.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export function stripLeadingSlash(value) {
  return value ? String(value).replace(/^\/+/, "") : "";
}

export function applyLeadingSlash(raw) {
  const trimmed = String(raw ?? "").trim().replace(/^\/+/, "");
  return trimmed ? `/${trimmed}` : "";
}
