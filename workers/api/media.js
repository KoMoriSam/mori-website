import { isImmutableMediaKey, isPublicMediaKey, PUBLIC_MEDIA_TYPES } from "../../shared/media.js";

const NO_STORE = { "Cache-Control": "no-store" };

function fallbackMime(key) {
  const ext = key.split(".").at(-1)?.toLowerCase();
  return (ext && PUBLIC_MEDIA_TYPES[ext]?.mime) || "application/octet-stream";
}

function edgeCache() {
  return typeof caches !== "undefined" ? caches.default ?? null : null;
}

export function mediaCacheKey(key) {
  return new Request(`https://media.komori.cc/__cache/media/v1/${key}`, { method: "GET" });
}

export async function purgeMediaEdgeCache(key) {
  const cache = edgeCache();
  if (!cache) return;
  try {
    await cache.delete(mediaCacheKey(key));
  } catch {
    /* Edge cache purge is best-effort. */
  }
}

export async function handlePublicMedia(request, env, ctx) {
  if (!["GET", "HEAD"].includes(request.method)) {
    return Response.json({ error: "METHOD_NOT_ALLOWED" }, { status: 405, headers: { ...NO_STORE, Allow: "GET, HEAD" } });
  }
  const url = new URL(request.url);
  const pathname = url.pathname.replace(/^\/api/, "");
  if (!pathname.startsWith("/media/")) {
    return Response.json({ error: "NOT_FOUND" }, { status: 404, headers: NO_STORE });
  }
  const key = pathname.slice("/media/".length);
  if (!isPublicMediaKey(key)) {
    return Response.json({ error: "NOT_FOUND" }, { status: 404, headers: NO_STORE });
  }

  const cache = edgeCache();
  const cacheReq = mediaCacheKey(key);
  if (cache) {
    try {
      const cached = await cache.match(cacheReq);
      if (cached) {
        const ifNoneMatch = request.headers.get("If-None-Match");
        const etag = cached.headers.get("ETag");
        if (ifNoneMatch && etag && ifNoneMatch === etag) {
          return new Response(null, { status: 304, headers: cached.headers });
        }
        return request.method === "HEAD" ? new Response(null, { status: cached.status, headers: cached.headers }) : cached;
      }
    } catch {
      /* Cache read failure falls back cleanly to R2. */
    }
  }

  if (env.MEDIA_READ_LIMIT) {
    const ip = request.headers.get("CF-Connecting-IP") || "local";
    const { success } = await env.MEDIA_READ_LIMIT.limit({ key: `media:read:${ip}` });
    if (!success) {
      return Response.json(
        { error: "RATE_LIMIT" },
        { status: 429, headers: { ...NO_STORE, "Retry-After": "60" } },
      );
    }
  }

  if (!env.MEDIA_BUCKET) {
    return Response.json({ error: "MEDIA_UNAVAILABLE" }, { status: 503, headers: NO_STORE });
  }

  const object = request.method === "HEAD"
    ? await env.MEDIA_BUCKET.head(key)
    : await env.MEDIA_BUCKET.get(key);
  if (!object) {
    return Response.json({ error: "NOT_FOUND" }, { status: 404, headers: NO_STORE });
  }

  const headers = new Headers({
    "Content-Type": object.httpMetadata?.contentType || fallbackMime(key),
    "Cache-Control": isImmutableMediaKey(key)
      ? "public, max-age=31536000, immutable"
      : "public, max-age=604800, stale-while-revalidate=86400",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cross-Origin-Resource-Policy": "same-site",
  });
  if (object.httpEtag) headers.set("ETag", object.httpEtag);
  if (Number.isFinite(object.size)) headers.set("Content-Length", String(object.size));

  const ifNoneMatch = request.headers.get("If-None-Match");
  if (ifNoneMatch && object.httpEtag && ifNoneMatch === object.httpEtag) {
    return new Response(null, { status: 304, headers });
  }
  if (request.method === "HEAD") {
    return new Response(null, { status: 200, headers });
  }

  const response = new Response(object.body, { status: 200, headers });
  if (cache) {
    const store = cache.put(cacheReq, response.clone()).catch(() => {});
    if (ctx?.waitUntil) ctx.waitUntil(store);
    else await store;
  }
  return response;
}
