import { readdir } from "node:fs/promises";
import { step } from "./task-runner.mjs";
import { checkTargets, changedFiles, showBuildReport, testFingerprints, suggestedTestTargets, recordTestDeployment, verifyService } from "./project-state.mjs";
import { publishAnnouncements } from "../release/announcement.mjs";
import { releasePlan, publishNext, productionStatus } from "./release-operation.mjs";

const descriptions = {
  generate: {
    mock: "更新本地博客目录",
    assets: "准备网站图片与字体资源",
    images: "生成适合不同屏幕的图片",
    changelog: "生成网站更新日志",
    routes: "准备可直接阅读的静态页面",
    rss: "生成博客订阅源",
    licenses: "汇总项目与第三方许可",
    pagefind: "生成全站搜索索引",
    sitemap: "生成搜索引擎站点地图",
    fonts: "生成兼容传统编码的僧伽罗字体",
    lexicon: "生成英文与僧语识别词库",
    predictions: "生成僧语输入法高频联想词库",
    "pdf-glyphs": "生成 PDF 文字识别映射",
  },
  "run deploy": {
    "test-all": "一键同步全部测试环境（认证、API、D1、KV、小说/媒体桶与预览站）",
    test: "仅更新 test.dev.komori.cc 测试预览（自动同步测试小说桶）",
    "test-api": "仅更新测试 API（含 D1 迁移、测试 KV 与媒体桶同步）",
    "test-auth": "仅更新测试认证（含 D1 迁移）",
    website: "检查网站部署包（--dry-run）",
    media: "创建并同步正式公开媒体 R2 桶（mori-media）",
    content:
      "检查公开内容部署包（--dry-run）或上传兼容外链的新版本（--upload）",
    api: "发布正式 API 服务（mori-api）",
    auth: "构建认证中心、执行 D1 迁移并发布正式认证服务（mori-auth）",
  },
  check: {
    structure: "目录白名单、模块边界、循环依赖与死代码检查",
    "auth-dev": "认证与本地联调（全套）",
    content: "博客、正文渲染与订阅（全套）",
    "i18n-all": "多语言与翻译（全套）",
    "games-all": "多人游戏与规则（全套）",
    tools: "工具集与响应式图片（全套）",
    release: "构建产物、公告与发版流程（全套）",
    env: "检查 Cloudflare Worker 绑定与构建凭证",
    dev: "本地认证、站点管理、评论与小说访问",
    announcements: "公告内容与发布流程",
    avalon: "阿瓦隆规则与角色能力",
    "avalon-extensions": "阿瓦隆扩展角色",
    "avalon-knowledge": "阿瓦隆身份信息与招募",
    blog: "博客阅读与多语言版本",
    "blog-build": "博客静态页面与搜索",
    "blog-translations": "文章版本与内容一致性",
    "blog-translations-runtime": "文章语言切换与阅读导航",
    "blog-translations-ssr": "文章预渲染与语言提示",
    "build-assets": "构建资源与许可页面",
    "content-build": "内容发布与小说资源访问",
    "content-licenses": "文章版权协议",
    fogport: "雾港商纪规则与对局",
    "game-room-client": "游戏房间连接与音效",
    games: "多人房间与服务端对局",
    github: "GitHub 登录与资料读取",
    auth: "本站一等账号、密码、Passkey、第三方绑定与评论鉴权",
    admin: "站长权限、公告、用户、配置、统计与评论治理",
    "github-access": "GitHub 登录、原生评论与媒体附件",
    "github-profile": "GitHub 公开资料读取",
    i18n: "多语言界面与文案",
    "i18n-loading": "语言切换与英文回退",
    "i18n-quantities": "数量表达与页面显示",
    "i18n-runtime": "语言设置与交互状态",
    "image-contrast": "图片灯箱反色对比度计算",
    "image-converter": "图片转换",
    images: "不同屏幕下的图片显示",
    markdown: "正文渲染与样式",
    "markdown-avatars": "正文头像与资源地址",
    "markdown-styles": "正文样式",
    "markdown-xss": "正文内容安全",
    "responsive-images": "图片尺寸与动图",
    "room-dissolution": "房间关闭与退出",
    rss: "博客 RSS 订阅",
    sinhala: "僧伽罗语编码转换",
    "sinhala-documents": "僧伽罗语文档转换",
    "site-perf": "网站资源加载",
    changelog: "版本更新日志",
    "release-deploy": "发版触发、流量切换与更新日志同步",
    "z-index": "全站 z-index 层级与堆叠隔离规范",
    menu: "项目控制台与任务注册一致性",
  },
};

const script = (file, ...args) => ["node", `scripts/${file}`, ...args];
const changelog = (...args) => script("release/changelog.mjs", ...args);
const assets = script("build/static-assets.mjs");
const routes = script("build/routes.mjs");
const seedDev = script("dev/start.mjs", "seed");
const generators = {
  mock: [script("build/mock-articles.mjs")],
  assets: [assets],
  images: [script("build/images.mjs")],
  changelog: [changelog("generate")],
  routes: [routes],
  rss: [routes, script("build/rss.mjs")],
  licenses: [script("build/licenses.mjs")],
  pagefind: [script("build/pagefind.mjs")],
  sitemap: [script("build/sitemap.mjs")],
  fonts: [["python", "scripts/sinhala/generate-fonts.py"]],
  lexicon: [script("sinhala/generate-lexicon.mjs")],
  predictions: [script("sinhala/generate-predictions.mjs")],
  "pdf-glyphs": [["python", "scripts/sinhala/generate-pdf-glyphs.py"]],
};
const deployments = {
  website: [script("build/deploy.mjs", "website")],
  media: [script("release/sync-media.mjs", "--production")],
  api: [
    ["wrangler", "deploy", "--config", "wrangler.api.jsonc", "--keep-vars"],
  ],
  content: [script("build/deploy.mjs", "content")],
  auth: [
    script("build/auth-center.mjs"),
    ["wrangler", "d1", "migrations", "apply", "AUTH_DB", "--remote", "--config", "wrangler.auth.jsonc"],
    ["wrangler", "deploy", "--config", "wrangler.auth.jsonc"],
  ],
};


async function createChecks() {
  const names = (await readdir(new URL("../checks/", import.meta.url)))
    .filter((name) => name.endsWith(".mjs"))
    .map((name) => name.slice(0, -4));
  const tasks = Object.fromEntries(
    names.map((name) => [name, [script(`checks/${name}.mjs`)]]),
  );
  tasks.structure = [
    ["eslint", "src", "workers", "shared", "scripts"],
    [
      "dependency-cruiser",
      "src",
      "workers",
      "shared",
      "scripts",
      "--config",
      ".dependency-cruiser.cjs",
    ],
    ["knip"],
    script("checks/z-index.mjs"),
    script("checks/menu.mjs"),
  ];
  tasks.changelog = [changelog("check")];
  tasks.images = tasks["responsive-images"];
  tasks.avalon = ["avalon", "avalon-extensions", "avalon-knowledge"].map(
    (name) => script(`checks/${name}.mjs`),
  );
  tasks.blog = [
    "blog-translations",
    "blog-translations-runtime",
    "blog-translations-ssr",
  ].map((name) => script(`checks/${name}.mjs`));
  tasks.markdown = [
    "markdown-xss",
    "markdown-styles",
    "markdown-avatars",
  ].map((name) => script(`checks/${name}.mjs`));
  tasks.github = ["github-access", "github-profile"].map((name) =>
    script(`checks/${name}.mjs`),
  );
  tasks.games.push(script("checks/room-dissolution.mjs"));
  tasks["site-perf"].unshift(assets);
  tasks["auth-dev"] = ["env", "dev", "auth", "admin", "github-access", "github-profile"].map(
    (name) => script(`checks/${name}.mjs`),
  );
  tasks.content = [
    "blog-translations",
    "blog-translations-runtime",
    "blog-translations-ssr",
    "blog-build",
    "markdown-xss",
    "markdown-styles",
    "markdown-avatars",
    "content-licenses",
    "rss",
  ].map((name) => script(`checks/${name}.mjs`));
  tasks["i18n-all"] = [
    "i18n",
    "i18n-loading",
    "i18n-quantities",
    "i18n-runtime",
  ].map((name) => script(`checks/${name}.mjs`));
  tasks["games-all"] = [
    "games",
    "game-room-client",
    "room-dissolution",
    "avalon",
    "avalon-extensions",
    "avalon-knowledge",
    "fogport",
  ].map((name) => script(`checks/${name}.mjs`));
  tasks.tools = [
    "responsive-images",
    "image-contrast",
    "image-converter",
    "sinhala",
    "sinhala-documents",
  ].map((name) => script(`checks/${name}.mjs`));
  tasks.release = [
    changelog("check"),
    assets,
    ...[
      "announcements",
      "release-deploy",
      "build-assets",
      "content-build",
      "site-perf",
    ].map((name) => script(`checks/${name}.mjs`)),
  ];

  return tasks;
}

export const categories = [
  ["development", "开发", "本地开发与联调"],
  ["checks", "检查", "代码质量与功能回归"],
  ["build", "构建与预览", "智能构建与产物验证"],
  ["test", "测试部署", "测试站点与服务"],
  ["release", "正式发布", "版本发布与正式服务"],
  ["announcements", "公告管理", "站点公告与内容同步"],
  ["maintenance", "资源与维护", "资源生成与环境诊断"],
];

const tasks = [];
function phaseLabel(command) {
  const check = command[1]?.startsWith("scripts/checks/") ? command[1].slice(15, -4) : null;
  if (check) return descriptions.check[check] || check;
  if (command[0] === "eslint") return "目录与代码规范";
  if (command[0] === "dependency-cruiser") return "模块依赖与循环检查";
  if (command[0] === "knip") return "未使用代码与依赖检查";
  if (command[1] === "scripts/build/static-assets.mjs") return "准备网站静态资源";
  if (command[1] === "scripts/release/changelog.mjs" && command[2] === "check") return "更新日志校验";
  return command.join(" ");
}
function register(command, category, label, config = {}) {
  const { steps, append = "last", ...details } = config;
  const plan = details.plan || (args => steps.map((cmd, index) =>
    step(steps.length === 1 ? label : phaseLabel(cmd),
      [...cmd, ...(append === "all" || index === steps.length - 1 ? args : [])])));
  const task = {
    id: command.join(":"), command, category, label, description: label,
    visibility: "interactive", environment: "local", risk: "normal", ...details, plan,
  };
  tasks.push(task);
  return task;
}
const group = (command, category, label, steps, config) => register(command, category, label, { steps, ...config });
const checkGroup = new Set(["structure", "auth-dev", "content", "i18n-all", "games-all", "tools", "release"]);
const checks = await createChecks();
for (const [key, steps] of Object.entries(checks)) {
  const label = descriptions.check[key];
  if (!label) throw new Error("检查任务缺少注册描述：" + key);
  group(["check", key], "checks", label, steps, { append: "all",
    section: checkGroup.has(key) ? "按模块检查" : "单项检查", priority: checkGroup.has(key) ? 20 : 30, visibility: "advanced", continueOnError: checkGroup.has(key) });
}
const unique = commands => [...new Map(commands.map(cmd => [JSON.stringify(cmd), cmd])).values()];
const fullChecks = unique(Object.values(checks).flat());
function checkSteps(targets) {
  const commands = targets.includes("all") ? fullChecks :
    unique(targets.flatMap(target => checks[target]));
  return commands.map(command => step(phaseLabel(command), command));
}
register(["check", "all"], "checks", "完整项目检查", { priority: 2, plan: () => checkSteps(["all"]), continueOnError: true });
register(["check", "changed"], "checks", "检查当前改动", { priority: 1,
  async plan() { const files = await changedFiles(); const targets = checkTargets(files);
    console.log(files === null ? "无法确认跟踪分支，采用完整检查。" : "改动范围：" + files.length + " 个文件");
    return checkSteps(targets);
  }, continueOnError: true });
register(["check", "pre-release"], "checks", "发布前检查", { priority: 3,
  plan: () => checkSteps(["structure", "release", "auth-dev", "content", "i18n-all", "games-all", "tools"]), continueOnError: true });
group(["dev"], "development", "启动本地网站", [script("dev/start.mjs", "site")], { priority: 1, input: "development", usage: "[--port <port>] [--open] [--force]", description: "Vite :5173 · 本地 Worker :8789" });
register(["dev", "games"], "development", "启动多人游戏服务", { priority: 2, input: "development", usage: "[--port <port>]", plan: args => [step("启动多人游戏服务", ["wrangler", "dev", "--config", "wrangler.games-dev.jsonc", ...(args.some(arg => arg === "--port" || arg.startsWith("--port=")) ? [] : ["--port", "8787"]), ...args])] });
group(["dev", "seed"], "development", "刷新本地测试数据", [seedDev], { priority: 3 });
group(["dev", "doctor"], "development", "检查本地开发环境", checks.env, { priority: 4 });

group(["build:smart"], "build", "智能构建", [script("build/smart.mjs")], { priority: 1, input: "build", usage: "[--full] [--profile] [--dry-run | --explain | --upload | --deploy]", description: "根据快照自动选择构建范围" });
group(["build"], "build", "强制全量构建", [script("build/smart.mjs", "--full")], { visibility: "advanced", usage: "[--profile] [--dry-run | --explain]", section: "高级构建选项" });
group(["build:smart", "--profile"], "build", "生成构建性能报告", [script("build/smart.mjs", "--profile")], { section: "高级构建选项", visibility: "advanced" });
group(["build:smart", "--dry-run"], "build", "查看构建计划", [script("build/smart.mjs", "--dry-run")], { priority: 4, risk: "read" });
register(["build:smart", "preview"], "build", "构建并预览", { priority: 2, input: "build", plan: args => [step("智能构建", script("build/smart.mjs", ...args)), step("启动本地构建预览", script("preview/start.mjs"))] });
group(["preview"], "build", "预览现有构建", [script("preview/start.mjs")], { priority: 3, input: "preview", usage: "[--port <port>]", description: "本地 Worker 托管 dist/（含 SSG 水合、认证与完整 API）" });
register(["build:smart", "report"], "build", "查看构建报告", { priority: 5, risk: "read",
  plan: () => [{ label: "最近构建性能报告", run: showBuildReport }] });
group(["deploy", "website", "--dry-run"], "maintenance", "检查网站部署包", [script("build/deploy.mjs", "website", "--dry-run")], { visibility: "advanced", priority: 2, section: "构建与部署诊断", risk: "read" });
group(["deploy", "content", "--dry-run"], "maintenance", "检查内容部署包", [script("build/deploy.mjs", "content", "--dry-run")], { visibility: "advanced", priority: 2, section: "构建与部署诊断", risk: "read" });

const testLabels = { site: "测试预览站", api: "测试 API", auth: "测试认证" };
export const testOptions = Object.entries(testLabels).map(([value, label]) => ({ value, label }));
async function testPlan(targets, fingerprints) {
  fingerprints ??= await testFingerprints();
  const backend = targets.filter(target => target !== "site");
  const commands = [];
  const dependencies = targets.includes("site") ? ["auth", "api"] : targets.includes("api") ? ["auth"] : [];
  for (const target of dependencies.filter(target => !targets.includes(target))) commands.push({ label: "确认依赖 " + testLabels[target], mutates: false, run: () => verifyService("test", target) });
  const backendStage = commands.length;
  if (backend.length) commands.push(step("初始化测试后端：" + backend.map(target => target === "auth" ? "认证、AUTH_DB" : "API、ANALYTICS_DB、KV、媒体 R2").join("；"),
    script("release/bootstrap-test.mjs", "--apply", ...(backend.length === 1 ? ["--" + backend[0] + "-only"] : []))));
  const recordDeployment = target => ({ label: target === "site" ? "记录测试预览站部署" : "验证 " + testLabels[target], mutates: false,
    run: async () => {
      const current = await testFingerprints();
      if (current[target] !== fingerprints[target]) throw new Error("部署期间源码发生变化，无法记录当前部署。");
      await recordTestDeployment(target, fingerprints[target]);
    } });
  commands.push(...backend.map(target => ({ ...recordDeployment(target), requires: backendStage, continueAfterFailure: true })));
  if (targets.includes("site")) commands.push(
    step("准备本地测试数据", seedDev),
    step("构建测试预览", script("preview/build.mjs")),
    step("同步测试小说桶并部署预览站", script("preview/deploy-test.mjs")),
    recordDeployment("site"));
  return commands;
}
for (const [name, targets] of Object.entries({ test: ["site"], "test-all": ["auth", "api", "site"], "test-api": ["api"], "test-auth": ["auth"] })) {
  register(["deploy", name], "test", name === "test-all" ? "同步全部测试环境" : "部署" + testLabels[targets[0]], {
    priority: name === "test-all" ? 3 : 10, description: descriptions["run deploy"][name], environment: "test", risk: "write",
    section: name === "test-all" ? undefined : "单独部署", async plan(args) {
      if (args.length) throw new Error("此测试部署不接受额外参数。");
      return testPlan(targets);
    } });
}
register(["deploy", "test-changed"], "test", "按改动范围部署", { priority: 1, environment: "test", risk: "write",
  async plan() { const fingerprints = await testFingerprints(); const targets = await suggestedTestTargets(fingerprints);
    console.log(targets.length ? "需要更新：" + targets.map(target => testLabels[target]).join("、") : "本地源码与最近验证记录一致。");
    return targets.length ? testPlan(targets, fingerprints) : [];
  } });
register(["deploy", "test-custom"], "test", "自定义部署目标", { priority: 2, environment: "test", risk: "write", input: "test",
  plan(args) { if (!args.length || args.some(target => !Object.hasOwn(testLabels, target))) throw new Error("请选择 site、api 或 auth。");
    return testPlan([...new Set(args)]);
  } });
for (const environment of ["test", "production"]) register(["deploy", "verify-" + environment], environment === "test" ? "test" : "release", "验证" + (environment === "test" ? "测试" : "正式") + "环境", {
  priority: environment === "test" ? 4 : 9, environment, risk: "read", continueOnError: true,
  plan: () => Object.keys(testLabels).filter(target => environment !== "test" || target !== "site")
    .map(target => ({ label: testLabels[target].replace("测试", environment === "test" ? "测试" : "正式"), run: () => verifyService(environment, target) })),
});

for (const name of ["media", "api", "auth"]) {
  const phases = deployments[name].map(command => step(command[0] === "wrangler" && command[1] === "d1" ? "迁移正式 AUTH_DB" : command[0] === "wrangler" ? "部署正式 " + name : name === "media" ? "同步正式公开媒体 R2" : "构建认证中心", command));
  register(["deploy", name], "release", descriptions["run deploy"][name], { environment: "production", risk: "write", priority: 7, section: "正式服务部署",
    ...(name === "media" ? { description: "创建或同步 mori-media R2，可能产生存储及请求费用" } : {}),
    async plan(args) {
      const steps = phases.map((phase, index) => ({ ...phase, command: [...phase.command, ...(index === phases.length - 1 ? args : [])] }));
      if (name !== "media" && !args.includes("--dry-run")) steps.push({ label: "验证正式 " + name, mutates: false, run: () => verifyService("production", name) });
      return steps;
    }
  });
}
group(["deploy", "content", "--upload"], "release", "上传兼容外链 Worker 版本", [script("build/deploy.mjs", "content", "--upload")], {
  environment: "production", risk: "write", priority: 7, section: "正式服务部署", description: "仅上传版本，尚未切换正式流量",
});
const releaseTask = (command, label, config = {}) => {
  const file = ["changelog", "announcement"].includes(command[0]) ? command[0] : "cli";
  const args = file === "cli" ? command : command.slice(1);
  return group(["release", ...command], file === "announcement" ? "announcements" : "release", label, [script("release/" + file + ".mjs", ...args)], config);
};
releaseTask(["changelog", "new"], "创建下一版本草稿", { input: "version-new", priority: 1 });
releaseTask(["changelog", "edit"], "编辑更新日志", { input: "version-edit", priority: 2 });
releaseTask(["changelog", "check"], "校验发布草稿", { priority: 3, risk: "read" });
register(["release", "next"], "release", "发布下一版本", { priority: 4, environment: "production", risk: "write",
  async plan(args) {
    if (args.some(arg => arg !== "--yes")) throw new Error("用法：pnpm release next [--yes]");
    const plan = await releasePlan();
    console.log("待发布版本 v" + plan.version + "\n从 production 以来的提交：\n" + (plan.commits || "暂无") + "\n" + plan.diff +
      (plan.changes.length ? "\n另提交草稿：" + plan.file : ""));
    return [{ label: "提交草稿并推送 main，触发自动发版", run: () => publishNext(plan) }];
  } });
register(["release", "status"], "release", "查看发布进度", { priority: 5, environment: "production", risk: "read",
  plan: () => [{ label: "查询 GitHub、Cloudflare 与线上状态", run: productionStatus }] });
releaseTask(["changelog", "list"], "版本历史", { priority: 6, risk: "read" });
releaseTask(["verify"], "校验当前正式版发布资料", { category: "maintenance", priority: 2, section: "构建与部署诊断", visibility: "advanced", risk: "read" });
releaseTask(["changelog", "publish", "--dry-run"], "查看更新日志同步差异", { category: "maintenance", priority: 3, section: "更新日志同步诊断", visibility: "advanced", environment: "production", risk: "read" });
for (const command of [["prepare"], ["changelog", "prepare"], ["changelog", "generate"], ["changelog", "publish"], ["publish"], ["finalize"], ["sync"]])
  releaseTask(command, command.join(" "), { visibility: ["finalize", "sync"].includes(command[0]) ? "ci-only" : "internal", ...(command[0] === "sync" || command[0] === "finalize" ? { environment: "production", risk: "write" } : {}) });

export function announcementPublishPlan(args, publish = publishAnnouncements) {
  if (args.some(arg => !["--yes", "--dry-run"].includes(arg))) throw new Error("公告发布仅支持 --yes 和 --dry-run。");
  const dryRun = args.includes("--dry-run");
  return [{ label: "预览差异、确认发布并验证", mutates: !dryRun, async run() {
    const result = await publish({ dryRun, yes: args.includes("--yes") });
    return { cancelled: !dryRun && !result.published, partial: result.published && !result.verified, message: "公告已保存，公开端点尚未验证。" };
  } }];
}
const announcementOperations = [
  ["list", "查看公告", { priority: 1, risk: "read" }],
  ["new", "新建公告", { priority: 2 }],
  ["edit", "编辑公告", { input: "announcement", priority: 3 }],
  ["publish", "预览并发布公告", { priority: 4, risk: "write", environment: "production", input: "announcement-publish",
    plan: announcementPublishPlan }],
  ["expire", "结束公告展示", { input: "announcement", priority: 5, description: "修改本地公告结束时间，发布后生效" }],
  ["bump", "更新公告修订号", { input: "announcement", priority: 6, description: "修改本地修订号，发布后重新提示读者" }],
  ["pull", "下载线上公告", { section: "导入与同步公告", input: "announcement-pull", environment: "production", risk: "read" }],
  ["import", "导入公告 JSON", { section: "导入与同步公告", input: "json-file" }],
  ["check", "校验本地公告", { section: "导入与同步公告", risk: "read" }],
];
for (const [key, label, config] of announcementOperations) releaseTask(["announcement", key], label, config);
releaseTask(["announcement", "publish", "--dry-run"], "预览公告发布差异", { environment: "production", risk: "read", section: "导入与同步公告" });

group(["check", "env", "--remote"], "maintenance", "环境与凭证诊断", checks.env.map(cmd => [...cmd, "--remote"]), { priority: 1, environment: "production", risk: "read" });
for (const [name, commands] of Object.entries(generators)) group(["generate", name], "maintenance", descriptions.generate[name], commands, {
  section: ["fonts", "lexicon", "predictions", "pdf-glyphs"].includes(name) ? "字体与词库" : "内部资源单步生成", priority: ["fonts", "lexicon", "predictions", "pdf-glyphs"].includes(name) ? 4 : 5,
  visibility: "advanced", input: name === "lexicon" ? "tsv-file" : name === "pdf-glyphs" ? "font-file" : undefined });
for (const target of ["upload", "deploy"]) group(["build:smart", "--" + target], "build", "Workers Builds " + target, [script("build/smart.mjs", "--" + target)], { visibility: "ci-only", environment: "production", risk: "write" });
// Retain the package validation command's existing CLI error for missing flags.
for (const name of ["content", "website"]) group(["deploy", name], "build", descriptions["run deploy"][name], deployments[name], { visibility: "internal" });

export const registry = tasks;
export const visibleTasks = registry.filter(task => ["interactive", "advanced"].includes(task.visibility));
export const cliText = task => (task.command[0] === "deploy" ? "pnpm run " : "pnpm ") + task.command.join(" ");
export function findTask(args) {
  return [...registry].sort((a, b) => b.command.length - a.command.length)
    .find(task => task.command.every((value, index) => args[index] === value));
}

export async function taskPlan(task, args) {
  if (task.command[0] === "build" && args.some(arg => !["--full", "--profile", "--dry-run", "--explain"].includes(arg)))
    throw new Error("用法：pnpm build [--profile] [--dry-run | --explain]");
  if (task.id === "dev" && args.some(arg => !arg.startsWith("-") && !/^\d+$/.test(arg)))
    throw new Error("未知的开发目标，请运行 pnpm dev --help。");
  if (task.id === "build:smart:preview" && args.some(arg => !["--full", "--profile"].includes(arg))) throw new Error("构建并预览仅支持 --full 和 --profile。");
  return task.plan(args);
}
