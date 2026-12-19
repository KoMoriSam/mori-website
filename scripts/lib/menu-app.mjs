import { categories, visibleTasks, cliText, findTask, taskPlan, testOptions } from "./task-registry.mjs";
import { commandText, executeTask, taskHistory } from "./task-runner.mjs";
import { projectState, remoteSummary, portInUse } from "./project-state.mjs";
import { choose, closeScreen, filePrompt, interactive, exiting, prompt, statusText } from "./menu-terminal.mjs";
import { readReleaseFiles, nextVersion } from "../release/changelog-content.mjs";
import { workerPort } from "../dev/config.mjs";
import { loadLocalAnnouncements } from "../release/announcement.mjs";

const groupName = id => categories.find(([key]) => key === id)[1];
const taskItem = task => ({ label: task.label, hint: task.description === task.label ? cliText(task) : task.description, task });
const actionItem = (label, value, hint = "") => ({ label, value, hint });
const order = (a,b) => (a.priority ?? 50) - (b.priority ?? 50);
const title = path => ["mori-website", ...path].join(" / ");
const context = state => [
  "v" + state.version + "  ·  " + state.branch + "  ·  " + state.commit.slice(0, 8) + "  ·  " + (state.dirty ? "存在未提交修改" : "工作区干净") +
    (state.divergence ? "  ↑" + state.divergence[0] + " ↓" + state.divergence[1] : ""),
  (state.draftError ? "草稿读取失败：" + state.draftError : state.draft ? "待发布 v" + state.draft : "暂无发版草稿") + "  ·  " + state.build + (state.snapshotAvailable ? " · 有本地快照" : ""),
  state.dirty ? "建议：检查当前改动" : state.draft ? "建议：校验下一版本草稿" : "",
].filter(Boolean);
function categoryTasks(id, state) {
  const items = visibleTasks.filter(task => task.category === id).sort(order);
  const direct = [], sections = new Map();
  for (const task of items) {
    if (task.id === "release:changelog:new" && state.draft) continue;
    if (!state.draft && ["release:next", "release:changelog:check"].includes(task.id)) continue;
    let item = taskItem(task);
    if (task.id === "release:changelog:edit" && state.draft)
      item = { ...item, label: "继续编辑 v" + state.draft + " 更新日志" };
    if (task.id === "release:next" && state.draft) item.label = "发布 v" + state.draft;
    if (task.section) {
      if (!sections.has(task.section)) {
        const section = { label: task.section, items: [] };
        sections.set(task.section, section);
        direct.push(section);
      }
      const section = sections.get(task.section);
      section.items.push(item);
      section.hint = section.items.length + " 项 · →";
    } else direct.push(item);
  }
  return direct;
}
async function developmentInputs(task) {
  const game = task.id === "dev:games";
  const port = game ? 8787 : Number(process.env.MORI_DEV_PORT || 5173);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("本地开发端口无效，请检查 MORI_DEV_PORT。");
  const [occupied, backend] = await Promise.all([portInUse(port), game ? false : portInUse(workerPort)]);
  if (!occupied && !backend) return [];
  const options = [actionItem("返回", "back")];
  const url = "http://localhost:" + port;
  const healthy = occupied && (game || backend) && await fetch(url + (game ? "/" : "/api/announcements"), { signal: AbortSignal.timeout(1500) }).then(async response => {
    if (!response.ok) return false;
    const payload = await response.json();
    return game ? payload.service === "komorisam-api" : Array.isArray(payload.items);
  }).catch(() => false);
  if (healthy) options.unshift(actionItem("继续使用已运行服务", "existing", url));
  if (occupied && !backend) options.unshift(actionItem("选择其他端口", "port"));
  const selection = await choose(title(["开发", "检查端口"]), options, {
    context: [occupied ? "端口 " + port + " 已被占用" : "", backend ? "本地 Worker 端口 " + workerPort + " 已被占用" : "", occupied && !healthy ? "无法确认占用端口的是本站服务" : ""].filter(Boolean),
  });
  if (selection?.value === "existing") {
    closeScreen();
    console.log("已验证本地服务：" + url);
    return null;
  }
  if (selection?.value !== "port") return null;
  while (true) {
    const value = await prompt("输入备用端口");
    if (!value) return null;
    const number = Number(value);
    if (Number.isInteger(number) && number >= 1024 && number <= 65535 && number !== workerPort && !await portInUse(number))
      return ["--port", String(number)];
    console.log("端口无效或已被占用。");
  }
}

async function announcementImportOptions() {
  const selected = await choose(title(["公告管理", "文件冲突"]), [
    actionItem("保留同 ID 的本地文件", "keep"),
    actionItem("覆盖同 ID 的本地文件", "force", "覆盖现有本地公告内容"),
  ]);
  if (!selected) return null;
  if (selected.value === "keep") return [];
  const confirmation = await prompt("确认覆盖同 ID 本地公告，输入 y 继续");
  return confirmation.toLowerCase() === "y" ? ["--force"] : null;
}

async function inputs(task, state, selectedArgs) {
  if (task.input === "development") return developmentInputs(task);
  if (task.input === "version-new" && state.draft) {
    return { task: findTask(["release", "changelog", "edit"]), args: [] };
  }
  if (task.input === "version-new") {
    const options = ["patch", "minor", "major"].map((value,index) =>
      actionItem(["修复", "新功能", "破坏性变更"][index] + " · v" + nextVersion(state.version,value), value));
    const selection = await choose(title(["正式发布", "选择版本类型"]), options);
    return selection ? [selection.value] : null;
  }
  if (task.input === "version-edit") {
    const entries = await readReleaseFiles({ allowDraftPlaceholders: true });
    const selection = await choose(title(["正式发布", "选择版本"]), entries.map(({ release }) => actionItem("v" + release.version, release.version, release.status === "draft" ? "草稿" : release.date)));
    return selection ? [selection.value] : null;
  }
  if (task.input === "announcement") {
    const entries = await loadLocalAnnouncements();
    if (!entries.length) { console.log("本地暂无公告。"); return null; }
    const selection = await choose(title(["公告管理", task.label]), entries.map(({ announcement }) => actionItem(announcement.title, announcement.id, announcement.id)));
    return selection ? [selection.value] : null;
  }
  if (task.input === "test") {
    const selected = await choose(title(["测试部署", task.label]), testOptions, { multiple: true });
    return selected?.length ? selected.map(item => item.value) : null;
  }
  if (task.input === "preview" && !state.previewReady) {
    console.log(state.build);
    const option = await choose(title(["构建与预览", task.label]), [
      actionItem("智能构建并预览", "build"), ...(state.buildPresent ? [actionItem("预览现有产物", "existing", "现有构建可能需要更新")] : []), actionItem("返回", "back"),
    ]);
    if (option?.value === "build") return { task: findTask(["build:smart", "preview"]), args: [] };
    if (option?.value === "existing") return [];
    return null;
  }
  if (task.input === "build") {
    const options = [actionItem("强制全量构建", "--full"), actionItem("记录性能报告", "--profile")];
    const selection = await choose(title(["构建与预览", task.label]), options, { multiple: true, context: ["默认智能构建，可按需选择参数。"] });
    return selection ? selection.map(item => item.value) : null;
  }
  if (task.input === "announcement-pull") return announcementImportOptions();
  if (task.input === "tsv-file" || task.input === "json-file" || task.input === "font-file") {
    if (task.input === "font-file" && process.platform === "win32") {
      const mode = await choose(title(["资源与维护", task.label]), [actionItem("使用 Windows 默认字体", "default"), actionItem("指定字体文件", "file")]);
      if (!mode) return null;
      if (mode.value === "default") return [];
    }
    const file = await filePrompt(task.input === "font-file" ? "字体路径" : "文件路径",
      task.input === "tsv-file" ? /\.tsv$/i : task.input === "json-file" ? /\.json$/i : /\.(ttf|otf|ttc)$/i);
    if (!file) return null;
    if (task.input === "json-file") {
      const options = await announcementImportOptions();
      return options ? [file, ...options] : null;
    }
    return [file];
  }
  return selectedArgs;
}
async function runTask(task, state) {
  closeScreen();
  let args = await inputs(task, state, []);
  if (args === null) return;
  if (!Array.isArray(args)) return runTask(args.task, state);
  closeScreen();
  if (exiting) return;
  const steps = await taskPlan(task, args);
  if (!steps.length) return;
  if (task.risk === "write" && task.input !== "announcement-publish") {
    console.log("\n" + task.label + " · " + task.environment.toUpperCase());
    if (task.description !== task.label) console.log(task.description);
    for (const phase of steps) console.log("  " + phase.label + (phase.command ? "\n    " + commandText(phase.command) : ""));
    const confirm = await prompt("确认执行以上计划，输入 y 继续");
    if (confirm.toLowerCase() !== "y") { console.log("已取消。"); return; }
  }
  let pending = steps;
  while (!exiting) {
    closeScreen();
    const result = await executeTask({ ...task, version: state.version, commit: state.commit.slice(0, 8) }, pending, { record: true, continueOnError: task.continueOnError });
    console.log("\n" + statusText(result.status) + " · " + task.label + " · " + (result.elapsed / 1000).toFixed(1) + "s");
    for (const phase of result.results) console.log(statusText(phase.status) + "  " + phase.label + (phase.elapsed === undefined ? "" : " · " + (phase.elapsed / 1000).toFixed(1) + "s") + (phase.error ? " · " + phase.error : ""));
    if (result.status === "partial" && task.risk === "write") console.log("可能存在已生效的部分改动，请核对目标环境后重新计算执行计划。");
    const options = [actionItem("返回", "back"), actionItem("查看结果详情", "details")];
    if (task.continueOnError && result.results.some(phase => phase.status === "failed")) options.push(actionItem("重新执行失败项", "retry"));
    let choice = await choose(title([groupName(task.category), task.label]), options, { context: [statusText(result.status) + " · " + result.results.length + " 个阶段 · " + (result.elapsed / 1000).toFixed(1) + "s"] });
    while (choice?.value === "details") {
      closeScreen();
      for (const phase of result.results) console.log(statusText(phase.status) + "  " + phase.label + (phase.elapsed === undefined ? "" : " · " + (phase.elapsed / 1000).toFixed(1) + "s") + (phase.error ? " · " + phase.error : ""));
      if (result.status === "partial" && task.risk === "write") console.log("可能存在已生效的部分改动，请核对目标环境后重新计算执行计划。");
      await prompt("按 Enter 返回结果");
      choice = await choose(title([groupName(task.category), task.label]), options);
    }
    if (choice?.value !== "retry") return;
    pending = pending.filter((_, index) => result.results[index].status === "failed");
  }
}
export function searchTasks(query) {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return visibleTasks.filter(task => words.every(word => [task.label, task.description, task.id, cliText(task), task.environment, groupName(task.category), task.section].join(" ").toLowerCase().includes(word)));
}
async function search(state) {
  const query = await prompt("搜索任务");
  if (!query) return;
  const options = searchTasks(query).map(task => ({ ...taskItem(task), hint: groupName(task.category) + " · " + task.environment + " · " + task.description }));
  if (!options.length) { console.log("未找到匹配任务。"); return; }
  const choice = await choose(title(["搜索", query]), options);
  if (choice) await runTask(choice.task, state);
}
async function announcementSummary(signal) {
  const [local, online] = await Promise.all([
    loadLocalAnnouncements().then(entries => "本地 " + entries.length + " 条", error => "本地校验失败：" + error.message),
    fetch("https://api.komori.cc/announcements", {
      cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    }).then(async response => {
      if (!response.ok) throw new Error("HTTP " + response.status);
      const data = await response.json();
      return "线上 " + data.items.length + " 条";
    }).catch(error => "线上查询失败：" + error.message),
  ]);
  return new Date().toLocaleTimeString() + " · " + local + " · " + online;
}
export async function menu() {
  if (!interactive || process.argv.includes("--help")) {
    console.log("mori-website · 项目控制台\n" + categories.map(([,label,hint]) => "  " + label + " · " + hint).join("\n") + "\n请在交互式终端运行 pnpm menu。");
    return;
  }
  let state = await projectState();
  const main = { path: [], cursor: { selected: 0, offset: 0 }, root: true };
  const stack = [main];
  const remote = new Map();
  const query = environment => {
    const previous = remote.get(environment);
    previous?.controller.abort();
    const state = { text: "远程状态查询中…" + (previous?.text ? " · 上次 " + previous.text : ""), controller: new AbortController() };
    const summary = environment === "announcements" ? announcementSummary : signal => remoteSummary(environment, signal);
    state.pending = summary(state.controller.signal).then(text => { state.text = text; });
    remote.set(environment, state);
  };
  try {
    while (stack.length && !exiting) {
      const frame = stack.at(-1);
      const items = frame.root ? [
        ...categories.map(([id,label,hint]) => ({ label, hint, category: id })),
        { label: "近期操作", hint: "任务执行摘要", history: true },
        { label: "退出", exit: true },
      ] : frame.category ? categoryTasks(frame.category, state) : frame.items;
      const category = stack.find(item => ["test", "release", "announcements"].includes(item.category))?.category;
      const environment = category === "release" ? "production" : category;
      const remoteState = remote.get(environment);
      const choice = await choose(title(frame.path), items, { state: frame.cursor, context: () => [...context(state).slice(0, remoteState ? 2 : 3), ...(remoteState ? [remoteState.text] : []), ...(frame.category === "build" && state.report ? [state.report] : [])], search: true, refresh: remoteState?.pending });
      if (exiting || choice?.exit) break;
      if (!choice) { if (frame.category && environment) remote.get(environment)?.controller.abort(); stack.pop(); continue; }
      if (choice.category || choice.items) {
        if (["test", "release", "announcements"].includes(choice.category)) query(choice.category === "release" ? "production" : choice.category);
        stack.push({ path: [...frame.path, choice.label], category: choice.category, items: choice.items, cursor: { selected: 0, offset: 0 } });
        continue;
      }
      try {
        if (choice.search) await search(state);
        else if (choice.history) {
          const history = await taskHistory();
          await choose(title(["近期操作"]), history.length ? history.map(item => ({
            label: statusText(item.status) + " " + (visibleTasks.find(task => task.id === item.task)?.label || item.task),
            hint: new Date(item.time).toLocaleString() + " · " + item.environment + " · " + (item.version ? "v" + item.version + " · " : "") + (item.elapsed / 1000).toFixed(1) + "s",
          })) : [{ label: "暂无近期操作" }]);
        } else await runTask(choice.task, state);
      } catch (error) {
        closeScreen();
        console.error(error.message);
        await choose(title(["操作未完成"]), [{ label: "返回" }], { context: [error.message] });
      }
      closeScreen();
      state = await projectState();
      if (environment) query(environment);
    }
  } finally { for (const state of remote.values()) state.controller.abort(); closeScreen(); }
}
