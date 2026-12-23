import { createHash } from "node:crypto";
import dotenv from "dotenv";
import { access, readFile } from "node:fs/promises";
import { run } from "./commands.mjs";
import { git } from "./project-state.mjs";
import { readWorkerConfig } from "./worker-config.mjs";
import { readReleaseFiles } from "../release/changelog-content.mjs";
import { prepareRelease } from "../release/changelog.mjs";
import { sameChangelog } from "../../shared/changelog.js";

export async function releasePlan({ gitCommand = git, readEntries = readReleaseFiles, prepare = prepareRelease, readDraft = readFile,
  exists = path => access(path).then(() => true, () => false) } = {}) {
  const entries = await readEntries();
  const draft = entries.find(({ release }) => release.status === "draft");
  if (!draft) throw new Error("请先创建有效的下一版本草稿。");
  const version = draft.release.version;
  await prepare(version, { dryRun: true });
  const file = "changelog/releases/" + version + ".md";
  if (await gitCommand("branch", "--show-current") !== "main") throw new Error("请切换到 main 分支后发布。");
  await gitCommand("fetch", "--no-tags", "origin", "refs/heads/main:refs/remotes/origin/main", "refs/heads/production:refs/remotes/origin/production");
  const head = await gitCommand("rev-parse", "HEAD");
  const remote = await gitCommand("rev-parse", "origin/main");
  const production = await gitCommand("rev-parse", "origin/production");
  await gitCommand("merge-base", "--is-ancestor", remote, head).catch(() => { throw new Error("远程 main 已变化，请先同步并处理分支差异。"); });
  if (await gitCommand("diff", "--name-only", "--diff-filter=U")) throw new Error("存在未解决的合并冲突。");
  for (const name of ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply"]) {
    const path = await gitCommand("rev-parse", "--git-path", name);
    if (await exists(path)) throw new Error("Git 操作尚未完成，请先完成或取消当前操作。");
  }
  const changes = (await gitCommand("status", "--porcelain=v1", "-z")).split("\0").filter(Boolean);
  if (changes.some(change => change.slice(3) !== file || /[URC]/.test(change.slice(0, 2))))
    throw new Error("工作区存在草稿以外的修改、暂存内容或冲突，请先处理这些文件。");
  if (changes.some(change => /^[AM][MD]/.test(change))) throw new Error("草稿存在部分暂存，请先整理草稿暂存状态。");
  const base = await gitCommand("merge-base", production, head);
  const commits = await gitCommand("log", "--oneline", base + ".." + head);
  const diff = await gitCommand("diff", "--stat", base, "HEAD");
  if (!changes.length && head === remote) throw new Error("草稿已在远程 main 中，请查看发布进度。");
  const draftChanged = (await gitCommand("diff", "--name-only", base, "HEAD", "--", file)) || changes.length;
  if (!draftChanged) throw new Error("草稿未发生可触发发布的变更。");
  const digest = createHash("sha256").update(await readDraft(file)).digest("hex");
  return { version, file, head, remote, production, commits, diff, changes, digest };
}

export async function publishNext(plan, { readPlan = releasePlan, command = run, log = console.log } = {}) {
  const current = await readPlan();
  if (JSON.stringify(current) !== JSON.stringify(plan)) throw new Error("发布范围已变化，请重新确认。");
  if (plan.changes.length) {
    if (plan.changes.some(change => change.startsWith("??"))) await command(["git", "add", "--", plan.file], { env: process.env });
    await command(["git", "commit", "--only", "-m", "chore: 准备 " + plan.version + " 发布草稿", "--", plan.file], { env: process.env });
  }
  const readGit = (...args) => command(["git", ...args], { env: process.env, capture: true, rawOutput: args.includes("-z") });
  const authorized = await readGit("rev-parse", "HEAD");
  if (await readGit("branch", "--show-current") !== "main" || await readGit("status", "--porcelain=v1", "-z"))
    throw new Error("提交后工作区或分支发生变化，尚未推送。");
  if (plan.changes.length) {
    const parent = await readGit("rev-parse", authorized + "^");
    const paths = (await readGit("diff", "--name-only", "-z", plan.head, authorized)).split("\0").filter(Boolean);
    if (parent !== plan.head || paths.length !== 1 || paths[0] !== plan.file)
      throw new Error("提交内容超出已确认范围，尚未推送。");
  } else if (authorized !== plan.head) {
    throw new Error("发布提交已变化，尚未推送。");
  }
  const requested = await command(["node", "scripts/release/pending-release.mjs", "origin/production", plan.remote], { capture: true });
  if (requested !== plan.version || await readGit("rev-parse", "HEAD") !== authorized)
    throw new Error("当前提交无法触发现有自动发版工作流或提交已变化，尚未推送。");
  await command(["git", "push", "origin", authorized + ":refs/heads/main"], { env: process.env });
  log("已推送发版草稿。正式上线状态请查看发布进度。");
}

async function githubStatus() {
  const runGh = async args => JSON.parse(await run(["gh", ...args], {
    capture: true, signal: AbortSignal.timeout(15000),
  }));
  const runs = await runGh(["run", "list", "--workflow", "release.yml", "--limit", "5",
    "--json", "databaseId,status,conclusion,headSha,displayTitle,url,createdAt"]);
  if (!runs.length) return ["暂无发布工作流记录"];
  const details = await Promise.all(runs.map(item => runGh(["run", "view", String(item.databaseId), "--json", "jobs"])));
  const index = details.findIndex((detail, i) => runs[i].status !== "completed" ||
    detail.jobs.some(job => job.steps?.some(phase => phase.name.includes("正式版本") && phase.conclusion !== "skipped")));
  const selected = runs[Math.max(index, 0)];
  const phases = details[Math.max(index, 0)].jobs.flatMap(job => job.steps || []);
  return [
    selected.createdAt + " · " + selected.status + " · " + (selected.conclusion || "处理中") + " · " + selected.url,
    ...phases.filter(phase => /发布请求|原子推送|待发布版本/.test(phase.name))
      .map(phase => phase.name + " · " + phase.status + " · " + (phase.conclusion || "待确认")),
  ];
}

async function remoteBranches() {
  const value = await run(["git", "ls-remote", "--heads", "origin", "main", "production"], {
    env: process.env, capture: true, signal: AbortSignal.timeout(15000),
  });
  const refs = Object.fromEntries(value.split("\n").map(line => {
    const [sha, ref] = line.split(/\s+/); return [ref?.replace("refs/heads/", ""), sha];
  }));
  if (!refs.production) throw new Error("未找到远程 production");
  return refs;
}

async function cloudflareBuilds(versionIds) {
  const env = { ...process.env };
  dotenv.config({ path: [".env.production", ".env"], processEnv: env, quiet: true });
  const token = env.CLOUDFLARE_API_TOKEN;
  if (!token) throw new Error("当前终端没有可用于 Workers Builds 查询的 CLOUDFLARE_API_TOKEN");
  const config = await readWorkerConfig();
  const request = async path => {
    const response = await fetch("https://api.cloudflare.com/client/v4/accounts/" + config.account_id + path, {
      headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(15000),
    });
    const payload = await response.json();
    if (!response.ok || !payload.success) throw new Error("Workers Builds 查询失败 · HTTP " + response.status);
    return payload.result;
  };
  const scripts = await request("/workers/scripts");
  const tag = scripts.find(script => script.id === config.name)?.tag;
  if (!tag) throw new Error("找不到网站 Worker 的 script_tag");
  const builds = await request("/builds/workers/" + encodeURIComponent(tag) + "/builds");
  const linked = versionIds.length ? await request("/builds/builds?version_ids=" + encodeURIComponent(versionIds.join(","))) : { builds: {} };
  return { builds: builds.filter(build => build.build_trigger_metadata?.branch === "production"), linked: linked.builds };
}

async function publicRelease() {
  const origin = "https://komori.cc";
  const get = async (path, method = "GET") => {
    const response = await fetch(origin + path, { method, cache: "no-store", signal: AbortSignal.timeout(12000), redirect: "error" });
    if (!response.ok) throw new Error(path + " HTTP " + response.status);
    return response;
  };
  const [versionId, website, api, homepage] = await Promise.all([
    get("/api/version").then(response => response.json()),
    get("/changelog.json").then(response => response.json()),
    get("/api/changelog").then(response => response.json()),
    get("/"),
  ]);
  const html = await homepage.text();
  const entry = html.match(/<script\b[^>]*\btype="module"[^>]*\bsrc="(\/(?!\/)[^"?#]+\.js)"/u)?.[1];
  if (!entry || !homepage.headers.get("content-type")?.includes("text/html")) throw new Error("正式首页未返回有效构建");
  const asset = await get(entry, "HEAD");
  if (!asset.headers.get("content-type")?.includes("javascript")) throw new Error("首页入口脚本响应无效");
  return { versionId: versionId.version, website: website.items[0]?.version, api: api.items[0]?.version,
    synced: sameChangelog(website, api) };
}

export async function productionStatus() {
  console.log("查询时间 " + new Date().toLocaleString());
  let failures = 0;
  async function query(label, action) {
    try { return await action(); }
    catch (error) { failures++; console.log(label + " · 未确认 · " + error.message); return null; }
  }
  const [github, branches, deployment, uploaded, online] = await Promise.all([
    query("GitHub Actions", githubStatus),
    query("production 分支", remoteBranches),
    query("Cloudflare 流量", async () => JSON.parse(await run(["wrangler", "deployments", "status", "--config", "wrangler.jsonc", "--json"],
      { capture: true, signal: AbortSignal.timeout(15000) }))),
    query("Worker 版本上传", async () => JSON.parse(await run(["wrangler", "versions", "list", "--config", "wrangler.jsonc", "--json"],
      { capture: true, signal: AbortSignal.timeout(15000) }))),
    query("最终线上验证", publicRelease),
  ]);
  if (github) for (const line of github) console.log("GitHub Actions · " + line);
  if (branches) console.log("production · " + branches.production + "\nmain · " + branches.main);
  const versions = deployment?.versions || [];
  const latestUpload = uploaded?.at(-1);
  if (latestUpload) console.log("最近上传 Worker 版本 · " + latestUpload.id + " · " + latestUpload.metadata.created_on);
  const builds = await query("Cloudflare Workers Builds", () => cloudflareBuilds([...new Set([...versions.map(version => version.version_id), ...(latestUpload ? [latestUpload.id] : [])])]));
  if (builds) {
    const latest = builds.builds.find(build => build.build_trigger_metadata.commit_hash === branches?.production);
    if (latest) console.log("Cloudflare 构建 · " + latest.status + " · " + (latest.build_outcome || "处理中") + " · " + latest.build_uuid);
    else console.log("Cloudflare 构建 · 当前 production 提交暂无可确认的构建记录");
  }
  for (const version of versions) {
    const linked = builds?.linked?.[version.version_id];
    console.log("Worker 版本 · " + version.version_id + " · 流量 " + version.percentage + "%" +
      (linked?.build_trigger_metadata?.commit_hash ? " · 提交 " + linked.build_trigger_metadata.commit_hash : " · 来源提交未确认"));
  }
  if (online) {
    console.log("正式网站 · v" + online.website + " · Worker " + online.versionId);
    console.log("更新日志同步 · " + (online.synced ? "一致" : "待同步") + " · API v" + online.api);
    const active = versions.find(version => version.percentage === 100);
    const deployedCommit = builds?.linked?.[active?.version_id]?.build_trigger_metadata?.commit_hash;
    if (active?.version_id === online.versionId && deployedCommit === branches?.production && Boolean(deployedCommit) && online.synced)
      console.log("最终线上验证 · 当前 production 构建已生效、首页和更新日志已验证");
    else { console.log("最终线上验证 · 尚未确认当前 production 全部生效"); failures++; }
  }
  if (failures) throw new Error(failures + " 项发布状态尚未确认");
}
