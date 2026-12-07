import { hash } from "./crypto.js";

export const OTP_TTL_MS = 10 * 60_000;
export const OTP_COOLDOWN_MS = 60_000;
export const OTP_MAX_ATTEMPTS = 5;
export const PASSKEY_CHALLENGE_TTL_MS = 5 * 60_000;

export function generateNumericOtp() {
  const limit = 1_000_000;
  const maxValid = Math.floor(0x1_0000_0000 / limit) * limit;
  const buf = new Uint32Array(1);
  while (true) {
    crypto.getRandomValues(buf);
    if (buf[0] < maxValid) return String(buf[0] % limit).padStart(6, "0");
  }
}

export async function issueOtpChallenge(
  env,
  { kind, userId = null, email, metadata = {}, now = Date.now() },
) {
  const db = env.AUTH_DB;
  const normalizedEmail = email.trim().toLowerCase();
  const recent = userId
    ? await db.prepare(`
        SELECT created_at AS createdAt
        FROM auth_challenges
        WHERE kind = ? AND (lower(email) = ? OR user_id = ?) AND used_at IS NULL AND created_at > ?
        ORDER BY created_at DESC
        LIMIT 1
      `).bind(kind, normalizedEmail, userId, now - OTP_COOLDOWN_MS).first()
    : await db.prepare(`
        SELECT created_at AS createdAt
        FROM auth_challenges
        WHERE kind = ? AND lower(email) = ? AND used_at IS NULL AND created_at > ?
        ORDER BY created_at DESC
        LIMIT 1
      `).bind(kind, normalizedEmail, now - OTP_COOLDOWN_MS).first();
  if (recent) {
    return {
      ok: false,
      error: "OTP_COOLDOWN",
      retryAfter: Math.max(1, Math.ceil((recent.createdAt + OTP_COOLDOWN_MS - now) / 1000)),
    };
  }

  const code = generateNumericOtp();
  const id = crypto.randomUUID();
  const storedMetadata = env.MORI_ENV === "local"
    ? { ...metadata, localCode: code }
    : metadata;
  const cleanup = userId
    ? db.prepare(`
        UPDATE auth_challenges
        SET used_at = ?
        WHERE kind = ? AND (lower(email) = ? OR user_id = ?) AND used_at IS NULL
      `).bind(now, kind, normalizedEmail, userId)
    : db.prepare(`
        UPDATE auth_challenges
        SET used_at = ?
        WHERE kind = ? AND lower(email) = ? AND used_at IS NULL
      `).bind(now, kind, normalizedEmail);
  await db.batch([
    cleanup,
    db.prepare(`
      INSERT INTO auth_challenges (id, kind, user_id, email, secret_hash, metadata, attempts, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
    `).bind(
      id,
      kind,
      userId,
      normalizedEmail,
      await hash(`${kind}:${normalizedEmail}:${code}`),
      JSON.stringify(storedMetadata),
      now,
      now + OTP_TTL_MS,
    ),
  ]);
  return { ok: true, id, code, expiresAt: now + OTP_TTL_MS };
}

export async function invalidateOtpChallenge(env, id, now = Date.now()) {
  if (!id) return;
  await env.AUTH_DB.prepare(
    "UPDATE auth_challenges SET used_at = ? WHERE id = ? AND used_at IS NULL",
  ).bind(now, id).run();
}

export async function findPendingOtpChallenge(
  env,
  { kind, userId = null, email = null, now = Date.now() },
) {
  const db = env.AUTH_DB;
  let row = null;
  if (userId) {
    row = await db.prepare(`
      SELECT id, user_id AS userId, email, metadata, created_at AS createdAt, expires_at AS expiresAt
      FROM auth_challenges
      WHERE kind = ? AND user_id = ? AND used_at IS NULL AND expires_at > ?
      ORDER BY created_at DESC
      LIMIT 1
    `).bind(kind, userId, now).first();
  } else if (email) {
    row = await db.prepare(`
      SELECT id, user_id AS userId, email, metadata, created_at AS createdAt, expires_at AS expiresAt
      FROM auth_challenges
      WHERE kind = ? AND lower(email) = ? AND used_at IS NULL AND expires_at > ?
      ORDER BY created_at DESC
      LIMIT 1
    `).bind(kind, email.trim().toLowerCase(), now).first();
  }
  if (!row) return null;
  return {
    id: row.id,
    userId: row.userId,
    email: row.email,
    metadata: JSON.parse(row.metadata || "{}"),
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
  };
}

export async function clearPendingOtpChallenges(env, { kind, userId, now = Date.now() }) {
  if (!userId) return;
  await env.AUTH_DB.prepare(`
    UPDATE auth_challenges
    SET used_at = ?
    WHERE kind = ? AND user_id = ? AND used_at IS NULL
  `).bind(now, kind, userId).run();
}

export async function consumeOtpChallenge(
  env,
  { kind, email, code, userId = null, pendingId = null, beforeConsume = null, now = Date.now() },
) {
  const db = env.AUTH_DB;
  const normalizedEmail = email.trim().toLowerCase();
  const row = userId
    ? await db.prepare(`
        SELECT id, user_id AS userId, email, secret_hash AS secretHash, metadata, attempts, expires_at AS expiresAt
        FROM auth_challenges
        WHERE kind = ? AND user_id = ? AND lower(email) = ? AND used_at IS NULL AND expires_at > ?
        ORDER BY created_at DESC
        LIMIT 1
      `).bind(kind, userId, normalizedEmail, now).first()
    : await db.prepare(`
        SELECT id, user_id AS userId, email, secret_hash AS secretHash, metadata, attempts, expires_at AS expiresAt
        FROM auth_challenges
        WHERE kind = ? AND lower(email) = ? AND used_at IS NULL AND expires_at > ?
          AND json_extract(metadata, '$.pendingId') IS ?
        ORDER BY created_at DESC
        LIMIT 1
      `).bind(kind, normalizedEmail, now, pendingId).first();

  if (!row) return { ok: false, error: "OTP_INVALID" };
  if (row.attempts >= OTP_MAX_ATTEMPTS) {
    await db.prepare("UPDATE auth_challenges SET used_at = ? WHERE id = ?").bind(now, row.id).run();
    return { ok: false, error: "OTP_EXPIRED" };
  }

  const candidateHash = await hash(`${kind}:${normalizedEmail}:${code.trim()}`);
  if (candidateHash !== row.secretHash) {
    const updated = await db.prepare(`
      UPDATE auth_challenges
      SET attempts = attempts + 1,
          used_at = CASE WHEN attempts + 1 >= ? THEN ? ELSE used_at END
      WHERE id = ? AND used_at IS NULL
      RETURNING attempts
    `).bind(OTP_MAX_ATTEMPTS, now, row.id).first();
    return { ok: false, error: !updated || updated.attempts >= OTP_MAX_ATTEMPTS ? "OTP_EXPIRED" : "OTP_INVALID" };
  }

  if (typeof beforeConsume === "function") {
    const rejection = await beforeConsume({ userId: row.userId, email: row.email });
    if (rejection) return { ok: false, ...rejection };
  }

  const claimed = await db.prepare(`
    UPDATE auth_challenges
    SET used_at = ?
    WHERE id = ? AND used_at IS NULL AND expires_at > ?
    RETURNING id
  `).bind(now, row.id, now).first();
  if (!claimed) return { ok: false, error: "OTP_INVALID" };

  return {
    ok: true,
    id: row.id,
    userId: row.userId,
    email: row.email,
    metadata: JSON.parse(row.metadata || "{}"),
  };
}

export async function createOpaqueChallenge(
  env,
  { id = crypto.randomUUID(), kind, userId = null, email = null, secret, metadata = {}, ttlMs = PASSKEY_CHALLENGE_TTL_MS, now = Date.now() },
) {
  await env.AUTH_DB.prepare(`
    INSERT INTO auth_challenges (id, kind, user_id, email, secret_hash, metadata, attempts, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
  `).bind(
    id,
    kind,
    userId,
    email ? email.trim().toLowerCase() : null,
    await hash(secret),
    JSON.stringify(metadata),
    now,
    now + ttlMs,
  ).run();
  return { id, expiresAt: now + ttlMs };
}

export async function readOpaqueChallenge(env, { id, kind, secret, now = Date.now() }) {
  const row = await env.AUTH_DB.prepare(`
    SELECT metadata FROM auth_challenges
    WHERE id = ? AND kind = ? AND secret_hash = ? AND used_at IS NULL AND expires_at > ?
  `).bind(id, kind, await hash(secret), now).first();
  return row && { id, metadata: JSON.parse(row.metadata) };
}

export async function updateOpaqueChallengeMetadata(env, { id, kind, metadata, now = Date.now() }) {
  return env.AUTH_DB.prepare(`
    UPDATE auth_challenges SET metadata = json_patch(metadata, ?)
    WHERE id = ? AND kind = ? AND used_at IS NULL AND expires_at > ?
    RETURNING id
  `).bind(JSON.stringify(metadata), id, kind, now).first();
}

export async function consumeOpaqueChallenge(env, { id, kind, userId = null, pendingId = null, now = Date.now() }) {
  if (typeof id !== "string" || !id) return null;
  const query = userId
    ? env.AUTH_DB.prepare(`
        UPDATE auth_challenges
        SET used_at = ?
        WHERE id = ? AND kind = ? AND user_id = ? AND used_at IS NULL AND expires_at > ?
        RETURNING id, user_id AS userId, email, metadata
      `).bind(now, id, kind, userId, now)
    : env.AUTH_DB.prepare(`
        UPDATE auth_challenges
        SET used_at = ?
        WHERE id = ? AND kind = ? AND used_at IS NULL AND expires_at > ?
          AND json_extract(metadata, '$.pendingId') IS ?
        RETURNING id, user_id AS userId, email, metadata
      `).bind(now, id, kind, now, pendingId);
  const row = await query.first();
  if (!row) return null;
  return {
    id: row.id,
    userId: row.userId,
    email: row.email,
    metadata: JSON.parse(row.metadata || "{}"),
  };
}

export async function listLocalOutbox(env, limit = 10) {
  if (env.MORI_ENV !== "local") return [];
  const rows = await env.AUTH_DB.prepare(`
    SELECT id, kind, email, metadata, created_at AS createdAt, expires_at AS expiresAt, used_at AS usedAt
    FROM auth_challenges
    WHERE kind IN ('register', 'email_verify', 'password_reset', 'email_change', 'pending_oauth_email')
    ORDER BY created_at DESC
    LIMIT ?
  `).bind(limit).all();
  return rows.results
    .map((row) => {
      const meta = JSON.parse(row.metadata || "{}");
      if (!meta.localCode) return null;
      return {
        id: row.id,
        kind: row.kind,
        email: row.email,
        code: meta.localCode,
        createdAt: row.createdAt,
        expiresAt: row.expiresAt,
        used: Boolean(row.usedAt),
      };
    })
    .filter(Boolean);
}
