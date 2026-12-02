import {
  AVATAR_DAILY_UPLOAD_LIMIT,
  AVATAR_KEY_PATTERN,
  AVATAR_MAX_BYTES,
  AVATAR_UPLOAD_EXTS,
  MEDIA_AVATARS_PREFIX,
  avatarKeyFromUrl,
  matchesPublicImageSignature,
  mediaUrlForKey,
  resolvePublicMediaType,
} from "../../shared/media.js";
import { json } from "../auth/http.js";
import { purgeMediaEdgeCache } from "./media.js";
import { sha256Hex } from "../lib/crypto.js";
import { readBoundedBytes } from "../lib/http.js";

const DAILY_QUOTA_TTL_SECONDS = 25 * 3600;

async function avatarUserHash(userId) {
  return (await sha256Hex(userId)).slice(0, 16);
}

async function listUserAvatarKeys(bucket, prefix) {
  const keys = [];
  let cursor;
  for (let page = 0; page < 5; page++) {
    const listed = await bucket.list({ prefix, cursor, limit: 100 });
    for (const object of listed.objects || []) {
      if (AVATAR_KEY_PATTERN.test(object.key)) keys.push(object.key);
    }
    if (!listed.truncated || !listed.cursor) break;
    cursor = listed.cursor;
  }
  return keys;
}

async function deleteAvatarKeys(bucket, keys) {
  if (!keys.length) return;
  await bucket.delete(keys);
  await Promise.all(keys.map(purgeMediaEdgeCache));
}

function dailyQuotaKey(userHash, now) {
  return `avatar:daily:${userHash}:${new Date(now).toISOString().slice(0, 10)}`;
}

export async function handleAvatarUpload(request, env, token) {
  const session = await env.MORI_AUTH.verify(token);
  if (!session) return json({ error: "LOGIN_REQUIRED" }, 401);
  if (!env.MEDIA_BUCKET) return json({ error: "MEDIA_UNAVAILABLE" }, 503);

  const userHash = await avatarUserHash(session.profile.id);
  const now = Date.now();

  if (env.MEDIA_UPLOAD_LIMIT) {
    const ip = request.headers.get("CF-Connecting-IP") || "local";
    for (const key of [`avatar:upload:ip:${ip}`, `avatar:upload:user:${userHash}`]) {
      const { success } = await env.MEDIA_UPLOAD_LIMIT.limit({ key });
      if (!success) return json({ error: "MEDIA_RATE_LIMITED" }, 429, { "Retry-After": "60" });
    }
  }

  let quotaKey = null;
  let dailyCount = 0;
  if (env.RATE_LIMIT_KV) {
    quotaKey = dailyQuotaKey(userHash, now);
    const stored = await env.RATE_LIMIT_KV.get(quotaKey);
    dailyCount = Number.parseInt(stored || "0", 10) || 0;
    if (dailyCount >= AVATAR_DAILY_UPLOAD_LIMIT) {
      return json(
        { error: "AVATAR_DAILY_LIMIT", limit: AVATAR_DAILY_UPLOAD_LIMIT },
        429,
        { "Retry-After": "3600" },
      );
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
  if (!type || !AVATAR_UPLOAD_EXTS.includes(type.ext)) {
    return json({ error: "MEDIA_UNSUPPORTED_TYPE" }, 415);
  }

  const declaredSize = request.headers.get("X-Media-Size") ?? request.headers.get("Content-Length");
  if (declaredSize !== null) {
    const parsedSize = Number(declaredSize);
    if (!Number.isSafeInteger(parsedSize) || parsedSize <= 0) {
      return json({ error: "MEDIA_INVALID_FILE" }, 400);
    }
    if (parsedSize > AVATAR_MAX_BYTES) {
      return json({ error: "MEDIA_TOO_LARGE" }, 413);
    }
  }

  const read = await readBoundedBytes(request, AVATAR_MAX_BYTES);
  if (read.error) return json({ error: read.error }, read.status);
  const { bytes } = read;
  if (!matchesPublicImageSignature(type.ext, bytes)) {
    return json({ error: "MEDIA_INVALID_FILE" }, 400);
  }

  const prefix = `${MEDIA_AVATARS_PREFIX}${userHash}/`;
  const fileHash = (await sha256Hex(bytes)).slice(0, 16);
  const key = `${prefix}${fileHash}.${type.ext}`;
  const url = mediaUrlForKey(key);
  const existing = await env.MEDIA_BUCKET.head(key);

  if (!existing) {
    await env.MEDIA_BUCKET.put(key, bytes, {
      httpMetadata: {
        contentType: type.mime,
        cacheControl: "public, max-age=31536000, immutable",
      },
      customMetadata: {
        kind: "avatar",
        userHash,
      },
    });
  }

  const updated = await env.MORI_AUTH.setAvatar(token, url);
  if (!updated?.ok) {
    if (!existing) await env.MEDIA_BUCKET.delete(key);
    return json({ error: "LOGIN_REQUIRED" }, 401);
  }

  const existingKeys = await listUserAvatarKeys(env.MEDIA_BUCKET, prefix);
  const staleKeys = existingKeys.filter((item) => item !== key);
  await deleteAvatarKeys(env.MEDIA_BUCKET, staleKeys);

  if (env.RATE_LIMIT_KV && quotaKey) {
    await env.RATE_LIMIT_KV.put(quotaKey, String(dailyCount + 1), {
      expirationTtl: DAILY_QUOTA_TTL_SECONDS,
    });
  }

  return json(
    {
      ok: true,
      key,
      avatarUrl: url,
      avatarSource: "custom",
      size: bytes.byteLength,
      contentType: type.mime,
    },
    existing ? 200 : 201,
  );
}

export async function purgeUserAvatars(env, userId, previousAvatarUrl = "") {
  if (!env.MEDIA_BUCKET || !userId) return;
  const userHash = await avatarUserHash(userId);
  const prefix = `${MEDIA_AVATARS_PREFIX}${userHash}/`;
  const listed = await listUserAvatarKeys(env.MEDIA_BUCKET, prefix);
  const previousKey = avatarKeyFromUrl(previousAvatarUrl);
  const keys = Array.from(new Set(previousKey ? [...listed, previousKey] : listed));
  await deleteAvatarKeys(env.MEDIA_BUCKET, keys);
}

export async function handleAvatarDelete(env, token) {
  const session = await env.MORI_AUTH.verify(token);
  if (!session) return json({ error: "LOGIN_REQUIRED" }, 401);

  const reset = await env.MORI_AUTH.resetAvatar(token);
  if (!reset?.ok) return json({ error: "LOGIN_REQUIRED" }, 401);

  await purgeUserAvatars(env, session.profile.id, reset.previousAvatarUrl);

  return json({
    ok: true,
    avatarUrl: reset.avatarUrl,
    avatarSource: reset.avatarSource,
  });
}

export async function handleAvatarSyncGithub(env, token) {
  const synced = await env.MORI_AUTH.syncGithubAvatar(token);
  if (!synced?.ok) {
    return json({ error: synced?.error || "GITHUB_REAUTHORIZE" }, synced?.status || 409);
  }

  await purgeUserAvatars(env, synced.userId, synced.previousAvatarUrl);

  return json({
    ok: true,
    avatarUrl: synced.avatarUrl,
    avatarSource: synced.avatarSource,
    login: synced.login,
    name: synced.name,
  });
}
