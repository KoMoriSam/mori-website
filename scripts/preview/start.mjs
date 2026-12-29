import { createHash } from "node:crypto";
import { access, copyFile, link, mkdir, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { buildAuthCenter } from "../build/auth-center.mjs";
import {
  configure,
  configurePreview,
  persist,
  previewApiConfig,
  previewAssetsDir,
  previewAuthAssetsDir,
  previewAuthConfig,
  previewPort,
  previewSiteConfig,
} from "../dev/config.mjs";
import { seed } from "../dev/seed.mjs";
import { runtimeEnvironment } from "../lib/build-environment.mjs";
import { run } from "../lib/commands.mjs";

const args = process.argv.slice(2);
let port = Number(process.env.MORI_PREVIEW_PORT || previewPort);
for (let index = 0; index < args.length; index++) {
  const arg = args[index];
  if (arg === "--port") port = Number(args[++index]);
  else if (arg.startsWith("--port=")) port = Number(arg.slice(7));
  else throw new Error("本地构建预览仅支持 --port <port>");
}
if (!Number.isSafeInteger(port) || port < 1024 || port > 65535) {
  throw new Error("预览端口无效，请使用 1024–65535 之间的端口。");
}

const distDir = resolve("dist");
const distIndex = resolve(distDir, "index.html");
const hasDist = await access(distIndex).then(() => true, () => false);
if (!hasDist) {
  throw new Error("未找到 dist/index.html，请先运行 pnpm build:smart 或 pnpm build:smart preview。");
}

const env = {
  ...runtimeEnvironment(),
  CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false",
  WRANGLER_SEND_METRICS: "false",
};

async function authPreviewFingerprint() {
  const tracked = await run(
    [
      "git",
      "ls-files",
      "--cached",
      "--others",
      "--exclude-standard",
      "-z",
      "auth.html",
      "vite.auth.config.js",
      "src/auth-center",
      "src/features/auth",
      "src/core",
      "src/ui",
      "src/assets",
      "src/i18n",
      "shared",
      "public/favicon.webp",
    ],
    { capture: true, rawOutput: true, env: process.env },
  );
  const files = [...new Set(tracked.split("\0").filter(Boolean))].sort();
  const hash = createHash("sha256");
  for (const file of files) {
    const content = await readFile(file).catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    hash.update(file + "\0");
    if (content) hash.update(content);
  }
  return hash.digest("hex");
}

const stampFile = resolve(previewAuthAssetsDir, ".stamp");
const [currentStamp, savedStamp, hasAuthHtml] = await Promise.all([
  authPreviewFingerprint(),
  readFile(stampFile, "utf8").catch((error) => {
    if (error.code === "ENOENT") return "";
    throw error;
  }),
  access(resolve(previewAuthAssetsDir, "index.html")).then(() => true, () => false),
]);
if (!hasAuthHtml || savedStamp.trim() !== currentStamp) {
  console.log("正在构建本地预览用认证中心（/auth-center/）…");
  await buildAuthCenter(env, { outDir: previewAuthAssetsDir, base: "/auth-center/" });
  await writeFile(stampFile, currentStamp);
}

async function mountPreviewAssets() {
  await rm(previewAssetsDir, { recursive: true, force: true });
  await mkdir(previewAssetsDir, { recursive: true });
  const entries = await readdir(distDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === "auth-center") continue;
    const target = resolve(distDir, entry.name);
    const destination = resolve(previewAssetsDir, entry.name);
    if (entry.isDirectory()) {
      await symlink(target, destination, process.platform === "win32" ? "junction" : "dir");
    } else {
      try {
        await link(target, destination);
      } catch {
        await copyFile(target, destination);
      }
    }
  }
  await symlink(
    previewAuthAssetsDir,
    resolve(previewAssetsDir, "auth-center"),
    process.platform === "win32" ? "junction" : "dir",
  );
}

await configure(port);
await seed(env, { preview: true });
await mountPreviewAssets();
await configurePreview(port, { assetsDir: previewAssetsDir });

const origin = `http://localhost:${port}`;
console.log(`\n本地构建预览已就绪：${origin}`);
console.log(`快捷本地管理员登录：${origin}/auth/login?fixture=admin`);
console.log(`提示：请使用 localhost（不要用 127.0.0.1），按 Ctrl+C 退出。\n`);

const controller = new AbortController();
process.once("SIGINT", () => controller.abort());
process.once("SIGTERM", () => controller.abort());
try {
  await run(
    [
      "wrangler",
      "dev",
      "--local",
      "--ip",
      "127.0.0.1",
      "--port",
      String(port),
      "--persist-to",
      persist,
      "--config",
      previewSiteConfig,
      "--config",
      previewAuthConfig,
      "--config",
      previewApiConfig,
    ],
    { env, signal: controller.signal },
  );
} catch (error) {
  if (!controller.signal.aborted) throw error;
}
