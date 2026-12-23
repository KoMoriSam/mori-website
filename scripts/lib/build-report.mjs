import { appendFileSync } from "node:fs";
import { stripVTControlCharacters, styleText } from "node:util";

const taskNames = {
  smart: {
    restore: "恢复快照", content: "内容准备", render: "站点渲染", indexes: "索引整理", snapshot: "保存快照",
    "seal unchanged build": "封存未变更的构建", "include public content": "纳入公开内容",
    "seal content and verify public assets": "封存内容并校验公开资源", "build mode": "构建模式", "build attempt": "尝试构建", build: "构建",
  },
  lock: { "acquire local lock": "获取本地构建锁" },
  inputs: { "website commit": "读取网站提交", "scan website files": "扫描网站文件", "hash website files": "计算网站文件指纹" },
  inventory: { "scan files": "扫描产物文件", "hash files": "计算产物文件指纹" },
  restore: {
    "read publication marker": "读取发布标记", "read snapshot metadata": "读取快照元数据", "retrieve archive": "获取快照归档", "verify archive SHA-256": "校验归档指纹",
    "remove old directories": "清理旧产物目录", "extract archive": "解压快照归档", "validate restored structure": "校验快照结构", snapshot: "快照",
  },
  snapshot: {
    "compress archive": "压缩快照归档", "hash archive": "计算归档指纹", "store archive": "保存快照归档",
    "verify uploaded archive": "校验已上传的归档", "store latest metadata": "保存最新快照元数据",
  },
  command: {
    "build/static-assets": "准备静态资源", "build/licenses": "生成许可信息", "build/images": "处理站点图片",
    "build/routes": "生成路由", "build/rss": "生成订阅源", "build/prerender": "预渲染页面",
    "build/pagefind": "生成搜索索引", "build/sitemap": "生成站点地图", "build/prune-assets": "整理发布资源",
    "release/changelog": "生成更新日志",
  },
  version: {
    "build configuration": "构建配置", "acquire build lock": "获取构建锁", "resolve pinned inputs": "解析构建输入",
    "install locked dependencies": "安装锁定的依赖", "check existing Worker versions": "检查已有 Worker 版本",
    "input fingerprint": "输入指纹", "native version": "Worker 版本", "include sealed public content": "纳入公开内容",
    "sync private novel objects": "同步私有小说", "upload Worker version": "上传 Worker 版本",
  },
  content: {
    blog: "博客内容", novel: "小说内容", "blog check source commit": "检查博客提交", "novel check source commit": "检查小说提交",
    "blog prepare source": "准备博客源", "novel prepare source": "准备小说源",
    "blog clone": "克隆博客仓库", "novel clone": "克隆小说仓库", "blog checkout": "检出博客内容", "novel checkout": "检出小说内容",
    "copy reused blog export": "复制缓存的博客内容", "export blog": "导出博客", "copy blog export": "复制博客导出内容",
    "copy reused novel export": "复制缓存的小说内容", "generate novel catalog": "生成小说目录", "copy novel export": "复制小说导出内容",
    "prepare Kaiming release": "准备开明字体", "remove previous content tree": "清理旧内容目录",
    "copy prepared content tree": "复制构建内容", "remove disposable source checkouts": "清理临时内容检出目录",
  },
  vite: { "compile client bundle": "编译前端", "compile SSR bundle": "编译 SSR", "client and SSR bundles": "前端与 SSR 编译产物" },
  ssg: {
    "load SSR bundle": "加载 SSR 产物", "load application routes": "加载应用路由", "load rendering dependencies": "加载渲染依赖",
    "page invalidation": "预渲染计划", "render pages and write HTML": "预渲染页面并写入 HTML",
  },
  images: { "scan originals": "扫描原始图片", "generate or reuse variants": "生成或复用图片变体", "responsive variants": "响应式图片", "site image manifest": "站点图片清单" },
  rss: { "load MathJax renderer": "加载 MathJax", "render feed entries": "渲染订阅条目", "write feed and cache": "保存订阅源与缓存" },
  pagefind: {
    "read public documents": "解析公开搜索文档", "read private novel documents": "解析私域小说搜索文档",
    "public records": "公开搜索文档", "private novel records": "私域小说搜索文档",
    "add public records": "添加公开搜索记录", "add private novel records": "添加私域小说搜索记录",
    "write public index": "写入公开搜索索引", "write private novel index": "写入私域小说搜索索引",
    "measure public index": "统计公开搜索索引", "measure private novel index": "统计私域小说搜索索引", "clear private index": "清理私域小说搜索索引",
  },
  deploy: {
    "novel release manifest": "小说发布清单", "sync novel objects": "同步小说对象", "store novel release manifest": "保存小说发布清单",
    "verify novel release": "校验小说发布", "upload legacy public content version": "上传遗留公开内容版本", "check Worker package": "检查 Worker 部署包",
    "read active website deployment": "读取当前网站部署", "stage website version at 0%": "暂存候选版本（0% 流量）",
    "verify candidate with no public traffic": "预检候选版本", "switch traffic to verified version": "切换流量至已校验版本",
    "verify production website": "校验生产网站", "restore previous website version": "恢复上一网站版本",
    "verify already active website version": "校验当前网站版本", "production website": "生产部署",
  },
  release: { "sync changelog": "同步更新日志" },
};

const reasons = {
  "inputs unchanged": "输入未变更",
  "application inputs changed": "应用输入有变更",
  "missing snapshot": "缺少快照",
  "full build requested": "指定全量构建",
  "exported content changed": "内容文件有变更",
  "exported content unchanged": "内容无变更",
  "previous content commit could not be verified": "无法校验上次内容提交",
  "source commit unchanged": "源提交未变更",
  "source requires export": "需要重新导出",
  "no reusable export": "没有可复用的导出",
  "invalid snapshot metadata": "快照元数据无效",
  "incompatible version record": "快照版本记录不兼容",
  "snapshot archive missing": "快照归档缺失",
  "snapshot checksum mismatch": "快照校验和不匹配",
  "invalid snapshot directory": "快照目录无效",
  "invalid snapshot file type": "快照文件类型无效",
  "invalid snapshot manifest": "快照清单无效",
  "snapshot has missing or invalid site, renderer or content files": "站点、渲染器或内容文件缺失或无效",
  "explain or dry-run mode": "预演模式",
  "incremental build uses snapshot bundles": "复用快照中的前端与 SSR 编译产物",
  "incremental build reuses compiled assets": "增量构建复用编译资源",
  "revision already verified": "已校验更新日志版本",
  "build output unchanged": "构建产物无变更",
};
const modes = { FULL: "全量构建", INCREMENTAL: "增量构建", SKIPPED: "跳过构建" };
const short = (value, length = 8) => value?.slice(0, length);
const taskName = ({ stage, task }) => taskNames[stage]?.[task] ?? task;
const reasonName = (reason) => reasons[reason] ?? reason;
const activeTasks = [];
let lineVisible = false;

function isInteractive() {
  return process.stdout.isTTY && process.env.TERM !== "dumb" && !process.env.CI && process.env.WORKERS_CI !== "1";
}

export function formatDuration(ms) {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${Number((ms / 1000).toFixed(1))}s`;
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GiB`;
}

// Unicode wide/fullwidth ranges and emoji occupy two display columns.
function characterWidth(character) {
  if (/\p{Mark}|\p{Default_Ignorable_Code_Point}/u.test(character)) return 0;
  const code = character.codePointAt(0);
  return code >= 0x1100 && (code <= 0x115f || code === 0x2329 || code === 0x232a ||
    (code >= 0x2e80 && code <= 0xa4cf) || (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) || (code >= 0xfe10 && code <= 0xfe6f) ||
    (code >= 0xff00 && code <= 0xff60) || (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x1f300 && code <= 0x1faff) || (code >= 0x20000 && code <= 0x3fffd)) ? 2 : 1;
}

function truncateLine(line, columns) {
  let width = 0;
  let result = "";
  for (const character of stripVTControlCharacters(line)) {
    width += characterWidth(character);
    if (width > columns) return result;
    result += character;
  }
  return result;
}

function clearActiveLine() {
  if (!lineVisible) return;
  process.stdout.write("\r\x1b[2K");
  lineVisible = false;
}

const colors = { "✓": "green", "×": "red", "!": "yellow", "…": "cyan", "▸": "cyan" };
function print(line) {
  clearActiveLine();
  const clean = stripVTControlCharacters(line).replace(/[\r\n]+/g, " ");
  const symbol = clean[0];
  console.log(isInteractive() && colors[symbol]
    ? styleText(colors[symbol], symbol) + clean.slice(1) : clean);
}

export function buildWarn(message) {
  print(`! ${message}`);
}

function progress(record) {
  const { completed, total, attempt, maxAttempts, documents, bytes } = record;
  const parts = [];
  if (total !== undefined && completed !== undefined)
    parts.push(`${completed}/${total} (${total ? Math.round(completed / total * 100) : 100}%)`);
  else if (documents !== undefined) parts.push(`${documents} 篇文档`);
  else if (completed !== undefined) parts.push(`已处理 ${completed}`);
  if (attempt !== undefined) parts.push(`第 ${attempt}${maxAttempts ? "/" + maxAttempts : ""} 次尝试`);
  if (bytes !== undefined) parts.push(formatBytes(bytes));
  return parts.join(" · ");
}

function taskResult(record) {
  const summary = progress(record);
  return summary ? `（${summary}）` : "";
}

function waiting(record) {
  const name = record.stage === "version" && record.task === "acquire build lock" ? "等待构建锁" : taskName(record);
  const current = progress(record);
  const time = `已用 ${formatDuration(record.elapsedMs)}`;
  return current ? `${name}（${current} · ${time}）` : `${name} · ${time}`;
}

export function formatBuildMode(mode, reason) {
  return `${modes[mode] ?? mode}${reason ? `（${reasonName(reason)}）` : ""}`;
}

export function formatProfileEvent(record) {
  const { stage, task, event, reason, versionId, elapsedMs, durationMs } = record;
  const name = taskName(record);
  const duration = elapsedMs ?? durationMs;
  const time = duration === undefined ? "" : ` · ${formatDuration(duration)}`;
  switch (`${stage}/${task}/${event}`) {
    case "version/input fingerprint/miss": {
      const sources = record.sources.map(({ repository, commit, release }) =>
        commit ? `${repository.split("/").at(-1)} ${short(commit, 7)}` : `Kaiming ${release}`);
      return `• 输入已变更（指纹 ${short(record.fingerprint)} · 网站 ${short(record.websiteCommit, 7)}${sources.length ? " · " + sources.join(" · ") : ""}）`;
    }
    case "version/input fingerprint/skip": return `✓ 输入未变更，复用已有版本 ${short(versionId)}`;
    case "version/native version/reuse": return `✓ 复用已有 Worker 版本 ${short(versionId)}`;
    case "version/native version/ready": return `✓ 新 Worker 版本已就绪 ${short(versionId)}`;
    case "version/build configuration/skip": return `! 检测到未使用的构建变量（建议从 Workers Builds 移除）：${record.variables.join(", ")}`;
    case "restore/snapshot/rejected": return `! 快照不可用（${reasonName(reason)}），将执行全量构建`;
    case "content/blog/decision":
    case "content/novel/decision": return `• ${name}：${record.cache === "hit" ? "复用缓存" : "需要重新导出"} (${short(record.commit, 7)})`;
    case "smart/build mode/decision": {
      const explanation = record.mode === "INCREMENTAL" ? `变更 ${record.changedFiles} 个内容文件` : reasonName(reason);
      return `• 构建模式：${formatBuildMode(record.mode)}（${explanation}${record.snapshotHit ? "，已恢复快照 " + formatBytes(record.restoredBytes) : ""}）`;
    }
    case "vite/client and SSR bundles/skip": return reason === "explain or dry-run mode" ? "– 预演模式，跳过前端编译" : "– 复用快照中的前端与 SSR 编译产物";
    case "ssg/page invalidation/summary": return `• 预渲染计划：共 ${record.totalPages} 页（需更新 ${record.regenerate} 页，复用 ${record.reuse} 页${record.remove ? "，移除 " + record.remove + " 页" : ""}）`;
    case "images/site image manifest/reuse": return `– 复用站点图片清单（${record.originals} 张）`;
    case "images/responsive variants/summary": return `✓ 响应式图片：共 ${record.originals} 张（复用 ${record.hits}，新编码 ${record.misses} / ${record.encoded} 个变体）${time}`;
    case "pagefind/public records/summary":
    case "pagefind/private novel records/summary": return `• ${name}：${record.documents} 篇（缓存命中 ${record.hits}，新解析 ${record.misses}）→ ${record.records} 条记录`;
    case "deploy/novel release manifest/reuse": return `– 小说发布清单已存在（${short(record.version)}），核对缺失对象`;
    case "deploy/production website/verified": return `✓ 生产部署已确认（版本 ${short(versionId)}）`;
    case "release/sync changelog/skip": return "– 更新日志无变化，跳过同步";
    case "smart/build/success": return `✓ 构建完成${time}`;
    case "smart/build/error": return `× 构建未完成 · 已用 ${formatDuration(elapsedMs)}`;
  }
  switch (event) {
    case "start": return `▸ ${name}`;
    case "heartbeat": return `… ${waiting(record)}`;
    case "finish":
    case "success": return `✓ ${name}${taskResult(record)}${time}`;
    case "error":
    case "failure": return `× ${name} 失败${time}`;
    case "skip":
    case "reuse": return `– ${name}${reason ? "（" + reasonName(reason) + "）" : ""}${time}`;
    case "rejected": return `! ${name}不可用${reason ? "（" + reasonName(reason) + "）" : ""}${time}`;
    default: return `• ${name}${reason ? "（" + reasonName(reason) + "）" : taskResult(record)}${time}`;
  }
}

function recordEvent(stage, task, event, details) {
  const record = { time: new Date().toISOString(), stage, task, event, ...details };
  if (process.env.SSG_BUILD_PROFILE)
    appendFileSync(process.env.SSG_BUILD_PROFILE, JSON.stringify(record) + "\n");
  return record;
}

export function buildEvent(stage, task, event, details = {}) {
  clearActiveLine();
  const record = recordEvent(stage, task, event, details);
  if (stage !== "smart" || task !== "build" || event !== "success")
    print(formatProfileEvent(record));
}

export async function observeBuild(stage, task, action, details = {}, options = {}) {
  const { mode = "milestone", header = false, summaryFollows = false, heartbeat = true } = options;
  const start = performance.now();
  const status = { ...details };
  const elapsed = () => Math.round(performance.now() - start);
  const emit = (event, extra = {}) => recordEvent(stage, task, event, { ...status, ...extra, elapsedMs: elapsed() });
  const interactive = isInteractive();
  const state = {};
  const isActive = () => activeTasks.at(-1) === state;
  let surfaced = false;
  let spinner = 0;
  const heartbeatInterval = mode === "passthrough" ? 15_000 : 10_000;
  let nextHeartbeat = heartbeatInterval;
  let nextFrame = mode === "silent" ? 400 : 0;
  clearActiveLine();
  activeTasks.push(state);
  const initial = emit("start");
  if (mode === "passthrough" || mode === "group" && header)
    print(formatProfileEvent(initial));
  const canPulse = heartbeat && mode !== "group";
  function emitHeartbeat() {
    const ms = elapsed();
    if (!canPulse || !isActive() || ms < nextHeartbeat) return;
    nextHeartbeat = (Math.floor(ms / heartbeatInterval) + 1) * heartbeatInterval;
    const record = emit("heartbeat");
    if (!interactive) {
      surfaced = true;
      print(formatProfileEvent(record));
    }
  }
  const pulse = canPulse ? setInterval(emitHeartbeat, heartbeatInterval) : undefined;
  pulse?.unref();

  function draw() {
    const ms = elapsed();
    if (!isActive() || ms < nextFrame) return;
    nextFrame = ms + 120;
    const symbol = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"[spinner++ % 10];
    const label = waiting({ stage, task, ...status, elapsedMs: ms });
    const line = truncateLine(`${symbol} ${label}`, Math.max(0, (process.stdout.columns || 80) - 1));
    clearActiveLine();
    process.stdout.write(styleText("cyan", line));
    lineVisible = true;
  }
  const animate = interactive && heartbeat && (mode === "milestone" || mode === "silent");
  let animation;
  const startAnimation = () => {
    draw();
    animation = setInterval(draw, 120);
    animation.unref();
  };
  const activation = animate && mode === "silent" ? setTimeout(startAnimation, 400) : undefined;
  activation?.unref();
  if (animate && mode === "milestone") startAnimation();
  try {
    const result = await action((progress) => {
      Object.assign(status, progress);
      // Synchronous work can only report between batches, before timers resume.
      emitHeartbeat();
      if (animate) draw();
      return status;
    });
    clearActiveLine();
    const finished = emit("finish");
    if (!summaryFollows && (mode === "milestone" || mode === "passthrough" || surfaced)) {
      print(mode === "milestone" ? formatProfileEvent(finished)
        : `✓ ${taskName(finished)} · ${formatDuration(finished.elapsedMs)}`);
    }
    return result;
  } catch (error) {
    clearActiveLine();
    print(formatProfileEvent(emit("error", { code: error.code || error.exitCode || error.name })));
    throw error;
  } finally {
    clearInterval(pulse);
    clearTimeout(activation);
    clearInterval(animation);
    activeTasks.splice(activeTasks.indexOf(state), 1);
  }
}
