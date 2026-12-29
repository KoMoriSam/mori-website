import {
  cleanupAnalyticsEvents,
  handleAnalyticsEvents,
  handleAnalyticsStats,
} from "./analytics/analytics.js";
import { handleSiteConfig, handleSiteUpdates } from "./site/site-config.js";
import { handleAnnouncements } from "./announcements/announcements.js";
import { handleChangelog } from "./site/changelog.js";
import { handleRandomHero } from "./media/hero.js";
import { handlePublicMedia } from "./media/media.js";
import { handleGames } from "./games/gateway.js";
import { handleDiscussionCounts } from "./comments/discussions.js";
import { handleGithubProfile } from "./showcase/profile.js";
import { handleGithubRepository } from "./showcase/repository.js";
import { buildCorsHeaders, resolveCorsOrigin } from "../lib/cors.js";
import { jsonResponse } from "../lib/http.js";
export { GameRoom } from "./games/room.js";

function handleServiceInfo(corsOrigin) {
  return jsonResponse(
    {
      ok: true,
      service: "komorisam-api",
      endpoints: {
        githubProfile: {
          method: "GET",
          path: "/github/users/:username",
        },
        githubRepository: {
          method: "GET",
          path: "/github/repos/:owner/:repo",
        },
        githubDiscussionCounts: {
          method: "POST",
          path: "/github/discussions/counts",
        },
        randomHero: {
          method: "GET",
          path: "/random-hero",
        },
        analyticsStats: {
          method: "GET",
          path: "/analytics/stats",
        },
        analyticsEvents: {
          method: "POST",
          path: "/analytics/events",
        },
        announcements: {
          method: "GET",
          path: "/announcements",
        },
        changelog: {
          method: "GET",
          path: "/changelog",
        },
        media: {
          method: "GET",
          path: "/media/slides/:file",
        },
      },
    },
    200,
    corsOrigin,
  );
}

export default {
  async fetch(request, env, ctx) {
    const corsOrigin = resolveCorsOrigin(request, env);
    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, "") || "/";
    if (pathname === "/games/rooms" || pathname.startsWith("/games/rooms/")) {
      return handleGames(request, env);
    }

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: buildCorsHeaders(corsOrigin),
      });
    }

    if (pathname.startsWith("/media/")) {
      return handlePublicMedia(request, env, ctx);
    }

    if (pathname === "/") {
      if (request.method !== "GET") {
        return jsonResponse({ error: "Method Not Allowed" }, 405, corsOrigin);
      }

      return handleServiceInfo(corsOrigin);
    }

    const corsHeaders = buildCorsHeaders(corsOrigin);
    if (pathname === "/github/discussions/counts") {
      return handleDiscussionCounts(request, env, corsHeaders);
    }
    if (pathname === "/github/users" || pathname.startsWith("/github/users/")) {
      return handleGithubProfile(request, env, corsHeaders);
    }
    if (pathname === "/github/repos" || pathname.startsWith("/github/repos/")) {
      return handleGithubRepository(request, env, corsHeaders);
    }

    if (pathname === "/random-hero" || pathname === "/api/random-hero") {
      return handleRandomHero(request, env, corsOrigin);
    }

    if (pathname === "/analytics/stats") {
      return handleAnalyticsStats(request, env, corsOrigin);
    }

    if (pathname === "/analytics/events") {
      return handleAnalyticsEvents(request, env, corsOrigin);
    }

    if (pathname === "/site-config") return handleSiteConfig(request, env, corsOrigin);
    if (pathname === "/site-config/updates") return handleSiteUpdates(request, env, corsOrigin);
    if (pathname === "/announcements") {
      return handleAnnouncements(request, env, corsOrigin);
    }

    if (pathname === "/changelog") {
      return handleChangelog(request, env, corsOrigin);
    }

    return jsonResponse(
      {
        error: "NOT_FOUND",
        message: "接口不存在。",
        path: pathname,
      },
      404,
      corsOrigin,
    );
  },
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(
      cleanupAnalyticsEvents(env).catch((error) => {
        console.error(
          JSON.stringify({
            message: "analytics event cleanup failed",
            error: String(error?.message || error),
          }),
        );
      }),
    );
  },
};
