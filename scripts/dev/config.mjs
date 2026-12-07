import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { readWorkerConfig } from "../lib/worker-config.mjs";

export const directory = ".tmp/mori-dev";
export const persist = resolve(directory, "isolated-state");
export const authConfig = resolve(directory, "auth.json");
export const apiConfig = resolve(directory, "api.json");
export const siteConfig = resolve(directory, "website.json");
export const workerPort = 8789;

export async function configure(port) {
  await mkdir(resolve(directory, "assets"), { recursive: true });
  const api = await readWorkerConfig("wrangler.api.jsonc");
  const origin = `http://localhost:${port}`;
  const common = { compatibility_date: "2026-08-23", workers_dev: false, preview_urls: false };
  const service = (binding, name, entrypoint) => ({
    binding, service: name, ...(entrypoint && { entrypoint }),
  });
  const d1 = (binding, name, suffix, migrations) => ({
    binding, database_name: name, database_id: `00000000-0000-4000-8000-00000000000${suffix}`,
    ...(migrations && { migrations_dir: resolve("migrations", migrations) }),
  });
  const apiKvBindings = (api.kv_namespaces || []).map((entry) => entry.binding);
  const kvBindings = Array.from(new Set(["LOCAL_COMMENTS", ...apiKvBindings, "SITE_CONFIG_KV"]));
  const entries = [
    [authConfig, {
      name: "mori-auth-local", main: resolve("workers/dev/auth.js"),
      compatibility_flags: ["nodejs_compat"],
      d1_databases: [d1("AUTH_DB", "mori-auth-local", 1, "auth")],
      r2_buckets: [{ binding: "MEDIA_BUCKET", bucket_name: "mori-media-local" }],
      vars: {
        MORI_SITE_ORIGIN: origin,
        MORI_AUTH_ORIGIN: origin,
        MORI_ENV: "local",
        MORI_LOCAL_MOCK_OAUTH: "1",
        MORI_ADMIN_GITHUB_IDS: "local-admin",
      },
    }],
    [apiConfig, {
      name: "api-local", main: resolve("workers/dev/api.js"),
      compatibility_flags: ["nodejs_compat"],
      vars: {
        GAMES_ALLOWED_ORIGINS: origin, MORI_SITE_ORIGIN: origin,
        MORI_ATTACHMENT_PAID_VIDEO_REPOS: api.vars?.MORI_ATTACHMENT_PAID_VIDEO_REPOS || "",
      },
      services: [
        service("MORI_COMMENT_AUTH", "mori-auth-local", "CommentAuth"),
        service("MORI_AUTH", "mori-auth-local", "SiteAuth"),
      ],
      ratelimits: api.ratelimits || [],
      d1_databases: [d1("ANALYTICS_DB", "mori-analytics-local", 2, "analytics")],
      r2_buckets: [{ binding: "MEDIA_BUCKET", bucket_name: "mori-media-local" }],
      kv_namespaces: kvBindings.map((binding, index) => ({
        binding,
        id: String(index + 1).padStart(32, "0"),
      })),
      ...(api.durable_objects && { durable_objects: api.durable_objects }),
      ...(api.migrations && { migrations: api.migrations }),
    }],
    [siteConfig, {
      name: "website-local", main: resolve("workers/dev/website.js"),
      vars: { MORI_SITE_ORIGIN: origin, MORI_AUTH_ORIGIN: origin },
      services: [
        service("MORI_AUTH", "mori-auth-local", "SiteAuth"),
        service("MORI_ADMIN_AUTH", "mori-auth-local", "AdminAuth"),
        service("ADMIN_API", "api-local", "AdminInternal"),
        service("LOCAL_AUTH", "mori-auth-local"),
        service("LOCAL_API", "api-local"),
        service("COMMENTS", "api-local", "CommentsInternal"),
      ],
      r2_buckets: [{ binding: "NOVEL_VAULT", bucket_name: "novel-vault-local" }],
      assets: { directory: resolve(directory, "assets"), binding: "ASSETS", run_worker_first: true },
    }],
  ];
  await Promise.all(entries.map(([file, config]) =>
    writeFile(file, JSON.stringify({ ...common, ...config })),
  ));
}
