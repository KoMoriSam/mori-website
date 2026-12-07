import { adminErrors } from "../../shared/admin.js";
import {
  PROFILE_META_MAX_BYTES,
  parseStoredProfileMeta,
  usernameNextChangeAt,
} from "../../shared/users.js";
import { isUniqueConstraintError } from "./uid.js";

export const PROFILE_COLUMN_MAP = {
  nickname: "nickname",
  username: "username",
  email: "email",
  bio: "bio",
  website: "website",
  location: "location",
  locale: "locale",
  adminNote: "admin_note",
  profileMeta: "profile_meta",
};

export async function updateUserProfile(
  db,
  target,
  fields,
  now,
  {
    enforceUsernameCooldown = false,
    recordUsernameCooldown = false,
    extraStatements = [],
  } = {},
) {
  const usernameChanged =
    Object.hasOwn(fields, "username") &&
    (fields.username || null) !== (target.username || null);

  if (enforceUsernameCooldown && usernameChanged) {
    const nextAvailableAt = usernameNextChangeAt(target, now);
    if (nextAvailableAt) {
      return {
        ok: false,
        status: 429,
        error: "USERNAME_COOLDOWN",
        nextAvailableAt,
      };
    }
  }

  if (fields.username) {
    const taken = await db
      .prepare("SELECT id FROM users WHERE lower(username) = lower(?) AND id != ?")
      .bind(fields.username, target.id)
      .first();
    if (taken) return { ok: false, status: 409, error: adminErrors.usernameTaken };
  }

  if (fields.email) {
    const taken = await db
      .prepare("SELECT id FROM users WHERE lower(email) = lower(?) AND id != ?")
      .bind(fields.email, target.id)
      .first();
    if (taken) return { ok: false, status: 409, error: adminErrors.emailTaken };
  }

  const assignments = [];
  const bindings = [];
  for (const [key, value] of Object.entries(fields)) {
    if (key === "profileMeta") {
      const current = parseStoredProfileMeta(target.profileMeta ?? target.profile_meta);
      const merged = {};
      const nextLinks = Object.hasOwn(value, "links") ? value.links : current.links;
      const nextPrefs = Object.hasOwn(value, "preferences")
        ? value.preferences
        : current.preferences;
      const nextEmailPublic = Object.hasOwn(value, "emailPublic")
        ? value.emailPublic
        : current.emailPublic;
      if (nextLinks?.length) merged.links = nextLinks;
      if (nextPrefs && Object.keys(nextPrefs).length) merged.preferences = nextPrefs;
      if (nextEmailPublic === true) merged.emailPublic = true;
      const serialized = JSON.stringify(merged);
      if (serialized.length > PROFILE_META_MAX_BYTES) {
        return { ok: false, status: 400, error: "INVALID_PROFILE" };
      }
      assignments.push(`${PROFILE_COLUMN_MAP[key]} = ?`);
      bindings.push(serialized);
      continue;
    }
    assignments.push(`${PROFILE_COLUMN_MAP[key]} = ?`);
    bindings.push(value);
  }
  if (Object.hasOwn(fields, "email") && fields.email !== (target.email || null)) {
    assignments.push("email_verified_at = NULL");
  }
  if (recordUsernameCooldown && usernameChanged) {
    assignments.push("username_updated_at = ?");
    bindings.push(now);
  }
  assignments.push("updated_at = ?");
  bindings.push(now, target.id);

  try {
    await db.batch([
      db.prepare(`UPDATE users SET ${assignments.join(", ")} WHERE id = ?`).bind(...bindings),
      ...extraStatements,
    ]);
  } catch (error) {
    if (isUniqueConstraintError(error, "username")) {
      return { ok: false, status: 409, error: adminErrors.usernameTaken };
    }
    if (isUniqueConstraintError(error, "email")) {
      return { ok: false, status: 409, error: adminErrors.emailTaken };
    }
    throw error;
  }

  return { ok: true, usernameChanged };
}
