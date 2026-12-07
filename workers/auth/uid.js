import { adminErrors } from "../../shared/admin.js";
import {
  AUTO_UID_START,
  OWNER_UID,
  RESERVED_UID_MAX,
  RESERVED_UID_MIN,
  isValidUid,
  resolveDisplayName,
} from "../../shared/users.js";
import { isAdminIdentity, ownerIdentityIds } from "./session.js";

const MAX_ALLOCATION_ATTEMPTS = 5;

export function primaryOwnerIdentityId(env) {
  return ownerIdentityIds(env)[0] ?? null;
}

export function isUniqueConstraintError(error, hint = "") {
  const message = String(error?.message || error || "");
  if (!/UNIQUE constraint failed/i.test(message)) return false;
  return !hint || message.toLowerCase().includes(hint.toLowerCase());
}

async function readAutoUidFloor(db) {
  const row = await db.prepare("SELECT value FROM auth_settings WHERE key = 'next_auto_uid'").first();
  const parsed = Number.parseInt(row?.value ?? "", 10);
  return Number.isSafeInteger(parsed) && parsed >= AUTO_UID_START ? parsed : AUTO_UID_START;
}

export async function findNextAvailableAutoUid(db) {
  const floor = await readAutoUidFloor(db);
  const row = await db.prepare(`
    SELECT CASE
      WHEN NOT EXISTS (SELECT 1 FROM users WHERE uid = ?) THEN ?
      ELSE (
        SELECT u.uid + 1
        FROM users u
        WHERE u.uid >= ?
          AND NOT EXISTS (SELECT 1 FROM users u2 WHERE u2.uid = u.uid + 1)
        ORDER BY u.uid ASC
        LIMIT 1
      )
    END AS nextUid
  `).bind(floor, floor, floor).first();
  return row?.nextUid ?? floor;
}

function advanceAutoUidStatement(db, nextFloor, now, guardUserId = null) {
  if (guardUserId) {
    return db.prepare(`
      INSERT INTO auth_settings (key, value, updated_at)
      SELECT 'next_auto_uid', CAST(? AS TEXT), ?
      WHERE EXISTS (SELECT 1 FROM users WHERE id = ?)
      ON CONFLICT (key) DO UPDATE SET
        value = CAST(MAX(CAST(auth_settings.value AS INTEGER), CAST(excluded.value AS INTEGER)) AS TEXT),
        updated_at = excluded.updated_at
    `).bind(nextFloor, now, guardUserId);
  }
  return db.prepare(`
    INSERT INTO auth_settings (key, value, updated_at)
    VALUES ('next_auto_uid', CAST(? AS TEXT), ?)
    ON CONFLICT (key) DO UPDATE SET
      value = CAST(MAX(CAST(auth_settings.value AS INTEGER), CAST(excluded.value AS INTEGER)) AS TEXT),
      updated_at = excluded.updated_at
  `).bind(nextFloor, now);
}

export async function ensureOwnerUid(env, userId, providerUserId) {
  const isOwner = isAdminIdentity(env, providerUserId);
  const primary = primaryOwnerIdentityId(env);
  if (!isOwner && (!primary || providerUserId !== primary)) return null;
  const db = env.AUTH_DB;
  if (isOwner) {
    await db.prepare("UPDATE users SET is_owner = 1 WHERE id = ? AND is_owner = 0").bind(userId).run();
  }
  if (!primary || providerUserId !== primary) return null;
  try {
    const claimed = await db.prepare(`
      UPDATE users
      SET uid = ?, updated_at = CASE WHEN updated_at = 0 THEN created_at ELSE updated_at END
      WHERE id = ? AND uid IS NULL
        AND NOT EXISTS (SELECT 1 FROM users WHERE uid = ?)
      RETURNING uid
    `).bind(OWNER_UID, userId, OWNER_UID).first();
    if (claimed?.uid) return claimed.uid;
  } catch (error) {
    if (!isUniqueConstraintError(error, "uid")) throw error;
  }
  const current = await db.prepare("SELECT uid FROM users WHERE id = ?").bind(userId).first();
  return current?.uid ?? null;
}

export async function ensurePrimaryOwnerClaimed(env) {
  const owners = ownerIdentityIds(env);
  if (!owners.length) return;
  const db = env.AUTH_DB;
  const placeholders = owners.map(() => "?").join(", ");
  await db.prepare(`
    UPDATE users
    SET is_owner = 1
    WHERE is_owner = 0 AND id IN (
      SELECT user_id FROM identities WHERE provider = 'github' AND provider_user_id IN (${placeholders})
    )
  `).bind(...owners).run();

  const primary = owners[0];
  const ownerRow = await db.prepare(`
    SELECT u.id, u.uid
    FROM identities i JOIN users u ON u.id = i.user_id
    WHERE i.provider = 'github' AND i.provider_user_id = ?
  `).bind(primary).first();
  if (ownerRow && ownerRow.uid == null) {
    await ensureOwnerUid(env, ownerRow.id, primary);
  }
}

export async function createUserWithUid(
  env,
  {
    id,
    name,
    nickname = null,
    username = null,
    email = null,
    emailVerifiedAt = null,
    passwordHash = null,
    passwordUpdatedAt = null,
    avatarUrl = "",
    bio = "",
    website = "",
    location = "",
    role = null,
    canReadNovel = null,
    provider = "github",
    providerUserId = null,
    login = null,
    pendingOAuthId = null,
    afterInsert = [],
    now = Date.now(),
  },
) {
  const db = env.AUTH_DB;
  const hasIdentity = Boolean(provider && providerUserId);
  if (hasIdentity) {
    const existing = await db.prepare(
      "SELECT user_id FROM identities WHERE provider = ? AND provider_user_id = ?",
    ).bind(provider, providerUserId).first();
    if (existing) return { userId: existing.user_id, created: false };
  }

  const primary = primaryOwnerIdentityId(env);
  const preferOwnerUid = Boolean(hasIdentity && primary && provider === "github" && providerUserId === primary);
  const ownerFlag = hasIdentity && provider === "github" && isAdminIdentity(env, providerUserId) ? 1 : 0;

  for (let attempt = 0; attempt < MAX_ALLOCATION_ATTEMPTS; attempt++) {
    let candidateUid;
    let isAuto = true;
    if (preferOwnerUid) {
      const ownerTaken = await db.prepare("SELECT 1 FROM users WHERE uid = ?").bind(OWNER_UID).first();
      if (!ownerTaken) {
        candidateUid = OWNER_UID;
        isAuto = false;
      }
    }
    if (candidateUid === undefined) {
      candidateUid = await findNextAvailableAutoUid(db);
    }

    const guards = [];
    const guardBindings = [];
    if (hasIdentity) {
      guards.push("NOT EXISTS (SELECT 1 FROM identities WHERE provider = ? AND provider_user_id = ?)");
      guardBindings.push(provider, providerUserId);
    }
    if (pendingOAuthId) {
      guards.push(`EXISTS (SELECT 1 FROM auth_challenges
        WHERE id = ? AND kind = 'oauth_pending' AND used_at IS NULL AND expires_at > ?)`);
      guardBindings.push(pendingOAuthId, Date.now());
    }
    const whereGuard = guards.length ? `WHERE ${guards.join(" AND ")}` : "";
    const insertUser = role != null && canReadNovel != null
      ? db.prepare(`
          INSERT INTO users (
            id, uid, name, nickname, username, email, email_verified_at,
            password_hash, password_updated_at, is_owner,
            avatar_url, oauth_avatar_url, bio, website, location,
            role, can_read_novel, created_at, updated_at, last_login_at
          )
          SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
          ${whereGuard}
          RETURNING id, uid
        `).bind(
          id, candidateUid, name, nickname, username, email, emailVerifiedAt,
          passwordHash, passwordUpdatedAt, ownerFlag,
          avatarUrl, avatarUrl, bio, website, location,
          role, canReadNovel, now, now, now,
          ...guardBindings,
        )
      : db.prepare(`
          INSERT INTO users (
            id, uid, name, nickname, username, email, email_verified_at,
            password_hash, password_updated_at, is_owner,
            avatar_url, oauth_avatar_url, bio, website, location,
            role, can_read_novel, created_at, updated_at, last_login_at
          )
          SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
            CASE WHEN COALESCE((SELECT value FROM auth_settings WHERE key = 'default_user_role'), 'member') = 'user' THEN 'user' ELSE 'member' END,
            CASE WHEN COALESCE((SELECT value FROM auth_settings WHERE key = 'default_user_role'), 'member') = 'user' THEN 0 ELSE 1 END,
            ?, ?, ?
          ${whereGuard}
          RETURNING id, uid
        `).bind(
          id, candidateUid, name, nickname, username, email, emailVerifiedAt,
          passwordHash, passwordUpdatedAt, ownerFlag,
          avatarUrl, avatarUrl, bio, website, location,
          now, now, now,
          ...guardBindings,
        );

    const statements = [insertUser];
    if (hasIdentity) {
      statements.push(
        db.prepare(`
          INSERT INTO identities (provider, provider_user_id, user_id, login)
          SELECT ?, ?, id, ? FROM users WHERE id = ?
          ON CONFLICT (provider, provider_user_id) DO NOTHING
        `).bind(provider, providerUserId, login, id),
      );
    }
    if (isAuto) {
      statements.push(advanceAutoUidStatement(db, candidateUid + 1, now, id));
    }
    if (hasIdentity) {
      statements.push(
        db.prepare("SELECT user_id FROM identities WHERE provider = ? AND provider_user_id = ?")
          .bind(provider, providerUserId),
      );
    }

    statements.push(...afterInsert);

    try {
      const results = await db.batch(statements);
      const inserted = results[0].results[0] ?? null;
      if (hasIdentity) {
        const identity = results[results.length - 1].results[0];
        return {
          userId: identity?.user_id ?? null,
          uid: inserted?.uid ?? null,
          created: Boolean(inserted),
        };
      }
      return {
        userId: inserted.id,
        uid: inserted.uid,
        created: true,
      };
    } catch (error) {
      if (!isUniqueConstraintError(error, "uid") || attempt === MAX_ALLOCATION_ATTEMPTS - 1) {
        throw error;
      }
    }
  }
  throw new Error("UID_ALLOCATION_FAILED");
}

export async function assignAutoUid(db, target, now = Date.now()) {
  if (target.uid === OWNER_UID) {
    return { ok: false, status: 403, error: adminErrors.uidReservedOwner };
  }
  for (let attempt = 0; attempt < MAX_ALLOCATION_ATTEMPTS; attempt++) {
    const nextUid = await findNextAvailableAutoUid(db);
    try {
      const [updated] = await db.batch([
        db.prepare("UPDATE users SET uid = ?, updated_at = ? WHERE id = ? RETURNING uid")
          .bind(nextUid, now, target.id),
        advanceAutoUidStatement(db, nextUid + 1, now),
      ]);
      if (!updated.results.length) return { ok: false, status: 404, error: "NOT_FOUND" };
      return { ok: true, uid: nextUid, previousUid: target.uid ?? null, changed: target.uid !== nextUid };
    } catch (error) {
      if (!isUniqueConstraintError(error, "uid") || attempt === MAX_ALLOCATION_ATTEMPTS - 1) {
        throw error;
      }
    }
  }
  return { ok: false, status: 409, error: adminErrors.uidTaken };
}

export async function assignManualUid(db, target, nextUid, now = Date.now()) {
  if (!isValidUid(nextUid)) {
    return { ok: false, status: 400, error: adminErrors.invalidUid };
  }
  if (nextUid === OWNER_UID && target.role !== "owner") {
    return { ok: false, status: 403, error: adminErrors.uidReservedOwner };
  }
  if (target.uid === OWNER_UID && nextUid !== OWNER_UID) {
    return { ok: false, status: 403, error: adminErrors.uidReservedOwner };
  }
  if (target.uid === nextUid) {
    return { ok: true, uid: nextUid, previousUid: target.uid, changed: false };
  }
  const holder = await db.prepare(`
    SELECT u.id, u.uid, u.name, u.nickname, u.username, i.login
    FROM users u LEFT JOIN identities i ON i.user_id = u.id AND i.provider = 'github'
    WHERE u.uid = ? AND u.id != ?
  `).bind(nextUid, target.id).first();
  if (holder) {
    return {
      ok: false,
      status: 409,
      error: adminErrors.uidTaken,
      holder: {
        id: holder.id,
        uid: holder.uid,
        displayName: resolveDisplayName(holder),
        login: holder.login,
      },
    };
  }
  try {
    const updated = await db.prepare("UPDATE users SET uid = ?, updated_at = ? WHERE id = ? RETURNING uid")
      .bind(nextUid, now, target.id).first();
    if (!updated) return { ok: false, status: 404, error: "NOT_FOUND" };
    return { ok: true, uid: nextUid, previousUid: target.uid ?? null, changed: true };
  } catch (error) {
    if (isUniqueConstraintError(error, "uid")) {
      return { ok: false, status: 409, error: adminErrors.uidTaken };
    }
    throw error;
  }
}

export async function readReservedUidPool(db) {
  const [rowsRes, nextAutoUid] = await Promise.all([
    db.prepare(`
      SELECT u.id, u.uid, u.name, u.nickname, u.username, i.login
      FROM users u LEFT JOIN identities i ON i.user_id = u.id AND i.provider = 'github'
      WHERE u.uid BETWEEN ? AND ?
      ORDER BY u.uid ASC
    `).bind(RESERVED_UID_MIN, RESERVED_UID_MAX).all(),
    findNextAvailableAutoUid(db),
  ]);
  const occupied = rowsRes.results.map((row) => ({
    uid: row.uid,
    userId: row.id,
    displayName: resolveDisplayName(row),
    login: row.login,
    username: row.username || null,
  }));
  const total = RESERVED_UID_MAX - RESERVED_UID_MIN + 1;
  return {
    ownerUid: OWNER_UID,
    min: RESERVED_UID_MIN,
    max: RESERVED_UID_MAX,
    autoStart: AUTO_UID_START,
    nextAutoUid,
    total,
    occupiedCount: occupied.length,
    availableCount: total - occupied.length,
    occupied,
  };
}
