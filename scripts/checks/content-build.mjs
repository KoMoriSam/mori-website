import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { copyBlogExport, copyTree, fileInside, novelMetadataFingerprint, publishedPath, removeBuildDirectory, validateNovelExport, validateNovelSourceIdentities } from "../lib/content-files.mjs";
import { fetchContent } from "../lib/content-source.mjs";
import { contentDeploymentEnvironment } from "../build/deploy.mjs";
import { extractKaiming } from "../lib/kaiming-assets.mjs";
import { createHash } from "node:crypto";
import { Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from "@zip.js/zip.js";
import { mock } from "node:test";
import { stripVTControlCharacters } from "node:util";
import { buildEvent, buildWarn, formatBytes, formatDuration, formatProfileEvent, observeBuild } from "../lib/build-report.mjs";
import worker from "../../workers/content/index.js";

const root = path.resolve(".");
const temp = path.resolve(".tmp");
await mkdir(temp, { recursive: true });
const fixture = await mkdtemp(path.join(temp, "content-build-check-"));
const savedEnv = Object.fromEntries(["CONTENT_BUILD_DIR", "VITE_BLOG_RAW", "VITE_NOVEL_RAW"].map((key) => [key, process.env[key]]));
async function put(relative, content) {
  const file = path.join(fixture, relative);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, typeof content === "string" ? content : JSON.stringify(content));
}

async function checkBuildReport() {
  const profile = path.join(fixture, "build.ndjson");
  const environment = ["CI", "WORKERS_CI", "TERM", "SSG_BUILD_PROFILE"];
  const originalEnv = Object.fromEntries(environment.map(key => [key, process.env[key]]));
  const stdoutProperties = ["isTTY", "columns"];
  const descriptors = stdoutProperties.map(key => Object.getOwnPropertyDescriptor(process.stdout, key));
  const setTTY = (value) => Object.defineProperty(process.stdout, "isTTY", { configurable: true, value });
  const logs = [], writes = [];
  let now = 0;
  const advance = (ms) => { now += ms; mock.timers.tick(ms); };
  try {
    for (const key of environment) delete process.env[key];
    process.env.SSG_BUILD_PROFILE = profile;
    setTTY(false);
    mock.method(console, "log", (message) => logs.push(message));
    mock.method(process.stdout, "write", (message) => { writes.push(message); return true; });
    mock.method(performance, "now", () => now);
    mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
    const silent = { mode: "silent" };
    await observeBuild("inputs", "website commit", async () => 1, {}, silent);
    assert.deepEqual(logs, [], "fast silent task must not print");
    await observeBuild("smart", "restore", () =>
      observeBuild("inventory", "hash files", async (update) => {
        update({ completed: 3, total: 5 });
        advance(9999);
        assert.equal(logs.length, 1);
        advance(1);
        assert.match(logs.at(-1), /^… 计算产物文件指纹（3\/5 \(60%\) · 已用 10s）$/);
        advance(10_000);
        assert.match(logs.at(-1), /已用 20s/);
      }, {}, silent), {}, { mode: "group", header: true });
    assert.deepEqual(logs.slice(0, 1), ["▸ 恢复快照"]);
    assert.equal(logs.filter(line => line.startsWith("…")).length, 2, "no parent heartbeat");
    assert.equal(logs.at(-1), "✓ 计算产物文件指纹 · 20s");
    await assert.rejects(observeBuild("lock", "acquire local lock", async () => { throw new Error("test"); }, {}, silent), /test/);
    assert.match(logs.at(-1), /^× 获取本地构建锁 失败/);
    await observeBuild("version", "install locked dependencies", async () => {
      const count = logs.length;
      advance(14_999);
      assert.equal(logs.length, count);
      advance(1);
      assert.match(logs.at(-1), /^… 安装锁定的依赖 · 已用 15s$/);
    }, {}, { mode: "passthrough" });
    assert.equal(logs.at(-1), "✓ 安装锁定的依赖 · 15s");
    await observeBuild("rss", "render feed entries", (update) => {
      // A synchronous renderer may spend ten seconds without yielding to timers.
      now += 10_000;
      update({ completed: 2 });
      assert.match(logs.at(-1), /^… 渲染订阅条目（已处理 2 · 已用 10s）$/);
      const count = logs.length;
      mock.timers.tick(10_000);
      assert.equal(logs.length, count, "the timer must not repeat a heartbeat emitted by update");
    }, {}, { mode: "milestone" });
    await observeBuild("command", "build/images", async () => {
      const count = logs.length;
      advance(20_000);
      assert.equal(logs.length, count);
    }, {}, { mode: "silent", heartbeat: false });
    const count = logs.length;
    await observeBuild("images", "generate or reuse variants", async () => {}, {}, { mode: "milestone", summaryFollows: true });
    assert.equal(logs.length, count);
    buildEvent("version", "input fingerprint", "miss", {
      fingerprint: "13b44e660000", websiteCommit: "618467b0000",
      sources: [{ repository: "Mori/mori-notes", commit: "3844b230000" }, { repository: "Mori/mori-novels", commit: "0be9c780000" }, { repository: "Mori/Kaiming", release: "v1.1.0" }],
    });
    assert.equal(logs.at(-1), "• 输入已变更（指纹 13b44e66 · 网站 618467b · mori-notes 3844b23 · mori-novels 0be9c78 · Kaiming v1.1.0）");
    assert.ok(logs.every(line => !line.startsWith("{") && !line.includes("\x1b")));
    assert.equal(writes.length, 0);
    const records = (await readFile(profile, "utf8")).trim().split("\n").map(JSON.parse);
    assert.ok(records.every(record => record.time && record.stage && record.task && record.event &&
      !("mode" in record) && !("heartbeat" in record) && !("summaryFollows" in record)));
    assert.deepEqual(records.filter(record => record.stage === "inventory").map(record => record.event),
      ["start", "heartbeat", "heartbeat", "finish"]);
    assert.equal(records.find(record => record.stage === "inventory" && record.event === "heartbeat").completed, 3);
    assert.match(formatProfileEvent(records.find(record => record.event === "miss")), /^• 输入已变更/);
    assert.equal(formatDuration(230), "230ms");
    assert.equal(formatDuration(4200), "4.2s");
    assert.equal(formatDuration(72000), "1m 12s");
    assert.equal(formatBytes(512), "512 B");
    assert.equal(formatBytes(49357), "48.2 KiB");

    setTTY(true);
    Object.defineProperty(process.stdout, "columns", { configurable: true, value: 13 });
    const lineCount = logs.length;
    await observeBuild("images", "generate or reuse variants", async () => {
      assert.ok(writes.length, "TTY milestone starts immediately");
      const line = stripVTControlCharacters(writes.at(-1));
      assert.equal(line, "⠋ 生成或复用", "five wide characters plus spinner fit in twelve columns");
      buildWarn("动图将保留原始尺寸");
      assert.equal(writes.at(-1), "\r\x1b[2K");
      advance(120);
      assert.ok(writes.at(-1).includes("⠙"));
    }, {}, { mode: "milestone", summaryFollows: true });
    assert.equal(logs.length, lineCount + 1);
    assert.equal(writes.at(-1), "\r\x1b[2K");
    const startWrites = writes.length;
    await observeBuild("inputs", "website commit", async () => {
      advance(360);
      assert.equal(writes.length, startWrites);
      advance(120);
      assert.ok(writes.length > startWrites);
    }, {}, silent);
    assert.equal(writes.at(-1), "\r\x1b[2K");
    for (const [key, value] of [["CI", "1"], ["WORKERS_CI", "1"], ["TERM", "dumb"]]) {
      process.env[key] = value;
      const count = writes.length;
      await observeBuild("rss", "render feed entries", async () => {}, {}, { mode: "milestone" });
      assert.equal(writes.length, count);
      assert.ok(!logs.at(-1).includes("\x1b"));
      delete process.env[key];
    }
  } finally {
    mock.timers.reset();
    mock.restoreAll();
    for (const key of environment) {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key];
    }
    stdoutProperties.forEach((key, index) => {
      if (descriptors[index]) Object.defineProperty(process.stdout, key, descriptors[index]);
      else delete process.stdout[key];
    });
  }
  const source = await readFile(new URL("../lib/build-report.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(source, /(?:from\s+|import\s*\(\s*|import\s+)["']\.{1,2}\//);
  console.log("检查通过：构建日志、终端宽度、进度心跳与历史 profile 兼容。");
}

try {
  await checkBuildReport();
  const zip = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  for (const [filename, content] of [
    ["fonts/kaiming-sans-variable.woff2", "wOF2sans"],
    ["fonts/kaiming-serif-variable.woff2", "wOF2serif"],
    ["index.css", "@font-face {}"], ["LICENSE", "OFL"], ["README.md", "not a public asset"],
  ]) await zip.add(`KaimingPunctuation-VF/${filename}`, new Uint8ArrayReader(Buffer.from(content)));
  const archive = await zip.close();
  const checksum = createHash("sha256").update(archive).digest("hex");
  const fonts = path.join(fixture, "kaiming");
  await extractKaiming(archive, checksum, fonts);
  assert.equal(await readFile(path.join(fonts, "Sans-VF.woff2"), "utf8"), "wOF2sans");
  await assert.rejects(readFile(path.join(fonts, "README.md")), { code: "ENOENT" });
  await assert.rejects(extractKaiming(archive, "0".repeat(64), fonts), /checksum mismatch/);
  const ciEnv = { WRANGLER_CI_OVERRIDE_NAME: "mori-website", WRANGLER_CI_MATCH_TAG: "website-tag", CLOUDFLARE_API_TOKEN: "test-token" };
  assert.deepEqual(contentDeploymentEnvironment(ciEnv), { CLOUDFLARE_API_TOKEN: "test-token" });
  assert.equal(ciEnv.WRANGLER_CI_OVERRIDE_NAME, "mori-website", "primary Worker must retain Workers Builds identity checks");
  for (const value of ["../private.md", "/private.md", "a/../private.md", "a/.env", "C:/private.md", "a\\private.md", "a//b", "a\0b"]) {
    assert.throws(() => publishedPath(value));
  }
  const manifest = { managedFiles: ["index.json", "post.md", "en/post.md", "images/avatars.json", ".nojekyll"] };
  await put("blog/.publish-manifest.json", manifest);
  await put("blog/index.json", [{ id: "post", path: "post.md", translations: { en: { path: "en/post.md" } } }]);
  await put("blog/post.md", "public source");
  await put("blog/en/post.md", "public translation");
  await put("blog/images/avatars.json", { version: 1, avatars: {} });
  await put("blog/private.md", "must not be published");
  const output = path.join(fixture, "published");
  await copyBlogExport(path.join(fixture, "blog"), path.join(output, "post"));
  assert.equal(await readFile(path.join(output, "post/en/post.md"), "utf8"), "public translation");
  for (const filename of ["private.md", ".publish-manifest.json", ".nojekyll"]) {
    await assert.rejects(readFile(path.join(output, "post", filename)), { code: "ENOENT" });
  }
  await put("private/secret.md", "private source");
  await symlink(path.join(fixture, "private"), path.join(fixture, "blog/escape"), process.platform === "win32" ? "junction" : "dir");
  await assert.rejects(fileInside(path.join(fixture, "blog"), "escape/secret.md"), /escapes export/);
  await put("blog/.publish-manifest.json", { managedFiles: ["index.json", "../private/secret.md"] });
  await assert.rejects(copyBlogExport(path.join(fixture, "blog"), path.join(fixture, "invalid")), /Invalid content path/);

  const chapter = { path: "0/1 自序.md", uuid: "7d5e9b50-a9cb-428a-9264-903046354e22", routeCode: "TmSZ6v" };
  const novelIndex = { 0: { volumeInfo: { uuid: "6f71a138-0301-4ba3-a6a6-2a50d8c3badf", title: "正文之前" }, chapters: [chapter] } };
  await put("novel/index.json", novelIndex);
  await put("novel/0/1 自序.md", "stable chapter");
  await put("novel/0/.volume_uuid", { uuid: novelIndex[0].volumeInfo.uuid });
  await put("novel/images/avatars.json", { version: 1, avatars: {} });
  const novel = path.join(fixture, "novel");
  const before = await novelMetadataFingerprint(novel);
  await validateNovelSourceIdentities(novel);
  await put("novel/0/.volume_uuid", "invalid JSON");
  await assert.rejects(validateNovelSourceIdentities(novel), /稳定元数据尚未回写/);
  await put("novel/0/.volume_uuid", { uuid: novelIndex[0].volumeInfo.uuid });
  await put("novel/index.json", { ...novelIndex });
  assert.equal(await novelMetadataFingerprint(novel), before, "index regeneration must not alter identity fingerprint");
  await validateNovelExport(novel);
  await copyTree(novel, path.join(output, "novel"));
  await assert.rejects(readFile(path.join(output, "novel/0/.volume_uuid")), { code: "ENOENT" });
  await put("novel/0/1 自序.md", "changed metadata");
  assert.notEqual(await novelMetadataFingerprint(novel), before);
  await put("novel/index.json", { 0: { ...novelIndex[0], chapters: [chapter, chapter] } });
  await assert.rejects(validateNovelExport(novel), /Invalid novel chapter identity/);

  process.env.CONTENT_BUILD_DIR = output;
  process.env.VITE_BLOG_RAW = "https://raw.komori.cc/post";
  process.env.VITE_NOVEL_RAW = "https://raw.komori.cc/novel";
  let networkCalls = 0;
  globalThis.fetch = async () => { networkCalls++; throw new Error("unexpected network request"); };
  assert.equal(await (await fetchContent("https://raw.komori.cc/post/en/post.md?v=revision")).text(), "public translation");
  assert.equal(await (await fetchContent("https://raw.komori.cc/novel/0/1%20%E8%87%AA%E5%BA%8F.md")).text(), "stable chapter");
  assert.equal((await fetchContent("https://raw.komori.cc/post/missing.md")).status, 404);
  await assert.rejects(fetchContent("https://raw.komori.cc/post/images/%2E%2E%2Fprivate.md"), /Invalid content path/);
  assert.equal(networkCalls, 0, "builds must never silently fetch a previous published snapshot");

  const env = {
    ASSETS: { fetch: async (request) => new Response(new URL(request.url).pathname, { headers: { "X-Source": "assets" } }) },
  };
  let response = await worker.fetch(new Request("https://raw.komori.cc/post/index.json"), env);
  assert.equal(response.headers.get("X-Source"), "assets");
  assert.equal(await response.text(), "/post/index.json");
  for (const filename of ["/kaiming/Sans-VF.woff2", "/kaiming/Serif-VF.woff2", "/kaiming/index.css"]) {
    response = await worker.fetch(new Request(`https://raw.komori.cc${filename}`), env);
    assert.equal(response.headers.get("X-Source"), "assets");
    assert.equal(await response.text(), filename);
    assert.equal((await worker.fetch(new Request(`https://raw.komori.cc${filename}`, { method: "OPTIONS" }), env)).status, 204);
  }
  assert.equal((await worker.fetch(new Request("https://raw.komori.cc/images/other.gif"), env)).status, 404);
  assert.equal((await worker.fetch(new Request("https://raw.komori.cc/images/spin.gif"), env)).status, 404);
  assert.equal((await worker.fetch(new Request("https://raw.komori.cc/poster/index.json"), env)).status, 404);
  response = await worker.fetch(new Request("https://raw.komori.cc/novel/index.json", { method: "OPTIONS" }), env);
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "*");
  for (const filename of [
    "/novel/1/chapter.md", "/novel/1/chapter%2emd", "/novel/images/avatar/name.webp",
    "/novel/images/_optimized/private.webp", "/giscus/themes.css",
  ]) {
    response = await worker.fetch(new Request(`https://raw.komori.cc${filename}`), env);
    assert.equal(response.status, 404, filename);
    assert.match(response.headers.get("Cache-Control"), /no-store/);
  }
  assert.equal((await worker.fetch(new Request("https://raw.komori.cc/post/index.json", { method: "POST" }), env)).status, 405);
  console.log("检查通过：博客、小说公开目录、字体和旧小说路径拒绝规则。");
} finally {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  await removeBuildDirectory(fixture, temp);
}
