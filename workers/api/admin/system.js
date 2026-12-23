import { configuredDiscussionScopes } from "../../../shared/discussions.js";
import { json } from "../../lib/auth-http.js";
import { discussionEnvironment } from "../comments/env.js";
import { purgeDiscussionCountsCache } from "../comments/discussions.js";
import { discussionGithub } from "../comments/installation.js";
import { cleanupAnalyticsEvents } from "../analytics/analytics.js";
import { announcementsKey } from "../announcements/admin.js";
import { listSlideObjects } from "../media/admin.js";

async function readKvMeta(kv, key) {
  if (!kv) return { ok: false, present: false };
  const raw = await kv.get(key);
  if (!raw) return { ok: true, present: false };
  const parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
  return {
    ok: true,
    present: true,
    updatedAt: parsed.updatedAt ?? null,
    latestVersion: parsed.items?.[0]?.version ?? null,
    count: Array.isArray(parsed.items) ? parsed.items.length : undefined,
  };
}

async function readGithubQuota(env, createClient) {
  if (env.LOCAL_COMMENTS) return { mode: "local", ok: true };
  if (createClient === discussionGithub &&
      (!env.GITHUB_APP_ID || !env.GITHUB_INSTALLATION_ID || !env.GITHUB_APP_PRIVATE_KEY))
    return { mode: "github", ok: false, configured: false };
  try {
    const resolvedEnv = await discussionEnvironment(env, { createClient });
    const firstRepo = Object.values(configuredDiscussionScopes(resolvedEnv))[0].repo.name;
    const github = await createClient(resolvedEnv, firstRepo);
    const { rateLimit } = await github.graphql("query AdminRateLimit { rateLimit { limit remaining used resetAt } }");
    return { mode: "github", ok: true, configured: true, ...rateLimit };
  } catch (error) {
    return { mode: "github", ok: false, configured: true, error: String(error?.message || error) };
  }
}

async function readMediaBucket(bucket) {
  if (!bucket) return { ok: false, count: 0, totalBytes: 0 };
  try {
    const objects = await listSlideObjects(bucket);
    return {
      ok: true,
      count: objects.length,
      totalBytes: objects.reduce((sum, item) => sum + (item.size ?? 0), 0),
    };
  } catch (error) {
    return { ok: false, count: 0, totalBytes: 0, error: String(error?.message || error) };
  }
}

export async function handleAdminSystem(env, method, rest, input, { createClient = discussionGithub } = {}) {
  if (method === "GET" && !rest.length) {
    const db = env.ANALYTICS_DB;
    const [eventsRow, totalsRow] = db
      ? (await db.batch([
        db.prepare("SELECT count(*) AS pendingEvents, min(created_at) AS oldestEventAt FROM analytics_events"),
        db.prepare("SELECT total_visits AS visits, total_reads AS reads, started_at AS startedAt FROM analytics_totals WHERE id = 1"),
      ])).map((res) => res.results[0])
      : [null, null];
    const [announcements, changelog, github, mediaBucket] = await Promise.all([
      readKvMeta(env.ANNOUNCEMENTS_KV, announcementsKey),
      readKvMeta(env.CHANGELOG_KV, "changelog:v1"),
      readGithubQuota(env, createClient),
      readMediaBucket(env.MEDIA_BUCKET),
    ]);
    return json({
      analyticsDb: {
        ok: Boolean(db),
        pendingEvents: eventsRow?.pendingEvents ?? 0,
        oldestEventAt: eventsRow?.oldestEventAt ?? null,
        startedAt: totalsRow?.startedAt ?? null,
      },
      kv: {
        announcements,
        changelog,
        siteConfigMode: env.SITE_CONFIG_KV ? "dedicated" : "fallback",
        rateLimit: Boolean(env.RATE_LIMIT_KV),
      },
      mediaBucket,
      github,
    });
  }

  if (method === "POST" && rest.length === 1 && rest[0] === "actions") {
    const action = input?.action;
    if (action === "purge-github-cache") {
      try {
        const resolvedEnv = await discussionEnvironment(env, { createClient });
        const result = await purgeDiscussionCountsCache(resolvedEnv);
        return json({ ok: true, action, ...result });
      } catch (error) {
        console.error(JSON.stringify({ event: "admin_system_purge_cache_failed", error: String(error?.message || error) }));
        return json({ error: "GITHUB_UNAVAILABLE" }, 503);
      }
    }
    if (action === "cleanup-analytics") {
      const deleted = await cleanupAnalyticsEvents(env);
      return json({ ok: true, action, deleted });
    }
    return json({ error: "INVALID_ACTION" }, 400);
  }
  return json({ error: "NOT_FOUND" }, 404);
}
