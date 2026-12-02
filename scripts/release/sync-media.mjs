import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { DEFAULT_HOME_SLIDES_META, MEDIA_SLIDES_PREFIX } from "../../shared/media.js";
import { deployEnvironment } from "../lib/build-environment.mjs";
import { run } from "../lib/commands.mjs";
import { readWorkerConfig } from "../lib/worker-config.mjs";
import { apiConfig, persist } from "../dev/config.mjs";
import { testMediaBucket } from "./environment.mjs";

const SOURCE_DIR = resolve("assets/home-slides");
const CACHE_DIR = resolve(".tmp/mori-media-cache");
const MAX_DIMENSION = 1400;
const WEBP_QUALITY = 85;
const SLIDE_CACHE_CONTROL = "public, max-age=604800, stale-while-revalidate=86400";

function formatKb(bytes) {
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

async function prepareSlideWebpFiles({ force = false } = {}) {
  await mkdir(CACHE_DIR, { recursive: true });
  const prepared = [];
  for (const item of DEFAULT_HOME_SLIDES_META) {
    const sourcePath = resolve(SOURCE_DIR, item.sourceFile);
    const outPath = resolve(CACHE_DIR, `${item.id}.webp`);
    const srcStat = await stat(sourcePath);
    const outStat = force ? null : await stat(outPath).catch(() => null);
    if (!outStat || outStat.mtimeMs < srcStat.mtimeMs || outStat.size === 0) {
      await sharp(sourcePath)
        .rotate()
        .resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: "inside", withoutEnlargement: true })
        .webp({ quality: WEBP_QUALITY })
        .toFile(outPath);
    }
    const finalStat = await stat(outPath);
    prepared.push({
      id: item.id,
      key: `${MEDIA_SLIDES_PREFIX}${item.id}.webp`,
      file: outPath,
      size: finalStat.size,
      mtimeMs: srcStat.mtimeMs,
    });
  }
  return prepared;
}

async function ensureRemoteBucket(bucket, env) {
  try {
    await run(["wrangler", "r2", "bucket", "info", bucket, "--json"], { env, capture: true });
  } catch {
    console.log(`远端 R2 桶 ${bucket} 不存在，正在自动创建…`);
    await run(["wrangler", "r2", "bucket", "create", bucket], { env });
  }
}

export async function syncHomeSlideMedia({ mode, dryRun = false, force = false, env: providedEnv } = {}) {
  if (!["local", "test", "production"].includes(mode)) {
    throw new Error("用法：node scripts/release/sync-media.mjs <--local|--test|--production> [--dry-run] [--force]");
  }

  const files = await prepareSlideWebpFiles({ force });
  const totalBytes = files.reduce((sum, item) => sum + item.size, 0);

  if (mode === "local") {
    const bucket = "mori-media-local";
    if (dryRun) {
      console.log(`[dry-run] 本地模式目标桶：${bucket}（${files.length} 张，共 ${formatKb(totalBytes)}）`);
      for (const item of files) console.log(`  - ${item.key} (${formatKb(item.size)})`);
      return;
    }
    const stampFile = resolve(persist, ".media-slides-seeded");
    const stamp = createHash("sha256")
      .update(JSON.stringify(files.map(({ key, size, mtimeMs }) => [key, size, mtimeMs])))
      .digest("hex");
    const previous = await readFile(stampFile, "utf8").catch(() => null);
    if (!force && previous === stamp) return;

    const env = providedEnv || process.env;
    for (const item of files) {
      await run(
        [
          "wrangler", "r2", "object", "put", `${bucket}/${item.key}`,
          "--local", "--persist-to", persist, "--config", apiConfig,
          "--content-type", "image/webp",
          "--cache-control", SLIDE_CACHE_CONTROL,
          "--file", item.file,
        ],
        { env, capture: true },
      );
    }
    await mkdir(persist, { recursive: true });
    await writeFile(stampFile, stamp);
    return;
  }

  const api = await readWorkerConfig("wrangler.api.jsonc");
  const prodBucket = api.r2_buckets?.find(({ binding }) => binding === "MEDIA_BUCKET")?.bucket_name;
  if (mode === "production" && !prodBucket) {
    throw new Error("wrangler.api.jsonc 缺少 MEDIA_BUCKET R2 绑定。");
  }
  const bucket = mode === "test" ? testMediaBucket : prodBucket;

  if (dryRun) {
    console.log(`[dry-run] ${mode === "test" ? "测试" : "正式"}环境目标 R2 桶：${bucket}（${files.length} 张，共 ${formatKb(totalBytes)}）`);
    for (const item of files) console.log(`  - ${item.key} (${formatKb(item.size)})`);
    return;
  }

  const baseEnv = providedEnv || deployEnvironment();
  const env = {
    ...baseEnv,
    CLOUDFLARE_ACCOUNT_ID: baseEnv.CLOUDFLARE_ACCOUNT_ID || api.account_id,
  };
  await ensureRemoteBucket(bucket, env);

  await mkdir(".tmp", { recursive: true });
  const probeRoot = await mkdtemp(resolve(".tmp/media-probe-"));
  let uploaded = 0;
  let skipped = 0;
  try {
    let cursor = 0;
    await Promise.all(
      Array.from({ length: Math.min(4, files.length) }, async () => {
        while (cursor < files.length) {
          const item = files[cursor++];
          if (!force) {
            const probeFile = resolve(probeRoot, `${item.id}.webp`);
            const exists = await run(
              ["wrangler", "r2", "object", "get", `${bucket}/${item.key}`, "--remote", "--file", probeFile],
              { env, capture: true },
            ).then(() => true, () => false);
            if (exists) {
              skipped++;
              continue;
            }
          }
          await run(
            [
              "wrangler", "r2", "object", "put", `${bucket}/${item.key}`,
              "--remote",
              "--content-type", "image/webp",
              "--cache-control", SLIDE_CACHE_CONTROL,
              "--file", item.file,
            ],
            { env, capture: true },
          );
          uploaded++;
        }
      }),
    );
  } finally {
    await rm(probeRoot, { recursive: true, force: true });
  }
  console.log(`R2 媒体同步完成（${bucket}）：上传 ${uploaded} 张，已存在跳过 ${skipped} 张。`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  let mode = "";
  let dryRun = false;
  let force = false;
  for (const arg of args) {
    if (arg === "--local") mode = "local";
    else if (arg === "--test") mode = "test";
    else if (arg === "--production") mode = "production";
    else if (arg === "--dry-run") dryRun = true;
    else if (arg === "--force") force = true;
    else throw new Error(`未知参数：${arg}`);
  }
  await syncHomeSlideMedia({ mode, dryRun, force });
}
