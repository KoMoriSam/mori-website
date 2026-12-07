import { adminAnalyticsWindows } from "../../../shared/admin.js";
import { json } from "../../lib/auth-http.js";
import { getAnalyticsDateKey } from "./analytics.js";

const dateAt = (today, offset) => new Date(Date.parse(today) - offset * 86_400_000).toISOString().slice(0, 10);
const sum = (rows) => rows.reduce((total, row) => ({
  visits: total.visits + row.visits, reads: total.reads + row.reads,
}), { visits: 0, reads: 0 });

export async function handleAdminAnalytics(env, url) {
  const days = Number(url.searchParams.get("days") ?? 30);
  if (!adminAnalyticsWindows.includes(days)) return json({ error: "INVALID_QUERY" }, 400);
  const today = getAnalyticsDateKey(env);
  const db = env.ANALYTICS_DB;
  const [totals, daily, articles, novels, content] = await db.batch([
    db.prepare("SELECT total_visits AS visits, total_reads AS reads, started_at AS startedAt FROM analytics_totals WHERE id = 1"),
    db.prepare("SELECT stat_date AS date, visits, reads FROM analytics_daily WHERE stat_date BETWEEN ? AND ?")
      .bind(dateAt(today, Math.max(days, 60) - 1), today),
    ...["article", "novel"].map((type) => db.prepare(`SELECT content_id AS id, reads
      FROM analytics_content WHERE content_type = ? ORDER BY reads DESC, content_id LIMIT 500`).bind(type)),
    db.prepare("SELECT content_type, SUM(reads) AS reads FROM analytics_content GROUP BY content_type"),
  ]);
  const byDate = new Map(daily.results.map((row) => [row.date, row]));
  const rows = Array.from({ length: Math.max(days, 60) }, (_, offset) => {
    const date = dateAt(today, offset);
    return byDate.get(date) ?? { date, visits: 0, reads: 0 };
  });
  return json({
    totals: totals.results[0],
    periods: [1, 7, 30].map((days) => {
      const current = sum(rows.slice(0, days));
      const previous = sum(rows.slice(days, days * 2));
      return { days, ...current, change: Object.fromEntries(["visits", "reads"].map((key) =>
        [key, previous[key] ? (current[key] - previous[key]) / previous[key] : null])) };
    }),
    contentTotals: { article: 0, novel: 0, ...Object.fromEntries(content.results.map(({ content_type, reads }) => [content_type, reads])) },
    daily: rows.slice(0, days).reverse(),
    articles: articles.results, novels: novels.results,
  });
}
