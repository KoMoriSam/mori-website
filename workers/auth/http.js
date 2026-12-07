export const SITE = "https://komori.cc";
export const AUTH = "https://auth.komori.cc";
export const siteOrigin = (env) => env.MORI_SITE_ORIGIN || SITE;
export const authOrigin = (env) => env.MORI_AUTH_ORIGIN || AUTH;
export const authUiPrefix = (env) => (env.MORI_ENV === "local" ? "/auth-center" : "");

export function authUiUrl(env, path, params = {}) {
  const url = new URL(`${authUiPrefix(env)}${path}`, authOrigin(env));
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value != null && value !== "") search.set(key, String(value));
  }
  url.search = search;
  return url.href;
}

export const MAX_CENTER_ACCOUNTS = 5;
export const MAX_FLOW_TOKENS = 6;
export const FLOW_SECONDS = 7200;
export const COOKIE = {
  site: "__Host-mori-session",
  center: "__Host-mori-center",
  flow: "__Host-mori-flow",
  oauth: "__Host-mori-oauth",
  pending: "__Host-mori-pending",
};

export const privateHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

export const json = (body, status = 200, headers = {}) =>
  Response.json(body, { status, headers: { ...privateHeaders, ...headers } });

export function redirect(url, cookies = []) {
  const headers = new Headers({ ...privateHeaders, Location: url });
  for (const value of cookies) headers.append("Set-Cookie", value);
  return new Response(null, { status: 303, headers });
}

export const sessionCookie = (name, value = "", maxAge = 0, { sameSite = "Lax" } = {}) =>
  `${name}=${value}; Path=/; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=${sameSite}`;

export const opaque = (value) => typeof value === "string" && /^[\w-]{43}$/.test(value);

function readRawCookie(request, name) {
  return request.headers.get("Cookie")?.split(/;\s*/).find(
    (cookie) => cookie.startsWith(`${name}=`),
  )?.slice(name.length + 1) ?? null;
}

export function readCookie(request, name) {
  const value = readRawCookie(request, name);
  return opaque(value) ? value : null;
}

export function readCenterTokens(request) {
  const raw = readRawCookie(request, COOKIE.center);
  if (!raw) return { activeToken: null, tokens: [], dirty: false };
  const parts = raw.split(".");
  const leadingInactive = parts[0] === "";
  const hasExplicitActive = !leadingInactive && opaque(parts[0]);
  const seen = new Set();
  const tokens = [];
  let dirty = !leadingInactive && !hasExplicitActive;

  for (let index = leadingInactive ? 1 : 0; index < parts.length; index++) {
    const token = parts[index];
    if (!opaque(token) || seen.has(token) || tokens.length >= MAX_CENTER_ACCOUNTS) {
      dirty = true;
      continue;
    }
    seen.add(token);
    tokens.push(token);
  }
  if (!tokens.length) dirty = true;
  return {
    activeToken: hasExplicitActive ? parts[0] : null,
    tokens,
    dirty,
  };
}

export function serializeCenterTokens(tokens, { hasActive = true } = {}) {
  const valid = [];
  const seen = new Set();
  for (const token of tokens) {
    if (!opaque(token) || seen.has(token)) continue;
    seen.add(token);
    valid.push(token);
    if (valid.length >= MAX_CENTER_ACCOUNTS) break;
  }
  if (!valid.length) return "";
  return hasActive ? valid.join(".") : `.${valid.join(".")}`;
}

export function centerCookie(tokens, { hasActive = true, maxAge = 0 } = {}) {
  const value = serializeCenterTokens(tokens, { hasActive });
  return sessionCookie(COOKIE.center, value, value ? maxAge : 0);
}

export function readFlowTokens(request) {
  const raw = readRawCookie(request, COOKIE.flow);
  if (!raw) return [];
  const seen = new Set();
  const tokens = [];
  for (const part of raw.split(".")) {
    if (!opaque(part) || seen.has(part)) continue;
    seen.add(part);
    tokens.push(part);
    if (tokens.length >= MAX_FLOW_TOKENS) break;
  }
  return tokens;
}

export function appendFlowCookie(request, newFlow, maxAge = FLOW_SECONDS) {
  const existing = readFlowTokens(request).filter((item) => item !== newFlow);
  const tokens = [newFlow, ...existing].slice(0, MAX_FLOW_TOKENS);
  return sessionCookie(COOKIE.flow, tokens.join("."), maxAge);
}

export function removeFlowCookie(request, consumedFlow, maxAge = FLOW_SECONDS) {
  const remaining = readFlowTokens(request).filter((item) => item !== consumedFlow);
  if (!remaining.length) return sessionCookie(COOKIE.flow);
  return sessionCookie(COOKIE.flow, remaining.join("."), maxAge);
}

export function returnPath(value) {
  if (typeof value !== "string" || value.length > 1800 || !value.startsWith("/") ||
      value.startsWith("//") || /[\\\s\u0000-\u001f]/u.test(value)) return "/";
  const url = new URL(value, SITE);
  if (url.origin !== SITE ||
      !/^\/(?:$|(?:home|blog|novel|changelog|announcements|admin|account|licenses|tools|games|kaiming|test)(?:\/|$))/u.test(url.pathname)) return "/";
  if (url.searchParams.has("giscus")) url.searchParams.delete("giscus");
  return url.pathname + url.search + url.hash;
}

export function siteReturnUrl(env, target, params = {}) {
  const url = new URL(returnPath(target), siteOrigin(env));
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url;
}
