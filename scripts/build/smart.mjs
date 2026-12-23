import { assertPublicVite, buildEnvironment } from "../lib/build-environment.mjs";
import { includePublicContent } from "./novel-release.mjs";
import { publishStores, readWorkerConfig } from "../lib/worker-config.mjs";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import dotenv from "dotenv";
import {
  CONTENT_DIRECTORY,
  MANIFEST_PATH,
  prepareContent,
  sealContentBuild,
} from "./content.mjs";
import { localSnapshotStore } from "./snapshot-store.mjs";
import { removeBuildDirectory } from "../lib/content-files.mjs";
import { run } from "../lib/commands.mjs";
import { buildEvent, buildWarn, formatBuildMode, formatBytes, formatDuration, observeBuild } from "../lib/build-report.mjs";

const flags = new Set(process.argv.slice(2));
const upload = flags.has("--upload") || flags.has("--deploy");
const dryRun = flags.has("--dry-run") || flags.has("--explain");
const profile = flags.has("--profile");
if ([...flags].some((flag) => !["--upload", "--deploy", "--dry-run", "--explain", "--full", "--profile"].includes(flag)) ||
    upload && dryRun || flags.has("--upload") && flags.has("--deploy")) {
  throw new Error("Usage: pnpm build:smart [--upload | --deploy | --dry-run | --explain] [--full] [--profile]");
}
if (upload) {
  await run(["node", "scripts/build/version.mjs",
    ...(flags.has("--full") ? ["--full"] : []),
    ...(flags.has("--deploy") ? ["--deploy"] : ["--upload"]),
  ]);
  process.exit(0);
}
dotenv.config({ path: [".env.production", ".env"], quiet: true });
assertPublicVite();
const versionBuild = Boolean(process.env.MORI_SMART_RESULT);
const branch = process.env.SSG_PRODUCTION_BRANCH || "production";
if (process.env.WORKERS_CI === "1" && process.env.WORKERS_CI_BRANCH !== branch && process.env.CONTENT_GITHUB_TOKEN)
  throw new Error("Private source credentials must be scoped to the trusted Workers Builds branch");
if (versionBuild && (process.env.WORKERS_CI !== "1" || process.env.WORKERS_CI_BRANCH !== branch))
  throw new Error("Remote snapshot updates require the trusted Workers Builds branch");
process.env.VITE_BLOG_RAW ||= "/content/post";
process.env.VITE_NOVEL_RAW ||= "/content/novel";
process.env.CONTENT_BUILD_DIR = CONTENT_DIRECTORY;
process.env.SSG_IMAGE_CACHE = resolve(".tmp/site-image-cache");
const remote = versionBuild ? publishStores(await readWorkerConfig(), { snapshotOnly: true }).cache : null;
const store = remote || (await localSnapshotStore());
const saveBuildResult = (result) => versionBuild && writeFile(process.env.MORI_SMART_RESULT, JSON.stringify(result));
const readJson = async (file) => JSON.parse(await readFile(file, "utf8"));
const hash = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const hashFile = async (file) => {
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(file)) digest.update(chunk);
  return digest.digest("hex");
};
async function inventory(directory) {
  const name = directory.slice(resolve(".").length + 1);
  const files = await observeBuild("inventory", "scan files", async (update) => {
    const entries = await readdir(directory, { recursive: true, withFileTypes: true });
    const files = entries.filter((entry) => !entry.isDirectory());
    update({ completed: files.length });
    return files;
  }, { directory: name }, { mode: "silent" });
  const result = await observeBuild("inventory", "hash files", async (update) => {
    const hashes = {};
    let completed = 0;
    for (const entry of files) {
      if (!entry.isFile())
        throw new Error(`Unexpected build file: ${entry.name}`);
      const file = join(entry.parentPath, entry.name);
      hashes[file.slice(directory.length + 1).replaceAll("\\", "/")] =
        await hashFile(file);
      update({ completed: ++completed });
    }
    return hashes;
  }, { directory: name, completed: 0, total: files.length }, { mode: "silent" });
  return Object.fromEntries(
    Object.entries(result).sort(([a], [b]) => a.localeCompare(b, "en")),
  );
}
function changes(previous = {}, current) {
  const added = Object.keys(current).filter(
    (file) => !Object.hasOwn(previous, file),
  );
  const modified = Object.keys(current).filter(
    (file) => Object.hasOwn(previous, file) && previous[file] !== current[file],
  );
  const deleted = Object.keys(previous).filter(
    (file) => !Object.hasOwn(current, file),
  );
  return {
    added,
    modified,
    deleted,
    total: added.length + modified.length + deleted.length,
  };
}
const started = performance.now();
const phases = {};
const phaseNames = { restore: "恢复快照", content: "内容准备", render: "站点渲染", indexes: "索引整理", snapshot: "保存快照" };
async function phase(name, action) {
  const start = performance.now();
  try {
    return await observeBuild("smart", name, action, {}, Object.hasOwn(phaseNames, name)
      ? { mode: "group", header: true } : { mode: "silent" });
  } finally {
    phases[name] = Math.round(performance.now() - start);
  }
}
const selfReportingScripts = new Set(["build/images", "build/rss", "build/prerender", "build/pagefind"]);
const step = async (file, ...args) => {
  const selfReporting = selfReportingScripts.has(file);
  const output = await observeBuild("command", file, () => run(["node", `scripts/${file}.mjs`, ...args], {
    env: { ...buildEnvironment(), WORKERS_CI: process.env.WORKERS_CI },
    capture: !selfReporting,
  }), {}, { mode: "silent", heartbeat: !selfReporting });
  if (output) console.log(output);
};
const totalTime = () => formatDuration(performance.now() - started);

function showPlan({ mode, reason, snapshotHit, restoredBytes, contentChanges, updatedImages, totalPages, regeneratedPages, reusedPages, removedPages, routes, removed }) {
  console.log("构建计划（预演，未写入产物）");
  console.log(`  模式：${formatBuildMode(mode, reason)}`);
  console.log(`  快照：${snapshotHit ? `命中（${formatBytes(restoredBytes)}）` : "未命中"}`);
  console.log(`  内容变更：新增 ${contentChanges.added}、修改 ${contentChanges.modified}、删除 ${contentChanges.deleted} 篇文档；更新 ${updatedImages} 张图片`);
  console.log(totalPages === undefined ? "  页面预渲染：全量编译后确定页面数量"
    : `  页面预渲染：共 ${totalPages} 页（将更新 ${regeneratedPages} 页，复用 ${reusedPages} 页，移除 ${removedPages} 页）`);
  for (const [label, paths] of [["待更新路由", routes], ["待移除路由", removed]]) {
    if (!paths?.length) continue;
    console.log(`  ${label}（${paths.length}）：${paths.slice(0, 10).join("、")}${paths.length > 10 ? `…… 等共 ${paths.length} 个路由` : ""}`);
  }
}
const snapshotDirectories = [
  "dist",
  ".output/content",
  ".output/content-build",
  ".output/novel-search",
  ".tmp/site-renderer",
  ".tmp/site-image-cache",
  ".tmp/site-search-cache",
];
await mkdir(".tmp", { recursive: true });
delete process.env.SSG_BUILD_PROFILE;
if (profile) {
  const directory = resolve(".tmp/build-profiles");
  await mkdir(directory, { recursive: true });
  process.env.SSG_BUILD_PROFILE ||= join(directory, `${randomUUID()}.ndjson`);
  console.log(`构建性能报告：${process.env.SSG_BUILD_PROFILE}`);
}
const lock = resolve(".tmp/site-build.lock");
class InvalidSnapshot extends Error {}
let localLocked = false;
let scratch;
let result = "error";
try {
  await observeBuild("lock", "acquire local lock", async () => {
    await mkdir(lock);
    localLocked = true;
  }, {}, { mode: "silent" });
  scratch = await mkdtemp(resolve(".tmp/site-publish-"));
  const stateFile = join(scratch, "state.json");
  const archive = join(scratch, "snapshot.tar.gz");
  const websiteCommit = await observeBuild("inputs", "website commit", () =>
    run(["git", "rev-parse", "HEAD"], { capture: true }), {}, { mode: "silent" },
  );
  await execute();
  result = "success";
  async function execute() {
    const renderReport = join(scratch, "render.json");
    process.env.SSG_RENDER_REPORT = renderReport;
    const tracked = (
      await observeBuild("inputs", "scan website files", () => run(
        [
          "git",
          "ls-files",
          "--cached",
          "--others",
          "--exclude-standard",
          "-z",
          "--",
          "src",
          "shared",
          "scripts",
          "workers",
          "public",
          "changelog",
          "index.html",
          "vite.config.js",
          "wrangler.jsonc",
          "wrangler.content.jsonc",
          "pnpm-lock.yaml",
          "package.json",
          "LICENSE",
          "NOTICE",
          "LICENSES",
        ],
        { capture: true },
      ), {}, { mode: "silent" })
    )
      .split("\0")
      .filter(Boolean);
    const config = Object.fromEntries(
      Object.entries(process.env)
        .filter(([key]) => key.startsWith("VITE_"))
        .sort(),
    );
    const files = [...new Set(tracked)].filter((file) => file !== "public/changelog.json").sort();
    const inputs = await observeBuild("inputs", "hash website files", async (update) => {
      const inputs = [];
      for (const file of files) {
        const digest = await hashFile(file).catch((error) => {
          if (error.code === "ENOENT") return null;
          throw error;
        });
        inputs.push([file, digest]);
        update({ completed: inputs.length });
      }
      return inputs;
    }, { completed: 0, total: files.length }, { mode: "silent" });
    const platform = [process.version, process.platform, process.arch];
    const fingerprint = hash([platform, config, inputs]);
    const contentFingerprint = hash([
      platform,
      inputs.filter(
        ([file]) =>
          file === "pnpm-lock.yaml" ||
          file === "scripts/build/content.mjs" ||
          file.startsWith("scripts/lib/"),
      ),
    ]);
    process.env.SSG_CONTENT_CACHE_VERSION = hash([platform, inputs.filter(([file]) =>
      file === "pnpm-lock.yaml" ||
      file === "scripts/build/pagefind.mjs" ||
      file === "scripts/lib/content-source.mjs" ||
      file === "scripts/lib/build-cache.mjs" ||
      file === "src/features/site/utils/create-license-anchor.js" ||
      file.startsWith("src/features/markdown/") ||
      file.startsWith("src/features/novel/utils/"),
    )]);
    process.env.SSG_RSS_CACHE_VERSION = hash([platform, inputs.filter(([file]) =>
      file === "pnpm-lock.yaml" || file === "scripts/build/rss.mjs" ||
      file === "scripts/lib/rss-content.mjs" || file.startsWith("src/features/markdown/") ||
      file.startsWith("src/features/blog/utils/") ||
      file === "src/core/utils/resolve-content-assets.js",
    )]);
    let previous;
    let snapshotHit = false;
    let restoredBytes = 0;
    let reason = "missing snapshot";
    const storage = remote ? "r2" : "local";
    await phase("restore", async () => {
      try {
        if (!(await observeBuild("restore", "read snapshot metadata", async (update) => {
          const found = await store.get("latest.json", stateFile);
          update({ cache: found ? "hit" : "miss" });
          return found;
        }, { storage }, { mode: "silent" }))) return;
        const state = await readJson(stateFile).catch((error) => {
          if (!(error instanceof SyntaxError)) throw error;
          throw new InvalidSnapshot("invalid snapshot metadata");
        });
        if (
          state.schema !== 3 ||
          !/^[a-f0-9-]{36}$/u.test(state.id) ||
          !state.site ||
          !state.content ||
          !Array.isArray(state.sources) ||
          !state.renderer
        ) {
          throw new InvalidSnapshot("incompatible version record");
        }
        await observeBuild("restore", "retrieve archive", async (update) => {
          if (!(await store.get(`${state.id}.tar.gz`, archive)))
            throw new InvalidSnapshot("snapshot archive missing");
          restoredBytes = (await stat(archive)).size;
          update({ bytes: restoredBytes });
        }, { storage }, { mode: "milestone" });
        await observeBuild("restore", "verify archive SHA-256", async () => {
          if ((await hashFile(archive)) !== state.archiveHash)
            throw new InvalidSnapshot("snapshot checksum mismatch");
        }, { bytes: restoredBytes }, { mode: "silent" });
        await observeBuild("restore", "remove old directories", async (update) => {
          let completed = 0;
          for (const directory of snapshotDirectories) {
            await removeBuildDirectory(resolve(directory), resolve("."));
            update({ completed: ++completed });
          }
        }, { completed: 0, total: snapshotDirectories.length }, { mode: "silent" });
        await observeBuild("restore", "extract archive", () =>
          run(["tar", "-xzf", archive]), { bytes: restoredBytes }, { mode: "milestone" });
        await observeBuild("restore", "validate restored structure", async () => {
          const files = [
            "dist/index.html",
            "dist/changelog.json",
            ".tmp/site-renderer/template.html",
            ".tmp/site-renderer/server/main.mjs",
          ];
          const manifests = [
            ".tmp/site-renderer/pages.json",
            ".tmp/site-renderer/assets.json",
            "dist/assets/images/_optimized/manifest.json",
            join(CONTENT_DIRECTORY, "post/index.json"),
            join(CONTENT_DIRECTORY, "novel/index.json"),
          ];
          try {
            for (const directory of snapshotDirectories) {
              if (!(await stat(directory)).isDirectory())
                throw new InvalidSnapshot("invalid snapshot directory");
            }
            for (const file of files) {
              if (!(await stat(file)).isFile())
                throw new InvalidSnapshot("invalid snapshot file type");
            }
            for (const manifest of manifests) {
              const data = await readJson(manifest);
              if (!data || typeof data !== "object")
                throw new InvalidSnapshot("invalid snapshot manifest");
            }
          } catch (error) {
            if (error instanceof SyntaxError || ["ENOENT", "ENOTDIR", "EISDIR"].includes(error.code))
              throw new InvalidSnapshot("snapshot has missing or invalid site, renderer or content files");
            throw error;
          }
        }, {}, { mode: "silent" });
        previous = state;
        snapshotHit = true;
        reason = state.fingerprint !== fingerprint ? "application inputs changed" : "";
      } catch (error) {
        if (!(error instanceof InvalidSnapshot)) throw error;
        reason = error.message;
        buildEvent("restore", "snapshot", "rejected", { reason });
      }
    });
    if (flags.has("--full")) reason = "full build requested";
    let full = Boolean(reason);
    await mkdir(process.env.SSG_IMAGE_CACHE, { recursive: true });
    await mkdir(".tmp/site-search-cache", { recursive: true });
    await phase("content", () =>
      prepareContent(
        previous?.contentFingerprint === contentFingerprint
          ? previous
          : undefined,
      ),
    );
    const source = await readJson(MANIFEST_PATH);
    if (source.websiteCommit !== websiteCommit) throw new Error("Website checkout changed during the build");
    if (!source.historyVerified) {
      reason = "previous content commit could not be verified";
      full = true;
    }
    const content = await inventory(CONTENT_DIRECTORY);
    const delta = changes(previous?.content, content);
    buildEvent("smart", "build mode", "decision", {
      mode: full ? "FULL" : delta.total ? "INCREMENTAL" : "SKIPPED",
      reason: reason || (delta.total ? "exported content changed" : "exported content unchanged"),
      snapshotHit,
      restoredBytes,
      changedFiles: delta.total,
    });
    if (!full && !delta.total) {
      if (!dryRun) {
        await phase("seal unchanged build", sealContentBuild);
        if (!versionBuild) await phase("include public content", () => includePublicContent());
      }
      await saveBuildResult({ mode: "SKIPPED", snapshotId: previous.id });
      const pages = Object.keys(previous.rendererPages || {}).length;
      if (dryRun) showPlan({
        mode: "SKIPPED", reason: "exported content unchanged", snapshotHit, restoredBytes, contentChanges: { added: 0, modified: 0, deleted: 0 },
        updatedImages: 0, totalPages: pages, regeneratedPages: 0, reusedPages: pages, removedPages: 0,
      });
      else {
        console.log(`✓ 构建完成（跳过构建，内容无变更） · 总耗时 ${totalTime()}`);
        console.log(`  复用 ${pages} 页 · 产物 ${Object.keys(previous.site).length + Object.keys(content).length} 个 · 恢复快照 ${formatBytes(restoredBytes)}`);
      }
      return;
    }
    const changedDocuments = [
      ...delta.added,
      ...delta.modified,
      ...delta.deleted,
    ].filter(
      (file) =>
        file.endsWith(".md") ||
        file === "post/index.json" ||
        file === "novel/index.json",
    );
    const blogChanged = changedDocuments.some((file) =>
      file.startsWith("post/"),
    );
    const novelChanged = changedDocuments.some((file) =>
      file.startsWith("novel/"),
    );
    async function render(compile) {
      if (compile) {
        if (dryRun) {
          buildEvent("vite", "client and SSR bundles", "skip", {
            reason: "explain or dry-run mode",
          });
          return;
        }
        await step("build/static-assets");
        await step("build/licenses", "--source");
      }
      await step(
        "build/images",
        "--production",
        ...(compile ? [] : ["--reuse-local"]),
      );
      await step("build/routes");
      if (!dryRun && (compile || blogChanged)) await step("build/rss");
      await step(
        "build/prerender",
        ...(compile ? ["--full"] : []),
        ...(dryRun ? ["--dry-run"] : []),
      );
    }
    await phase("render", () => render(full));
    const mode = full ? "FULL" : "INCREMENTAL";
    const contentChanges = changes(
      Object.fromEntries(
        Object.entries(previous?.content || {}).filter(([file]) =>
          file.endsWith(".md"),
        ),
      ),
      Object.fromEntries(
        Object.entries(content).filter(([file]) => file.endsWith(".md")),
      ),
    );
    const rendered = dryRun && full ? {} : await readJson(renderReport);
    if (dryRun) {
      showPlan({
        mode,
        reason: reason || "exported content changed",
        snapshotHit,
        restoredBytes,
        ...rendered,
        contentChanges: {
          added: contentChanges.added.length,
          modified: contentChanges.modified.length,
          deleted: contentChanges.deleted.length,
        },
        updatedImages: [...delta.added, ...delta.modified].filter(
          (file) =>
            /\.(avif|gif|jpe?g|png|svg|webp)$/iu.test(file) &&
            !file.includes("/_optimized/"),
        ).length,
      });
      return;
    }
    await phase("indexes", async () => {
      if (full || blogChanged) await copyFile("public/rss.xml", "dist/rss.xml");
      if (full || blogChanged || novelChanged) {
        // Incremental builds skip frontend compilation, which generates this Pagefind input.
        if (!full) await step("build/licenses", "--source");
        if (full || blogChanged) {
          await removeBuildDirectory(
            resolve("dist", "pagefind"),
            resolve("dist"),
          );
        }
        await step(
          "build/pagefind",
          ...(full || blogChanged ? ["--public"] : []),
          ...(full || novelChanged ? ["--novel"] : []),
        );
      }
      await step("build/sitemap");
      if (full) await step("build/licenses", "--dist");
      await step("build/prune-assets");
      await phase("seal content and verify public assets", sealContentBuild);
    });
    const site = await inventory(resolve("dist"));
    const siteDelta = changes(previous?.site, site);
    const id = randomUUID();
    const articles = await readJson(resolve("dist/site-data/articles.json"));
    const volumes = await readJson(join(CONTENT_DIRECTORY, "novel/index.json"));
    const documents = {
      blog: articles
        .filter(({ legacy }) => !legacy)
        .map(({ id, path, article }) => ({
          id,
          slug: path,
          language: article.lang,
          publishedAt: article.date,
          sourcePath: article.path,
          sha256: content[`post/${article.path}`],
        })),
      novel: Object.values(volumes).flatMap(({ chapters }) =>
        chapters.map((chapter) => ({
          id: chapter.uuid,
          slug: `/novel/${chapter.uuid}`,
          language: "zh-CN",
          publishedAt: chapter.uploadDate,
          sourcePath: chapter.path,
          sha256: content[`novel/${chapter.path}`],
        })),
      ),
    };
    const state = {
      schema: 3,
      id,
      fingerprint,
      contentFingerprint,
      ...source,
      site,
      content,
      documents,
      rendererPages: await readJson(resolve(".tmp/site-renderer/pages.json")),
      renderer: await inventory(resolve(".tmp/site-renderer")),
    };
    await phase("snapshot", async () => {
      await observeBuild("snapshot", "compress archive", async (update) => {
        await run(["tar", "-czf", archive, ...snapshotDirectories]);
        state.archiveBytes = (await stat(archive)).size;
        update({ bytes: state.archiveBytes });
      }, {}, { mode: "milestone" });
      state.archiveHash = await observeBuild("snapshot", "hash archive", () =>
        hashFile(archive), { bytes: state.archiveBytes }, { mode: "silent" });
      await observeBuild("snapshot", "store archive", async () => {
        if (!await store.put(`${id}.tar.gz`, archive, Boolean(remote)))
          throw new Error("Snapshot already exists");
      }, { storage, bytes: state.archiveBytes }, { mode: "milestone" });
      if (remote) await observeBuild("snapshot", "verify uploaded archive", async () => {
        const uploaded = join(scratch, "uploaded-snapshot.tar.gz");
        if (!await store.get(`${id}.tar.gz`, uploaded) || await hashFile(uploaded) !== state.archiveHash)
          throw new Error("Stored snapshot SHA-256 mismatch");
        await rm(uploaded);
      }, { storage, bytes: state.archiveBytes }, { mode: "milestone" });
    });

    await writeFile(stateFile, JSON.stringify(state));
    await observeBuild("snapshot", "store latest metadata", () =>
      store.put("latest.json", stateFile), { storage }, { mode: "silent" });
    if (previous)
      await store
        .delete(`${previous.id}.tar.gz`)
        .catch((error) =>
          buildWarn(`清理旧快照失败：${error.message}`),
        );
    await saveBuildResult({ mode, snapshotId: id });
    if (!versionBuild) await phase("include public content", () => includePublicContent());
    console.log(`✓ 构建完成（${formatBuildMode(mode)}） · 总耗时 ${totalTime()}`);
    console.log(`  阶段耗时：${Object.entries(phaseNames).map(([name, label]) => `${label} ${formatDuration(phases[name])}`).join(" · ")}`);
    console.log(`  产物统计：共 ${Object.keys(site).length + Object.keys(content).length} 个（变更 ${siteDelta.total + delta.total} 个） · 预渲染 ${rendered.regeneratedPages}/${rendered.totalPages} 页 · 快照归档 ${formatBytes(state.archiveBytes)}`);
  }
} finally {
  try {
    if (scratch) await removeBuildDirectory(scratch, resolve(".tmp"));
  } finally {
    if (localLocked) await removeBuildDirectory(lock, resolve(".tmp"));
    buildEvent("smart", "build", result, { elapsedMs: Math.round(performance.now() - started) });
  }
}
