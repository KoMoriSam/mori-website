import { AVATAR_DAILY_UPLOAD_LIMIT } from "../../../shared/media.js";
import { json } from "../../lib/auth-http.js";
import {
  avatarUserHash,
  cleanupStaleAvatarObjects,
  parseAvatarUploadRequest,
  purgeAllUserAvatarObjects,
  putUserAvatarObject,
} from "../../lib/avatar-storage.js";
import { purgeMediaEdgeCache } from "./media.js";

const DAILY_QUOTA_TTL_SECONDS = 25 * 3600;

function dailyQuotaKey(userHash, now) {
  return `avatar:daily:${userHash}:${new Date(now).toISOString().slice(0, 10)}`;
}

export async function handleAvatarUpload(request, env, token) {
  const session = await env.MORI_AUTH.verify(token, { allowTempDisabled: true });
  if (!session) return json({ error: "LOGIN_REQUIRED" }, 401);
  if (session.restriction) return json({ error: "ACCOUNT_DISABLED", ...session.restriction }, 403);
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

  const parsed = await parseAvatarUploadRequest(request);
  if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
  const { type, bytes } = parsed;

  const { key, url, prefix, existing } = await putUserAvatarObject(
    env.MEDIA_BUCKET,
    userHash,
    type,
    bytes,
  );

  const updated = await env.MORI_AUTH.setAvatar(token, url);
  if (!updated?.ok) {
    if (!existing) await env.MEDIA_BUCKET.delete(key);
    return json({ error: "LOGIN_REQUIRED" }, 401);
  }

  await cleanupStaleAvatarObjects(env.MEDIA_BUCKET, prefix, key, purgeMediaEdgeCache);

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
  await purgeAllUserAvatarObjects(env.MEDIA_BUCKET, userId, previousAvatarUrl, purgeMediaEdgeCache);
}

export async function handleAvatarDelete(env, token) {
  const session = await env.MORI_AUTH.verify(token, { allowTempDisabled: true });
  if (!session) return json({ error: "LOGIN_REQUIRED" }, 401);
  if (session.restriction) return json({ error: "ACCOUNT_DISABLED", ...session.restriction }, 403);

  const reset = await env.MORI_AUTH.resetAvatar(token);
  if (!reset?.ok) {
    return json(
      { error: reset?.error || "LOGIN_REQUIRED", ...(reset?.disabledUntil != null && { disabledAt: reset.disabledAt ?? null, disabledUntil: reset.disabledUntil, disabledReason: reset.disabledReason || "" }) },
      reset?.status || 401,
    );
  }

  await purgeUserAvatars(env, session.profile.id, reset.previousAvatarUrl);

  return json({
    ok: true,
    avatarUrl: reset.avatarUrl,
    avatarSource: reset.avatarSource,
  });
}
