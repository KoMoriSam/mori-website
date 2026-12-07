import {
  AVATAR_KEY_PATTERN,
  AVATAR_MAX_BYTES,
  AVATAR_UPLOAD_EXTS,
  MEDIA_AVATARS_PREFIX,
  avatarKeyFromUrl,
  matchesPublicImageSignature,
  mediaUrlForKey,
  resolvePublicMediaType,
} from "../../shared/media.js";
import { sha256Hex } from "./crypto.js";
import { readBoundedBytes } from "./http.js";

export async function avatarUserHash(userId) {
  return (await sha256Hex(userId)).slice(0, 16);
}

export async function listUserAvatarKeys(bucket, prefix) {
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

export async function deleteAvatarKeys(bucket, keys, purgeEdgeCache = null) {
  if (!keys.length) return;
  await bucket.delete(keys);
  if (typeof purgeEdgeCache === "function") {
    await Promise.all(keys.map(purgeEdgeCache));
  }
}

export async function parseAvatarUploadRequest(request) {
  let rawName = "";
  try {
    rawName = decodeURIComponent(request.headers.get("X-Media-Name") || "");
  } catch {
    return { ok: false, status: 400, error: "MEDIA_INVALID_FILE" };
  }
  if (rawName.length > 200 || /[\x00-\x1f\x7f/\\]/u.test(rawName)) {
    return { ok: false, status: 400, error: "MEDIA_INVALID_FILE" };
  }

  const type = resolvePublicMediaType(rawName, request.headers.get("Content-Type"));
  if (!type || !AVATAR_UPLOAD_EXTS.includes(type.ext)) {
    return { ok: false, status: 415, error: "MEDIA_UNSUPPORTED_TYPE" };
  }

  const declaredSize = request.headers.get("X-Media-Size") ?? request.headers.get("Content-Length");
  if (declaredSize !== null) {
    const parsedSize = Number(declaredSize);
    if (!Number.isSafeInteger(parsedSize) || parsedSize <= 0) {
      return { ok: false, status: 400, error: "MEDIA_INVALID_FILE" };
    }
    if (parsedSize > AVATAR_MAX_BYTES) {
      return { ok: false, status: 413, error: "MEDIA_TOO_LARGE" };
    }
  }

  const read = await readBoundedBytes(request, AVATAR_MAX_BYTES);
  if (read.error) return { ok: false, status: read.status, error: read.error };
  const { bytes } = read;
  if (!matchesPublicImageSignature(type.ext, bytes)) {
    return { ok: false, status: 400, error: "MEDIA_INVALID_FILE" };
  }
  return { ok: true, type, bytes };
}

export async function putUserAvatarObject(bucket, userHash, type, bytes) {
  const prefix = `${MEDIA_AVATARS_PREFIX}${userHash}/`;
  const fileHash = (await sha256Hex(bytes)).slice(0, 16);
  const key = `${prefix}${fileHash}.${type.ext}`;
  const url = mediaUrlForKey(key);
  const existing = await bucket.head(key);

  if (!existing) {
    await bucket.put(key, bytes, {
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
  return { key, url, prefix, existing: Boolean(existing) };
}

export async function cleanupStaleAvatarObjects(bucket, prefix, keepKey, purgeEdgeCache = null) {
  const existingKeys = await listUserAvatarKeys(bucket, prefix);
  const staleKeys = existingKeys.filter((item) => item !== keepKey);
  await deleteAvatarKeys(bucket, staleKeys, purgeEdgeCache);
}

export async function purgeAllUserAvatarObjects(
  bucket,
  userId,
  previousAvatarUrl = "",
  purgeEdgeCache = null,
) {
  if (!bucket || !userId) return;
  const userHash = await avatarUserHash(userId);
  const prefix = `${MEDIA_AVATARS_PREFIX}${userHash}/`;
  const listed = await listUserAvatarKeys(bucket, prefix);
  const previousKey = avatarKeyFromUrl(previousAvatarUrl);
  const keys = Array.from(new Set(previousKey ? [...listed, previousKey] : listed));
  await deleteAvatarKeys(bucket, keys, purgeEdgeCache);
}
