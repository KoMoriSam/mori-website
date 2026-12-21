import assert from "node:assert/strict";
import { announcementPublishPlan, categories, findTask, registry, taskPlan, visibleTasks } from "../lib/task-registry.mjs";
import { checkTargets, suggestedTestTargets, verifyService } from "../lib/project-state.mjs";
import { searchTasks } from "../lib/menu-app.mjs";
import { fit, width } from "../lib/menu-terminal.mjs";
import { releasePlan, publishNext } from "../lib/release-operation.mjs";
import { executeTask, step } from "../lib/task-runner.mjs";

const ids = new Set(registry.map(task => task.id));
assert.equal(ids.size, registry.length, "task IDs must be unique");
for (const task of registry) {
  assert.equal(findTask(task.command), task, "CLI and menu must share a task");
  assert.ok(categories.some(([id]) => id === task.category));
  assert.ok(task.label && task.description && task.environment && task.risk);
  assert.equal(visibleTasks.includes(task), ["interactive", "advanced"].includes(task.visibility));
  if (task.environment === "production" && task.risk === "write" && visibleTasks.includes(task))
    assert.ok(["release", "announcements"].includes(task.category));
}
for (const name of ["deploy:test", "deploy:test-all", "deploy:test-api", "deploy:test-auth", "deploy:api", "deploy:auth", "release:next", "release:status", "release:announcement:publish", "check:changed", "check:all", "check:structure", "build:smart", "build", "preview", "dev", "dev:games"])
  assert.ok(visibleTasks.some(task => task.id === name), "missing menu task " + name);
assert.ok(searchTasks("正式 API").some(task => task.id === "deploy:api"));
assert.ok(searchTasks("build:smart").some(task => task.id === "build:smart"));
assert.ok(searchTasks("finalize").length === 0);
assert.deepEqual(checkTargets(["src/features/games/views/Room.vue"]), ["structure", "games-all", "i18n-all"]);
assert.deepEqual(checkTargets(["shared/example.js"]), ["all"]);
assert.deepEqual(checkTargets(null), ["all"]);
assert.equal(width("a中e\u0301👩‍💻"), 6);
assert.equal(width("\x1b[31m你好\x1b[0m"), 4);
assert.equal(fit("abc", 3), "abc");
assert.equal(width(fit("中文abc", 4)) <= 4, true);
const plan = await taskPlan(findTask(["check", "all"]), []);
assert.equal(new Set(plan.map(phase => JSON.stringify(phase.command))).size, plan.length);
const build = await taskPlan(findTask(["build:smart", "preview"]), ["--full", "--profile"]);
assert.deepEqual(build[0].command.slice(-2), ["--full", "--profile"]);
assert.deepEqual(build[1].command, ["vite", "preview", "--host", "0.0.0.0"]);
const test = await taskPlan(findTask(["deploy", "test-custom"]), ["auth", "api", "site", "api"]);
assert.equal(test.filter(phase => phase.command?.includes("scripts/release/bootstrap-test.mjs")).length, 1);
assert.equal(test.filter(phase => phase.command?.includes("scripts/preview/build.mjs")).length, 1);
assert.equal(test.filter(phase => !phase.command).length, 3);
assert.equal(test.at(-1).label, "记录测试预览站部署");
assert.ok(!test.some(phase => phase.label === "验证 测试预览站"));
const verifyTest = await taskPlan(findTask(["deploy", "verify-test"]), []);
assert.deepEqual(verifyTest.map(phase => phase.label), ["测试 API", "测试认证"]);
const verifyProduction = await taskPlan(findTask(["deploy", "verify-production"]), []);
assert.equal(verifyProduction.length, 3);

const fingerprints = { site: "site-fingerprint", auth: "auth-fingerprint", api: "api-fingerprint" };
const previous = {
  site: { fingerprint: fingerprints.site },
  auth: { fingerprint: fingerprints.auth, version: "auth-version" },
  api: { fingerprint: fingerprints.api, version: "api-version" },
};
const verifiedTargets = [];
const verifyBackend = async (environment, target) => {
  assert.equal(environment, "test");
  assert.notEqual(target, "site");
  verifiedTargets.push(target);
  return previous[target].version;
};
assert.deepEqual(await suggestedTestTargets(fingerprints, { previous, verify: verifyBackend }), []);
assert.deepEqual(verifiedTargets.sort(), ["api", "auth"]);
assert.deepEqual(await suggestedTestTargets({ ...fingerprints, site: "changed" }, {
  previous, verify: verifyBackend,
}), ["site"]);

await assert.rejects(verifyService("production", "site", { request: async () => Response.redirect("https://example.cloudflareaccess.com/login") }), /HTTP 302.*重定向/);
await assert.rejects(verifyService("production", "site", { request: async () => new Response("<!DOCTYPE html>", {
  headers: { "content-type": "text/html" },
}) }), /text\/html.*预期 JSON/);
await assert.rejects(verifyService("production", "site", { request: async () => new Response("invalid", {
  headers: { "content-type": "application/json" },
}) }), /JSON 响应格式无效/);
assert.equal(await verifyService("production", "site", {
  request: async (url, options) => {
    assert.equal(url, "https://komori.cc/api/version");
    assert.equal(options.redirect, "manual");
    assert.deepEqual(options.headers, { Accept: "application/json" });
    return Response.json({ version: "production-version" });
  },
}), "production-version");
const mockTask = { id: "mock", environment: "local", risk: "normal" };
const seen = [];
const phases = ["first", "second", "third"].map(name => step(name, [name]));
const command = async ([name]) => { seen.push(name); if (name === "second") throw new Error("mock failure"); };
const result = await executeTask(mockTask, phases, { command });
assert.equal(result.status, "partial");
assert.deepEqual(seen, ["first", "second"]);
assert.equal(result.results[2].status, "skipped");
const check = await executeTask(mockTask, phases, { command, continueOnError: true });
assert.equal(check.results[2].status, "passed");
const cancelled = await executeTask(mockTask, [{ label: "cancel", run: () => ({ cancelled: true }) }]);
assert.equal(cancelled.status, "cancelled");

// A release confirmation binds both the commit range and the exact draft bytes.
const draftFile = "changelog/releases/1.0.1.md";
const fixture = status => ({
  readEntries: async () => [{ release: { version: "1.0.1", status: "draft" } }],
  prepare: async () => {},
  readDraft: async () => Buffer.from("draft"),
  exists: async () => false,
  gitCommand: async (...args) => {
    if (args[0] === "branch") return "main";
    if (args[0] === "rev-parse") return args.at(-1) === "HEAD" ? "head" : args.at(-1);
    if (args[0] === "fetch") return "";
    if (args[0] === "merge-base") return "base";
    if (args[0] === "status") return status;
    if (args[0] === "log") return "commit message";
    if (args[0] === "diff" && args.includes("--diff-filter=U")) return "";
    if (args[0] === "diff" && args.includes("--stat")) return "1 file changed";
    if (args[0] === "diff") return draftFile;
    throw new Error("Unexpected git command: " + args.join(" "));
  },
});
await assert.rejects(releasePlan(fixture("M  unrelated.txt\0")), /草稿以外/);
await assert.rejects(releasePlan(fixture("MM " + draftFile + "\0")), /部分暂存/);
const release = await releasePlan(fixture("M  " + draftFile + "\0"));
assert.equal(release.file, draftFile);
assert.equal(release.commits, "commit message");
const writes = [];
const mockedCommand = async command => {
  writes.push(command);
  if (command[0] === "node") return "1.0.1";
  if (command[1] === "rev-parse") return command[2] === "HEAD" ? "release-head" : "head";
  if (command[1] === "branch") return "main";
  if (command[1] === "diff") return draftFile + "\0";
  return "";
};
await assert.rejects(publishNext(release, { readPlan: async () => ({ ...release, head: "changed" }), command: mockedCommand }), /发布范围已变化/);
assert.equal(writes.length, 0);
await publishNext(release, { readPlan: async () => release, command: mockedCommand, log: () => {} });
assert.equal(writes[0][1], "commit");
assert.ok(writes.some(command => command[1] === "scripts/release/pending-release.mjs"));
assert.deepEqual(writes.at(-1), ["git", "push", "origin", "release-head:refs/heads/main"]);
writes.length = 0;
await assert.rejects(publishNext(release, { readPlan: async () => release,
  command: async command => command[0] === "node" ? "" : mockedCommand(command) }), /无法触发现有自动发版/);
assert.equal(writes.some(command => command[1] === "push"), false);

const previewAnnouncement = announcementPublishPlan(["--yes", "--dry-run"], async options => {
  assert.deepEqual(options, { dryRun: true, yes: true });
  return { published: false };
});
assert.equal((await previewAnnouncement[0].run()).cancelled, false);
assert.throws(() => announcementPublishPlan(["--unknown"]), /仅支持/);
console.log("项目控制台检查通过。");
