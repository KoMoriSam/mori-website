import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { readWorkerConfig } from "../lib/worker-config.mjs";

export const directory = ".tmp/mori-dev";
export const persist = resolve(directory, "isolated-state");
export const authConfig = resolve(directory, "auth.json");
export const apiConfig = resolve(directory, "api.json");
export const siteConfig = resolve(directory, "website.json");
export const previewAuthConfig = resolve(directory, "preview-auth.json");
export const previewApiConfig = resolve(directory, "preview-api.json");
export const previewSiteConfig = resolve(directory, "preview-website.json");
export const previewAuthAssetsDir = resolve(directory, "auth-preview");
export const previewAssetsDir = resolve(directory, "preview-assets");
export const workerPort = 8789;
export const previewPort = 4173;

function buildLocalConfigs(
  port,
  {
    api,
    siteAssets,
    allowedOrigin = null,
    includePublicApiBinding = false,
  },
) {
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
  return {
    auth: {
      ...common,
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
    },
    api: {
      ...common,
      name: "api-local", main: resolve("workers/dev/api.js"),
      compatibility_flags: ["nodejs_compat"],
      vars: {
        ...(allowedOrigin && { ALLOWED_ORIGIN: allowedOrigin }),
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
    },
    site: {
      ...common,
      name: "website-local", main: resolve("workers/dev/website.js"),
      vars: { MORI_SITE_ORIGIN: origin, MORI_AUTH_ORIGIN: origin },
      services: [
        service("MORI_AUTH", "mori-auth-local", "SiteAuth"),
        service("MORI_ADMIN_AUTH", "mori-auth-local", "AdminAuth"),
        service("ADMIN_API", "api-local", "AdminInternal"),
        service("LOCAL_AUTH", "mori-auth-local"),
        service("LOCAL_API", "api-local"),
        ...(includePublicApiBinding ? [service("PUBLIC_API", "api-local")] : []),
        service("COMMENTS", "api-local", "CommentsInternal"),
      ],
      r2_buckets: [{ binding: "NOVEL_VAULT", bucket_name: "novel-vault-local" }],
      assets: siteAssets,
    },
  };
}

export async function configure(port) {
  await mkdir(resolve(directory, "assets"), { recursive: true });
  const api = await readWorkerConfig("wrangler.api.jsonc");
  const configs = buildLocalConfigs(port, {
    api,
    siteAssets: { directory: resolve(directory, "assets"), binding: "ASSETS", run_worker_first: true },
  });
  await Promise.all([
    [authConfig, configs.auth],
    [apiConfig, configs.api],
    [siteConfig, configs.site],
  ].map(([file, config]) => writeFile(file, JSON.stringify(config))));
}

export async function configurePreview(port, { assetsDir = previewAssetsDir } = {}) {
  await mkdir(resolve(directory, "assets"), { recursive: true });
  const [site, api] = await Promise.all([
    readWorkerConfig("wrangler.jsonc"),
    readWorkerConfig("wrangler.api.jsonc"),
  ]);
  const origin = `http://localhost:${port}`;
  const runWorkerFirst = Array.from(new Set([
    ...(Array.isArray(site.assets?.run_worker_first) ? site.assets.run_worker_first : []),
    "/auth-center",
    "/auth-center/*",
  ]));
  const configs = buildLocalConfigs(port, {
    api,
    allowedOrigin: origin,
    includePublicApiBinding: true,
    siteAssets: {
      directory: assetsDir,
      binding: "ASSETS",
      run_worker_first: runWorkerFirst,
      html_handling: site.assets?.html_handling || "auto-trailing-slash",
      not_found_handling: site.assets?.not_found_handling || "404-page",
    },
  });
  await Promise.all([
    [previewAuthConfig, configs.auth],
    [previewApiConfig, configs.api],
    [previewSiteConfig, configs.site],
  ].map(([file, config]) => writeFile(file, JSON.stringify(config))));
}
