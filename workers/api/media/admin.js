import {
  DEFAULT_SLIDE_MEDIA_KEYS,
  matchesPublicImageSignature,
  MEDIA_KEY_PATTERN,
  MEDIA_MAX_BYTES,
  MEDIA_MAX_SLIDE_OBJECTS,
  MEDIA_SLIDES_PREFIX,
  mediaKeyFromUrl,
  mediaUrlForKey,
  resolvePublicMediaType,
} from "../../../shared/media.js";
import { siteConfigKey } from "../../../shared/site-config.js";
import { json } from "../../lib/auth-http.js";
import { purgeMediaEdgeCache } from "./media.js";
import { sha256Hex } from "../../lib/crypto.js";
import { readBoundedBytes } from "../../lib/http.js";
import { normalizeSiteConfig, siteConfigStorage } from "../site/site-config.js";

export async function listSlideObjects(bucket) {
  const items = [];
  let cursor;
  for (let page = 0; page < 10; page++) {
    const listed = await bucket.list({ prefix: MEDIA_SLIDES_PREFIX, cursor, limit: 200 });
    for (const object of listed.objects || []) {
      if (MEDIA_KEY_PATTERN.test(object.key)) items.push(object);
    }
    if (!listed.truncated || !listed.cursor) break;
    cursor = listed.cursor;
  }
  return items;
}

async function referencedSlideKeys(env) {
  const storage = siteConfigStorage(env);
  if (!storage) return new Set(DEFAULT_SLIDE_MEDIA_KEYS);
  try {
    const raw = await storage.get(siteConfigKey, "json");
    const { overrides } = normalizeSiteConfig(raw);
    const items = overrides.homeSlides?.items;
    if (!Array.isArray(items)) return new Set(DEFAULT_SLIDE_MEDIA_KEYS);
    const keys = new Set();
    for (const item of items) {
      const key = mediaKeyFromUrl(item?.src);
      if (key) keys.add(key);
    }
    return keys;
  } catch {
    return new Set(DEFAULT_SLIDE_MEDIA_KEYS);
  }
}

export async function handleAdminMediaUpload(request, env, session) {
  if (!env.MEDIA_BUCKET) return json({ error: "MEDIA_UNAVAILABLE" }, 503);
  if (env.MEDIA_UPLOAD_LIMIT) {
    const ip = request.headers.get("CF-Connecting-IP") || "local";
    for (const key of [`media:upload:ip:${ip}`, `media:upload:user:${session.id}`]) {
      const { success } = await env.MEDIA_UPLOAD_LIMIT.limit({ key });
      if (!success) return json({ error: "MEDIA_RATE_LIMITED" }, 429, { "Retry-After": "60" });
    }
  }

  let rawName = "";
  try {
    rawName = decodeURIComponent(request.headers.get("X-Media-Name") || "");
  } catch {
    return json({ error: "MEDIA_INVALID_FILE" }, 400);
  }
  if (rawName.length > 200 || /[\x00-\x1f\x7f/\\]/u.test(rawName)) {
    return json({ error: "MEDIA_INVALID_FILE" }, 400);
  }
  const type = resolvePublicMediaType(rawName, request.headers.get("Content-Type"));
  if (!type) return json({ error: "MEDIA_UNSUPPORTED_TYPE" }, 415);

  const declaredSize = request.headers.get("X-Media-Size");
  if (declaredSize !== null) {
    const parsedSize = Number(declaredSize);
    if (!Number.isSafeInteger(parsedSize) || parsedSize <= 0) return json({ error: "MEDIA_INVALID_FILE" }, 400);
    if (parsedSize > MEDIA_MAX_BYTES) return json({ error: "MEDIA_TOO_LARGE" }, 413);
  }

  const read = await readBoundedBytes(request, MEDIA_MAX_BYTES);
  if (read.error) return json({ error: read.error }, read.status);
  const { bytes } = read;
  if (!matchesPublicImageSignature(type.ext, bytes)) {
    return json({ error: "MEDIA_INVALID_FILE" }, 400);
  }

  const digest = await sha256Hex(bytes);
  const key = `${MEDIA_SLIDES_PREFIX}${digest.slice(0, 24)}.${type.ext}`;
  const existing = await env.MEDIA_BUCKET.head(key);
  if (existing) {
    return json({
      ok: true,
      key,
      url: mediaUrlForKey(key),
      size: existing.size ?? bytes.byteLength,
      contentType: existing.httpMetadata?.contentType || type.mime,
      deduplicated: true,
    });
  }

  const all = await listSlideObjects(env.MEDIA_BUCKET);
  if (all.length >= MEDIA_MAX_SLIDE_OBJECTS) {
    return json({ error: "MEDIA_QUOTA_EXCEEDED" }, 409);
  }

  await env.MEDIA_BUCKET.put(key, bytes, {
    httpMetadata: {
      contentType: type.mime,
      cacheControl: "public, max-age=31536000, immutable",
    },
    customMetadata: {
      uploadedBy: String(session.login || session.id).slice(0, 120),
      originalName: rawName.slice(0, 160),
    },
  });

  return json({
    ok: true,
    key,
    url: mediaUrlForKey(key),
    size: bytes.byteLength,
    contentType: type.mime,
    deduplicated: false,
  }, 201);
}

export async function handleAdminMedia(env, method, rest) {
  if (!env.MEDIA_BUCKET) return json({ error: "MEDIA_UNAVAILABLE" }, 503);

  if (method === "GET" && !rest.length) {
    const [objects, inUse] = await Promise.all([
      listSlideObjects(env.MEDIA_BUCKET),
      referencedSlideKeys(env),
    ]);
    const items = objects
      .map((obj) => ({
        key: obj.key,
        file: obj.key.slice(MEDIA_SLIDES_PREFIX.length),
        url: mediaUrlForKey(obj.key),
        size: obj.size ?? 0,
        uploaded: obj.uploaded ? new Date(obj.uploaded).toISOString() : null,
        contentType: obj.httpMetadata?.contentType ?? "",
        inUse: inUse.has(obj.key),
      }))
      .sort((a, b) => Date.parse(b.uploaded || 0) - Date.parse(a.uploaded || 0));
    const totalBytes = items.reduce((sum, item) => sum + item.size, 0);
    const unusedCount = items.filter((item) => !item.inUse).length;
    return json({
      items,
      totalCount: items.length,
      totalBytes,
      unusedCount,
      maxObjects: MEDIA_MAX_SLIDE_OBJECTS,
      maxBytes: MEDIA_MAX_BYTES,
    });
  }

  if (method === "POST" && rest.length === 1 && rest[0] === "cleanup") {
    const [objects, inUse] = await Promise.all([
      listSlideObjects(env.MEDIA_BUCKET),
      referencedSlideKeys(env),
    ]);
    const unused = objects.filter((obj) => !inUse.has(obj.key));
    if (unused.length) {
      const keys = unused.map((obj) => obj.key);
      await env.MEDIA_BUCKET.delete(keys);
      await Promise.all(keys.map(purgeMediaEdgeCache));
    }
    return json({
      ok: true,
      deletedCount: unused.length,
      deletedBytes: unused.reduce((sum, obj) => sum + (obj.size ?? 0), 0),
      keys: unused.map((obj) => obj.key),
    });
  }

  if (method === "DELETE" && rest.length === 1) {
    const key = `${MEDIA_SLIDES_PREFIX}${rest[0]}`;
    if (!MEDIA_KEY_PATTERN.test(key)) return json({ error: "INVALID_MEDIA_KEY" }, 400);
    const inUse = await referencedSlideKeys(env);
    if (inUse.has(key)) return json({ error: "MEDIA_IN_USE" }, 409);
    const existing = await env.MEDIA_BUCKET.head(key);
    if (!existing) return json({ error: "NOT_FOUND" }, 404);
    await env.MEDIA_BUCKET.delete(key);
    await purgeMediaEdgeCache(key);
    return json({ ok: true, key });
  }

  return json({ error: "NOT_FOUND" }, 404);
}
