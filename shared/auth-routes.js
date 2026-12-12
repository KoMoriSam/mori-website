const GUARDED_PATH_PATTERN = /^\/(?:account|admin)(?:\/|$)/i;
const PLACEHOLDER_ORIGIN = "https://komori.cc";

function parseInternalUrl(value) {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[\\\s\u0000-\u001f]/u.test(value)
  ) {
    return null;
  }
  const url = new URL(value, PLACEHOLDER_ORIGIN);
  return url.origin === PLACEHOLDER_ORIGIN ? url : null;
}

export function isAuthGuardedPath(value) {
  const url = parseInternalUrl(value);
  return url ? GUARDED_PATH_PATTERN.test(url.pathname) : false;
}

export function resolveSafeReturnPath(value, { allowGuarded = false } = {}) {
  const url = parseInternalUrl(value);
  if (!url) return "/";
  if (!allowGuarded && GUARDED_PATH_PATTERN.test(url.pathname)) return "/";
  return url.pathname + url.search + url.hash;
}
