import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { siteConfigKey } from "../../shared/site-config.js";
import { run } from "../lib/commands.mjs";
import { apiConfig, authConfig, directory, persist } from "./config.mjs";
import { LOCAL_NOVEL_CHAPTERS } from "./novel-fixtures.mjs";

const quote = (value) => "'" + value.replaceAll("'", "''") + "'";
const d1 = (name, config, file, env) =>
  run(
    [
      "wrangler",
      "d1",
      "execute",
      name,
      "--local",
      "--config",
      config,
      "--persist-to",
      persist,
      "--file",
      file,
    ],
    { env },
  );

export async function seedAdminData(env, articles) {
  const configFile = resolve(directory, "site-config.json");
  await writeFile(
    configFile,
    JSON.stringify({
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      overrides: {
        site: {
          homeStatusNote: {
            enabled: true,
            label: "本地近况",
            text: "这张便签来自本地站点配置。",
          },
        },
      },
    }),
  );
  await run(
    [
      "wrangler",
      "kv",
      "key",
      "put",
      siteConfigKey,
      "--path",
      configFile,
      "--binding",
      "SITE_CONFIG_KV",
      "--local",
      "--persist-to",
      persist,
      "--config",
      apiConfig,
    ],
    { env },
  );

  const users = resolve(directory, "admin-users.sql");
  const now = Date.now();
  const accounts = [
    ["admin", 1, "member", 1],
    ["staff", 51, "admin", 1],
    ["reader", 52, "member", 1],
    ["restricted", 53, "user", 0],
  ];
  await writeFile(
    users,
    [
      ...accounts.map(([account, uid, role, canRead]) => {
        const id = quote("local-" + account);
        return `INSERT OR IGNORE INTO users (id, uid, name, avatar_url, role, can_read_novel, created_at, updated_at)
        VALUES (${id}, ${uid}, ${quote("Local " + account)}, '', ${quote(role)}, ${canRead}, ${now}, ${now});
      INSERT OR IGNORE INTO identities (provider, provider_user_id, user_id, login)
        VALUES ('github', ${id}, ${id}, ${id});`;
      }),
      `INSERT INTO auth_settings (key, value, updated_at) VALUES ('next_auto_uid', '54', ${now})
      ON CONFLICT (key) DO UPDATE SET value = CAST(MAX(CAST(auth_settings.value AS INTEGER), 54) AS TEXT), updated_at = excluded.updated_at;`,
    ].join("\n"),
  );
  await d1("mori-auth-local", authConfig, users, env);
}

export async function seedAdminAnalytics(env, articles) {
  const stats = resolve(directory, "admin-analytics.sql");
  const dates = Array.from({ length: 60 }, (_, offset) => offset);
  const article = articles[0].id;
  const novel = LOCAL_NOVEL_CHAPTERS[0].uuid;
  const today = Date.now();
  const rows = dates.flatMap((offset) => {
    const visits = Math.round(
      11 +
        2.6 * Math.sin((offset * Math.PI) / 3.5) +
        1.4 * Math.sin(offset / 4),
    );
    const articleReads = Math.round(visits * 0.55);
    const novelReads = Math.round(visits * 0.28);
    const date = `date('now', '+8 hours', '-${offset} days')`;
    return Array.from({ length: visits }, (_, index) => {
      const session = quote(`local-admin-seed-${offset}-${index}`);
      return [
        `(${session}, 'visit', '', '', ${date}, ${today})`,
        ...(index < articleReads
          ? [
              `(${session}, 'read', 'article', ${quote(article)}, ${date}, ${today})`,
            ]
          : []),
        ...(index < novelReads
          ? [
              `(${session}, 'read', 'novel', ${quote(novel)}, ${date}, ${today})`,
            ]
          : []),
      ];
    }).flat();
  });
  const inserts = [];
  const batchSize = 100;
  for (let index = 0; index < rows.length; index += batchSize) {
    inserts.push(`INSERT OR IGNORE INTO analytics_events
      (session_id, event_type, content_type, content_id, stat_date, created_at)
      VALUES ${rows.slice(index, index + batchSize).join(",\n")};`);
  }
  await writeFile(stats, inserts.join("\n"));
  await d1("mori-analytics-local", apiConfig, stats, env);
}
