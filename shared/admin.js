export const adminPath = "/api/admin";
export const adminPageSize = 25;
export const adminSortDirections = ["asc", "desc"];
export const adminUserFilters = ["all", "staff", "member", "user", "disabled"];
export const adminUserSortKeys = ["uid", "account", "createdAt", "sessions", "role", "status"];
export const adminAnalyticsWindows = [7, 30, 90];
export const adminCommentScopes = ["all", "article", "novel", "locked"];
export const adminGameStatuses = ["all", "lobby", "playing", "finished"];
export const adminGameRoomActions = ["end", "reset", "kick", "transfer-host"];
export const adminGameBatchActions = ["dissolve", "cleanup-idle"];
export const adminAuditResources = ["all", "announcements", "site-config", "media", "users", "comments", "games", "system"];
export const adminAuditSortKeys = ["createdAt", "resource", "action", "target", "actor"];
export const adminSystemActions = ["purge-github-cache", "cleanup-analytics", "cleanup-auth"];
export const adminAnnouncementBatchActions = ["pin", "unpin", "expire", "delete"];
export const adminCommentBatchActions = ["lock", "unlock"];
export const adminUserBatchActions = ["role", "enable", "disable", "revoke"];
export const adminErrors = {
  forbidden: "ADMIN_FORBIDDEN",
  conflict: "CONFLICT",
  selfAction: "SELF_ACTION_FORBIDDEN",
  uidTaken: "UID_TAKEN",
  uidReservedOwner: "UID_RESERVED_OWNER",
  invalidUid: "INVALID_UID",
  usernameTaken: "USERNAME_TAKEN",
  invalidUsername: "INVALID_USERNAME",
  emailTaken: "EMAIL_TAKEN",
  invalidProfile: "INVALID_PROFILE",
};
