export const USER_ROLES = ["user", "member", "admin", "owner"];
export const STORED_USER_ROLES = ["user", "member", "admin"];
export const ASSIGNABLE_ROLES = ["user", "member", "admin"];
export const DEFAULT_USER_ROLES = ["user", "member"];

export const ROLE_RANK = Object.freeze({
  user: 1,
  member: 2,
  admin: 3,
  owner: 4,
});

export const ROLE_CAPABILITIES = Object.freeze({
  user: ["comment"],
  member: ["comment", "novel.read"],
  admin: [
    "comment",
    "novel.read",
    "admin.access",
    "admin.announcements",
    "admin.comments",
    "admin.games",
    "admin.analytics",
    "admin.users.basic",
    "admin.audit.read",
  ],
  owner: [
    "comment",
    "novel.read",
    "admin.access",
    "admin.announcements",
    "admin.comments",
    "admin.games",
    "admin.analytics",
    "admin.users.basic",
    "admin.users.roles",
    "admin.siteConfig",
    "admin.system",
    "admin.audit.read",
  ],
});

export function normalizeStoredRole(value, fallback = "user") {
  return STORED_USER_ROLES.includes(value) ? value : fallback;
}

export function normalizeRole(value, fallback = "user") {
  return USER_ROLES.includes(value) ? value : fallback;
}

export function capabilitiesForRole(role) {
  return ROLE_CAPABILITIES[normalizeRole(role)] ?? ROLE_CAPABILITIES.user;
}

export function hasCapability(role, capability) {
  return capabilitiesForRole(role).includes(capability);
}

export function canManageUser(actorRole, targetRole) {
  const actorRank = ROLE_RANK[normalizeRole(actorRole)] ?? 0;
  const targetRank = ROLE_RANK[normalizeRole(targetRole)] ?? 0;
  return actorRank >= ROLE_RANK.admin && actorRank > targetRank;
}

export function assignableRolesFor(actorRole) {
  const role = normalizeRole(actorRole);
  if (role === "owner") return ASSIGNABLE_ROLES;
  if (role === "admin") return ["user", "member"];
  return [];
}
