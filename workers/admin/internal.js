import { WorkerEntrypoint } from "cloudflare:workers";
import { adminErrors, adminPath } from "../../shared/admin.js";
import { normalizeAnnouncementsPayload } from "../../shared/announcements.js";
import { hasCapability } from "../../shared/roles.js";
import { json } from "../auth/http.js";
import { handleAdminAnalytics } from "./analytics.js";
import { handleAdminComments } from "./comments.js";
import { handleAdminContent } from "./content.js";
import { handleAdminGames } from "./games.js";
import { handleAdminMedia, handleAdminMediaUpload } from "./media.js";
import { handleAdminSystem } from "./system.js";
import { handleAvatarDelete, handleAvatarSyncGithub, handleAvatarUpload, purgeUserAvatars } from "../api/avatar.js";

const RESOURCE_CAPABILITY = {
  games: "admin.games",
  media: "admin.siteConfig",
  "site-config": "admin.siteConfig",
  system: "admin.system",
};

export class AdminInternal extends WorkerEntrypoint {
  async handle(request, token, input) {
    const session = await this.env.MORI_AUTH.verify(token);
    if (!session?.isAdmin)
      return json({ error: adminErrors.forbidden }, 403);
    const url = new URL(request.url);
    if (!url.pathname.startsWith(adminPath + "/")) return json({ error: "NOT_FOUND" }, 404);
    let segments;
    try {
      segments = url.pathname.slice(adminPath.length + 1).split("/").map(decodeURIComponent);
    } catch {
      return json({ error: "INVALID_PATH" }, 400);
    }
    const [resource, ...rest] = segments;
    if (rest.some((segment) => !segment)) return json({ error: "NOT_FOUND" }, 404);
    const needed = RESOURCE_CAPABILITY[resource];
    if (needed && !hasCapability(session.role, needed))
      return json({ error: adminErrors.forbidden }, 403);
    if (resource === "analytics" && !rest.length && request.method === "GET")
      return handleAdminAnalytics(this.env, url);
    if (resource === "announcements" || resource === "site-config")
      return handleAdminContent(this.env, resource, request.method, rest, input);
    if (resource === "comments")
      return handleAdminComments(this.env, request.method, rest, url, token, input);
    if (resource === "games")
      return handleAdminGames(this.env, request.method, rest, url, input);
    if (resource === "media")
      return handleAdminMedia(this.env, request.method, rest);
    if (resource === "system")
      return handleAdminSystem(this.env, request.method, rest, input);
    return json({ error: "NOT_FOUND" }, 404);
  }

  async uploadMedia(request, token) {
    const session = await this.env.MORI_AUTH.verify(token);
    if (!session?.isAdmin || !hasCapability(session.role, "admin.siteConfig"))
      return json({ error: adminErrors.forbidden }, 403);
    return handleAdminMediaUpload(request, this.env, session);
  }

  uploadAvatar(request, token) {
    return handleAvatarUpload(request, this.env, token);
  }

  deleteAvatar(token) {
    return handleAvatarDelete(this.env, token);
  }

  syncGithubAvatar(token) {
    return handleAvatarSyncGithub(this.env, token);
  }

  purgeUserAvatars(userId, previousAvatarUrl = "") {
    return purgeUserAvatars(this.env, userId, previousAvatarUrl);
  }

  async refreshAnnouncements(token) {
    if (!(await this.env.MORI_AUTH.verify(token))?.isAdmin) return null;
    const response = await handleAdminContent(this.env, "announcements", "GET", [], null);
    const payload = await response.json();
    const now = Date.now();
    return json(normalizeAnnouncementsPayload({
      ...payload, updatedAt: payload.updatedAt ?? new Date(now).toISOString(),
    }, { now, requireServerTime: false, sortByStartsAt: true }));
  }

  async refreshSiteConfig(token) {
    const session = await this.env.MORI_AUTH.verify(token);
    if (!session?.isAdmin) return null;
    const response = await handleAdminContent(this.env, "site-config", "GET", [], null);
    const { schemaVersion, overrides } = await response.json();
    return json({ schemaVersion, overrides });
  }
}
