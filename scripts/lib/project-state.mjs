import { access, readFile, readdir, stat, mkdir, rename, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createConnection } from "node:net";
import { run } from "./commands.mjs";
import { readReleaseFiles } from "../release/changelog-content.mjs";
import { MANIFEST_PATH, SITE_RECEIPT_PATH } from "../build/content.mjs";
import { testOrigin } from "../../shared/test-preview.js";
import { formatBuildMode, formatProfileEvent } from "./build-report.mjs";

export const git = (...args) => run(["git", ...args], { capture: true, rawOutput: args.includes("-z"), env: process.env });
const paths = (value) => value.split("\0").filter(Boolean);
async function optionalJson(file) {
  try { return JSON.parse(await readFile(file, "utf8")); }
  catch (error) {
    if (error.code !== "ENOENT") console.warn(file + ": " + error.message);
    return null;
  }
}

export async function projectState() {
  const { name, version } = JSON.parse(await readFile("package.json", "utf8"));
  const [branch, commit, status, releases, manifest, receipt, history, snapshot] = await Promise.all([
    git("branch", "--show-current"), git("rev-parse", "HEAD"),
    git("status", "--porcelain=v1", "-z"),
    readReleaseFiles({ allowDraftPlaceholders: true }).catch(error => ({ error: error.message })),
    optionalJson(MANIFEST_PATH), optionalJson(SITE_RECEIPT_PATH), recentBuildSummary(), optionalJson(".tmp/site-snapshots/latest.json"),
  ]);
  const upstream = branch ? await git("for-each-ref", "--format=%(upstream:short)", "refs/heads/" + branch) : "";
  const divergence = upstream ? await git("rev-list", "--left-right", "--count", "HEAD..." + upstream).then(value => value.split(/\s+/)).catch(error => { console.warn("无法读取跟踪分支状态：" + error.message); return null; }) : null;
  const draft = Array.isArray(releases) ? releases.find(({ release }) => release.status === "draft")?.release.version : null;
  const exists = await access("dist/index.html").then(() => true, () => false);
  const snapshotAvailable = Boolean(snapshot?.schema === 3 && snapshot.id && snapshot.archiveHash && await access(".tmp/site-snapshots/" + snapshot.id + ".tar.gz").then(() => true, () => false));
  const valid = exists && manifest?.buildId && manifest.buildId === receipt?.buildId && manifest.websiteCommit === receipt.websiteCommit;
  return { name, version, branch: branch || "(detached)", commit, dirty: Boolean(status), divergence, draft,
    draftError: releases.error, build: !valid ? "缺少完整构建" : status || receipt.websiteCommit !== commit ? "需要检查更新" : "构建与当前提交一致",
    snapshotAvailable, buildPresent: Boolean(valid), previewReady: Boolean(valid && !status && receipt.websiteCommit === commit), report: history };
}

async function latestBuildReport() {
  const directory = ".tmp/build-profiles";
  let names;
  try { names = await readdir(directory); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
  const files = await Promise.all(names.filter(name => name.endsWith(".ndjson")).map(async name => {
    const path = directory + "/" + name;
    return { path, time: (await stat(path)).mtimeMs };
  }));
  return files.sort((a, b) => b.time - a.time)[0]?.path || null;
}

async function recentBuildSummary() {
  try {
    const file = await latestBuildReport();
    if (!file) return "暂无构建性能报告";
    const lines = (await readFile(file, "utf8")).trim().split("\n").map(line => JSON.parse(line));
    const decision = lines.findLast(event => event.stage === "smart" && event.event === "decision");
    const completed = lines.findLast(event => event.stage === "smart" && event.task === "build");
    return "最近构建报告 · " + (decision?.mode ? formatBuildMode(decision.mode) : "未知构建方式") + " · " +
      (completed?.event === "success" ? "成功" : completed ? "失败" : "结果未确认") +
      (completed?.time ? " · " + new Date(completed.time).toLocaleString() : "");
  } catch (error) { return "最近构建报告读取失败：" + error.message; }
}
export async function showBuildReport() {
  const file = await latestBuildReport();
  if (!file) { console.log("暂无构建性能报告。"); return; }
  console.log(file);
  const lines = (await readFile(file, "utf8")).trim().split("\n").map(line => JSON.parse(line));
  for (const event of lines.filter(event => ["finish", "error", "rejected", "success", "failure", "decision"].includes(event.event)))
    console.log(formatProfileEvent(event));
}

export async function portInUse(port) {
  const connect = host => new Promise(resolve => {
    const socket = createConnection({ port, host });
    const finish = value => { socket.destroy(); resolve(value); };
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
    socket.setTimeout(500, () => finish(false));
  });
  return (await Promise.all([connect("127.0.0.1"), connect("::1")])).some(Boolean);
}

export async function changedFiles() {
  const local = await Promise.all([git("diff", "--name-only", "-z", "HEAD"), git("ls-files", "--others", "--exclude-standard", "-z")]);
  const branch = await git("branch", "--show-current");
  const upstream = branch ? await git("for-each-ref", "--format=%(upstream:short)", "refs/heads/" + branch) : "";
  if (!upstream) return null;
  try {
    const committed = await git("diff", "--name-only", "-z", upstream + "...HEAD");
    return [...new Set([...local.flatMap(paths), ...paths(committed)])];
  } catch (error) { console.warn("无法计算改动范围：" + error.message); return null; }
}

export function checkTargets(files) {
  if (!files || files.some(file => /^(shared\/|scripts\/|src\/(?:core|ui|shell|router)\/|workers\/lib\/|package|pnpm|vite|wrangler|eslint|projectStructure|\.github)/.test(file)))
    return ["all"];
  const targets = new Set(["structure"]);
  for (const file of files) {
    if (file.startsWith("src/i18n/")) targets.add("i18n-all");
    else if (/^(src\/features\/(?:account|auth|admin|comments)|src\/auth-center|workers\/auth|workers\/api\/(?:admin|comments)|migrations)/.test(file)) targets.add("auth-dev");
    else if (/^(src\/features\/(?:blog|reader|novel|markdown|search)|mock\/)/.test(file)) targets.add("content");
    else if (/^(src\/features\/games|workers\/api\/games)/.test(file)) targets.add("games-all");
    else if (/^(src\/features\/(?:tools|kaiming)|src\/assets)/.test(file)) targets.add("tools");
    else if (/^(changelog\/|announcements\/)/.test(file)) targets.add("release");
    else if (!/^(README|AGENTS|REPO_OVERVIEW)/.test(file)) return ["all"];
    if (file.startsWith("src/")) targets.add("i18n-all");
  }
  return [...targets];
}

const receiptPath = ".tmp/menu-test-deployments.json";
const targetPatterns = {
  site: /^(src\/|workers\/website\/|workers\/lib\/|shared\/|public\/|assets\/|mock\/|scripts\/|changelog\/|wrangler|vite|package|pnpm|index\.html)/,
  auth: /^(workers\/auth\/|workers\/lib\/|shared\/|src\/(?:auth-center|features\/auth|core|ui|assets|i18n)\/|migrations\/auth\/|wrangler|scripts\/|vite|package|pnpm|auth\.html)/,
  api: /^(workers\/api\/|workers\/lib\/|shared\/|assets\/home-slides\/|migrations\/analytics\/|changelog\/|wrangler|scripts\/|package|pnpm)/,
};
export async function testFingerprints() {
  const files = [...new Set(paths(await git("ls-files", "--cached", "--others", "--exclude-standard", "-z")))].sort();
  const hashes = Object.fromEntries(Object.keys(targetPatterns).map(target => [target, createHash("sha256")]));
  for (const file of files) {
    const targets = Object.keys(targetPatterns).filter(target => targetPatterns[target].test(file));
    if (!targets.length) continue;
    const content = await readFile(file).catch(error => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    for (const target of targets) {
      hashes[target].update(file + "\0").update(content ? createHash("sha256").update(content).digest() : "missing");
    }
  }
  return Object.fromEntries(Object.entries(hashes).map(([target, hash]) => [target, hash.digest("hex")]));
}
export async function suggestedTestTargets(fingerprints, { previous, verify = verifyService } = {}) {
  previous ??= await optionalJson(receiptPath);
  const targets = await Promise.all(Object.keys(targetPatterns).map(async target => {
    if (fingerprints[target] !== previous?.[target]?.fingerprint) return target;
    if (target === "site") return null;
    try {
      const deployed = await verify("test", target);
      return deployed !== previous[target].version ? target : null;
    } catch (error) {
      console.warn("无法确认上次测试部署：" + target + " · " + error.message);
      return target;
    }
  }));
  return targets.filter(Boolean);
}

const endpoints = {
  test: { api: "https://api-test.komori.cc/announcements", auth: "https://auth-test.komori.cc/api/bootstrap" },
  production: { site: "https://komori.cc/api/version", api: "https://api.komori.cc/announcements", auth: "https://auth.komori.cc/api/bootstrap" },
};
async function publicService(environment, target, signal, { request = fetch } = {}) {
  const url = endpoints[environment][target];
  const timeout = AbortSignal.timeout(12000);
  const response = await request(url, {
    headers: { Accept: "application/json" }, cache: "no-store", redirect: "manual",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (response.status >= 300 && response.status < 400) {
    throw new Error(url + " HTTP " + response.status + "，接口发生重定向");
  }
  if (!response.ok) throw new Error(url + " HTTP " + response.status);
  const contentType = response.headers.get("content-type") || "";
  if (!/^application\/(?:[\w.+-]+\+)?json(?:\s*;|$)/i.test(contentType))
    throw new Error(url + " HTTP " + response.status + "，响应类型为 " + (contentType || "未知") + "，预期 JSON");
  const data = await response.json().catch(error => {
    throw new Error(url + " HTTP " + response.status + "，JSON 响应格式无效", { cause: error });
  });
  if (target === "site" && (typeof data?.version !== "string" || !data.version)) throw new Error("网站版本接口未返回版本标识");
  if (target === "api" && !Array.isArray(data?.items)) throw new Error("公告接口响应无效");
  if (target === "auth" && !Array.isArray(data?.providers)) throw new Error("认证服务响应无效");
  return { url, status: response.status, version: data.version };
}

export async function verifyService(environment, target, options) {
  const { url, status, version } = await publicService(environment, target, undefined, options);
  let deployed = version;
  if (target !== "site") {
    const name = "mori-" + target + (environment === "test" ? "-test" : "");
    const output = await run(["wrangler", "deployments", "status", "--name", name, "--config", "wrangler." + target + ".jsonc", "--json"], {
      capture: true, signal: AbortSignal.timeout(15000),
    });
    const deployment = JSON.parse(output);
    const active = deployment.versions?.find(item => item.percentage === 100);
    if (!active) throw new Error(name + " 当前未确认单版本 100% 流量");
    deployed = active.version_id;
  }
  console.log(url + " · HTTP " + status + " · " + deployed);
  return deployed;
}

export async function remoteSummary(environment, signal) {
  const statuses = await Promise.all(Object.keys(endpoints[environment]).map(async target => {
    try {
      const result = await publicService(environment, target, signal);
      return target + " 正常" + (result.version ? " " + result.version.slice(0, 8) : "");
    } catch (error) {
      return target + " 查询失败：" + error.message;
    }
  }));
  return new Date().toLocaleTimeString() + " · " + statuses.join(" · ");
}

export async function recordTestDeployment(target, fingerprint) {
  const version = target === "site" ? undefined : await verifyService("test", target);
  const previous = await optionalJson(receiptPath) || {};
  await mkdir(".tmp", { recursive: true });
  const temporary = receiptPath + "." + process.pid + ".tmp";
  await writeFile(temporary, JSON.stringify({ ...previous,
    [target]: { fingerprint, time: new Date().toISOString(), version } }, null, 2));
  await rename(temporary, receiptPath);
  if (target === "site") console.log("测试预览站已部署，请访问 " + testOrigin + " 验收。");
}
