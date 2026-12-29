import assert from "node:assert/strict";
import { registerHooks } from "node:module";

import {
  diffAnnouncements,
  findRevisionRollback,
  parseAnnouncementMarkdown as parseAnnouncementSource,
  parseAnnouncementsJson,
  renderAnnouncementMarkdown as renderAnnouncementSource,
  validateAnnouncement as validateAnnouncementSource,
} from "../release/announcement.mjs";
import {
  isExternalAnnouncementHref,
  isValidAnnouncementHref,
  normalizeAnnouncementsPayload,
} from "../../shared/announcements.js";
import {
  announcementKey,
  getPrioritizedActiveAnnouncements,
  getUnreadAnnouncements,
  getUnpromptedAnnouncements,
  isAnnouncementRead,
  withAnnouncementRead,
} from "../../src/features/announcements/utils/state.js";
import {
  announcementChanges,
  createAnnouncementDraft,
  hasDraftChanges,
  localDate,
  mergeDraftWithLatest,
  previewAnnouncementFromDraft,
  sameAnnouncementRecord,
  validateAnnouncementDraft,
} from "../../src/features/announcements/utils/draft.js";
import { formatAnnouncementDate } from "../../src/features/announcements/utils/format.js";
import { editMarkdown } from "../../src/features/markdown/utils/edit-markdown.js";
import {
  MARKDOWN_MODE_STANDARD,
  renderMarkdown,
} from "../../src/features/markdown/utils/render-markdown.js";

// Announcement requests do not create game rooms. Their platform constructor
// is covered by the game checks and must not be instantiated in this Node test.
const platform = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "cloudflare:workers") return {
      url: 'data:text/javascript,export class DurableObject { constructor() { throw new Error("Game rooms are outside announcement checks"); } }',
      shortCircuit: true,
    };
    return nextResolve(specifier, context);
  },
});
let worker;
try { ({ default: worker } = await import("../../workers/api/router.js")); }
finally { platform.deregister(); }

const ORIGIN = "https://komori.cc";
const ENDPOINT = "https://api.komori.cc/announcements";

const createRequest = (method = "GET") =>
  new Request(ENDPOINT, {
    method,
    headers: { Origin: ORIGIN },
  });

const createEnv = (payload) => ({
  ALLOWED_ORIGIN: ORIGIN,
  ANNOUNCEMENTS_KV: {
    async get(key) {
      assert.equal(key, "announcements:v1");
      if (payload === null || typeof payload === "string") return payload;
      return JSON.stringify(payload);
    },
  },
});

const validPayload = (items = []) => ({
  schemaVersion: 1,
  updatedAt: new Date().toISOString(),
  items,
});

const responseJson = async (request, env) => {
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    const response = await worker.fetch(request, env);
    return { response, body: await response.json(), warnings };
  } catch (error) {
    for (const args of warnings) warn(...args);
    throw error;
  } finally {
    console.warn = warn;
  }
};

{
  const { response, body } = await responseJson(createRequest(), {
    ALLOWED_ORIGIN: ORIGIN,
  });
  assert.equal(response.status, 503);
  assert.equal(body.error, "ANNOUNCEMENTS_UNAVAILABLE");
  assert.equal(response.headers.get("Cache-Control"), "no-store");
}

{
  const { response, body } = await responseJson(
    createRequest(),
    createEnv(null),
  );
  assert.equal(response.status, 503);
  assert.equal(body.error, "ANNOUNCEMENTS_UNAVAILABLE");
}

{
  const { response, body } = await responseJson(
    createRequest(),
    createEnv("not-json"),
  );
  assert.equal(response.status, 503);
  assert.equal(body.error, "INVALID_ANNOUNCEMENTS");
}

{
  const { response, body } = await responseJson(
    createRequest(),
    createEnv(`\uFEFF${JSON.stringify(validPayload())}`),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(body.items, []);
}

{
  const { response, body } = await responseJson(
    createRequest(),
    createEnv({ schemaVersion: 2, updatedAt: "invalid", items: [] }),
  );
  assert.equal(response.status, 503);
  assert.equal(body.error, "INVALID_ANNOUNCEMENTS");
}

{
  const { response, body } = await responseJson(
    createRequest(),
    createEnv(validPayload()),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(body.items, []);
  assert.equal(body.schemaVersion, 1);
  assert.ok(Number.isFinite(Date.parse(body.serverTime)));
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), ORIGIN);
  assert.match(response.headers.get("Cache-Control"), /s-maxage=60/);
}

{
  const now = Date.now();
  const base = {
    revision: 1,
    summary: "摘要",
    body: "正文",
    tone: "info",
    priority: "normal",
  };
  const items = [
    {
      ...base,
      id: "active",
      title: "当前公告",
      pinned: true,
      startsAt: new Date(now - 60_000).toISOString(),
      endsAt: new Date(now + 60_000).toISOString(),
    },
    {
      ...base,
      id: "expired",
      title: "过期公告",
      startsAt: new Date(now - 120_000).toISOString(),
      endsAt: new Date(now - 60_000).toISOString(),
    },
    {
      ...base,
      id: "future",
      title: "未来公告",
      startsAt: new Date(now + 60_000).toISOString(),
    },
    {
      ...base,
      id: "active",
      title: "重复公告",
      startsAt: new Date(now - 30_000).toISOString(),
    },
    {
      ...base,
      id: "invalid",
      title: "无效公告",
      tone: "success",
      startsAt: new Date(now - 30_000).toISOString(),
    },
    {
      ...base,
      id: "invalid-pinned",
      title: "置顶字段类型错误",
      pinned: "true",
      startsAt: new Date(now - 30_000).toISOString(),
    },
    {
      ...base,
      id: "string-revision",
      revision: "1",
      title: "修订号类型错误",
      startsAt: new Date(now - 30_000).toISOString(),
    },
  ];

  const { response, body } = await responseJson(
    createRequest(),
    createEnv(validPayload(items)),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(
    body.items.map(({ id, active, pinned }) => ({ id, active, pinned })),
    [
      { id: "active", active: true, pinned: true },
      { id: "expired", active: false, pinned: false },
    ],
  );
}

{
  const { response } = await responseJson(
    createRequest("POST"),
    createEnv(validPayload()),
  );
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("Allow"), "GET");
}

{
  const response = await worker.fetch(createRequest("OPTIONS"), {});
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "*");
}

{
  const html = renderMarkdown(
    "# 标题\n\n**强调**、[链接](https://example.com)、`代码`、~~删除~~ 和 <b>HTML</b>\n\n- 列表\n\n```mermaid\ngraph TD\n```",
    { mode: MARKDOWN_MODE_STANDARD },
  );
  assert.match(html, /<h1>标题<\/h1>/);
  assert.match(html, /<strong>强调<\/strong>/);
  assert.match(html, /<a href="https:\/\/example.com">链接<\/a>/);
  assert.match(html, /<ul>/);
  assert.match(html, /<code>代码<\/code>/);
  assert.match(html, /<s>删除<\/s>/);
  assert.match(html, /language-mermaid/);
  assert.match(html, /<b>HTML<\/b>/);
  assert.doesNotMatch(html, /<markdown-/);
}

{
  const payload = {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    serverTime: new Date().toISOString(),
    items: [
      {
        id: "revision-test",
        revision: 2,
        title: "修订测试",
        summary: "摘要",
        body: "正文",
        tone: "warning",
        priority: "important",
        pinned: true,
        startsAt: new Date().toISOString(),
        endsAt: null,
        active: true,
      },
      {
        id: "revision-test",
        revision: 3,
        title: "重复项",
        summary: "摘要",
        body: "正文",
        tone: "info",
        priority: "normal",
        startsAt: new Date().toISOString(),
        endsAt: null,
        active: true,
      },
      {
        id: "legacy-item",
        revision: 1,
        title: "兼容旧公告",
        summary: "摘要",
        body: "正文",
        tone: "info",
        priority: "normal",
        startsAt: new Date().toISOString(),
        endsAt: null,
        active: true,
      },
      {
        id: "invalid-pinned-client",
        revision: 1,
        title: "错误置顶字段",
        summary: "摘要",
        body: "正文",
        tone: "info",
        priority: "normal",
        pinned: "true",
        startsAt: new Date().toISOString(),
        endsAt: null,
        active: true,
      },
    ],
  };
  const normalized = normalizeAnnouncementsPayload(payload);
  assert.equal(normalized.items.length, 2);
  assert.equal(normalized.items[0].revision, 2);
  assert.equal(normalized.items[0].pinned, true);
  assert.equal(normalized.items[1].pinned, false);
  assert.throws(
    () => normalizeAnnouncementsPayload({ ...payload, serverTime: "invalid" }),
    /无效的数据结构/,
  );
}

{
  const revisionOne = { id: "revision", revision: 1, active: true };
  const revisionTwo = { id: "revision", revision: 2, active: true };
  const expired = { id: "expired", revision: 1, active: false };
  const readRevisions = withAnnouncementRead({}, revisionOne);

  assert.equal(isAnnouncementRead(readRevisions, revisionOne), true);
  assert.equal(isAnnouncementRead(readRevisions, revisionTwo), false);
  assert.deepEqual(getUnreadAnnouncements([revisionOne, revisionTwo, expired], readRevisions), [
    revisionTwo,
  ]);

  const promptedKeys = new Set([announcementKey(revisionTwo)]);
  assert.deepEqual(
    getUnpromptedAnnouncements([revisionTwo], promptedKeys),
    [],
  );

  const anotherRead = { id: "another-read", revision: 1, active: true };
  const anotherUnread = { id: "another-unread", revision: 1, active: true };
  const pinnedRead = {
    id: "pinned-read",
    revision: 1,
    active: true,
    pinned: true,
  };
  const pinnedUnread = {
    id: "pinned-unread",
    revision: 1,
    active: true,
    pinned: true,
  };
  const mixedAnnouncements = [
    revisionOne,
    anotherUnread,
    pinnedRead,
    expired,
    anotherRead,
    revisionTwo,
    pinnedUnread,
  ];
  assert.deepEqual(
    getPrioritizedActiveAnnouncements(mixedAnnouncements, {
      ...readRevisions,
      [anotherRead.id]: anotherRead.revision,
      [pinnedRead.id]: pinnedRead.revision,
    }).map((announcement) => announcement.id),
    [
      "pinned-unread",
      "pinned-read",
      "another-unread",
      "revision",
      "revision",
      "another-read",
    ],
  );
  assert.deepEqual(
    mixedAnnouncements.map((announcement) => announcement.id),
    [
      "revision",
      "another-unread",
      "pinned-read",
      "expired",
      "another-read",
      "revision",
      "pinned-unread",
    ],
  );
}

{
  const sourceAnnouncement = {
    id: "cli-test",
    revision: 1,
    title: "CLI 测试",
    summary: "测试 Markdown 公告的解析和生成。",
    body: "正文包含 **强调**。",
    tone: "info",
    priority: "normal",
    pinned: true,
    startsAt: "2026-09-12T16:00:00+08:00",
  };
  const markdown = renderAnnouncementSource(sourceAnnouncement);
  const parsed = parseAnnouncementSource(markdown, "cli-test.md");
  assert.equal(parsed.id, sourceAnnouncement.id);
  assert.equal(parsed.revision, 1);
  assert.equal(parsed.pinned, true);
  assert.equal(parsed.body, sourceAnnouncement.body);
  assert.match(markdown, /pinned: true/);
  const legacyAnnouncement = { ...sourceAnnouncement };
  delete legacyAnnouncement.pinned;
  assert.equal(validateAnnouncementSource(legacyAnnouncement).pinned, false);
  assert.equal(
    Date.parse(parsed.startsAt),
    Date.parse(sourceAnnouncement.startsAt),
  );
  assert.throws(
    () =>
      validateAnnouncementSource({
        ...sourceAnnouncement,
        endsAt: "2026-09-12T15:00:00+08:00",
      }),
    /endsAt 必须晚于 startsAt/,
  );

  const changed = { ...sourceAnnouncement, revision: 2 };
  const diff = diffAnnouncements(
    [changed, { ...sourceAnnouncement, id: "added" }],
    [sourceAnnouncement, { ...sourceAnnouncement, id: "removed" }],
  );
  assert.deepEqual(diff.added.map((item) => item.id), ["added"]);
  assert.deepEqual(diff.changed.map((item) => item.id), ["cli-test"]);
  assert.deepEqual(diff.removed.map((item) => item.id), ["removed"]);
  assert.equal(
    findRevisionRollback([sourceAnnouncement], [changed])?.id,
    "cli-test",
  );
  assert.deepEqual(parseAnnouncementsJson(`\uFEFF${JSON.stringify({ ok: true })}`), {
    ok: true,
  });
}

{
  // 草稿校验、差异计算、时间保精度与多语言日期格式
  assert.equal(localDate(""), "");
  assert.equal(localDate("not-a-date"), "");

  const original = {
    id: "keep-seconds",
    revision: 2,
    title: "原标题",
    summary: "原摘要",
    body: "原正文",
    tone: "info",
    priority: "normal",
    pinned: false,
    startsAt: "2026-09-12T16:05:37.456Z",
    endsAt: "2026-09-20T16:05:37.456Z",
    status: "active",
  };
  const draft = createAnnouncementDraft(original);
  assert.equal(hasDraftChanges(draft, original), false);
  assert.equal(validateAnnouncementDraft(draft).valid, true);

  // 仅改正文时不得截断原始发布/结束时间的秒数与毫秒
  draft.body = "更新后的正文";
  assert.equal(hasDraftChanges(draft, original), true);
  assert.deepEqual(announcementChanges(draft, original), { body: "更新后的正文" });

  // 恢复原值后不再被视为脏草稿
  draft.body = original.body;
  assert.equal(hasDraftChanges(draft, original), false);

  // 清空结束时间输出 null
  draft.endsAt = "";
  assert.deepEqual(announcementChanges(draft, original), { endsAt: null });

  // 起止时间相等、空白标题/摘要、保留 ID 必须判为无效
  assert.equal(
    validateAnnouncementDraft({ ...draft, endsAt: draft.startsAt }).endsBeforeStart,
    true,
  );
  assert.equal(
    validateAnnouncementDraft({ ...draft, endsAt: draft.startsAt }).valid,
    false,
  );
  assert.equal(
    validateAnnouncementDraft({ ...draft, title: "   \n  " }).valid,
    false,
  );
  assert.equal(
    validateAnnouncementDraft({ ...draft, summary: "  " }).valid,
    false,
  );
  assert.equal(
    validateAnnouncementDraft(
      { ...createAnnouncementDraft(null), id: "backups", title: "t", summary: "s", body: "b" },
      { isNew: true },
    ).idInvalid,
    true,
  );

  // 规范字段对比忽略派生 status，合并保留本地修改字段
  assert.equal(sameAnnouncementRecord(original, { ...original, status: "expired" }), true);
  const remote = { ...original, revision: 3, summary: "远端摘要" };
  assert.equal(sameAnnouncementRecord(original, remote), false);
  const localDraft = { ...createAnnouncementDraft(original), body: "本地正文", bumpRevision: true };
  const merged = mergeDraftWithLatest(localDraft, original, remote);
  assert.equal(merged.summary, "远端摘要");
  assert.equal(merged.body, "本地正文");
  assert.equal(merged.bumpRevision, true);

  // 实时预览推导待发布状态与递增修订号
  const futureStart = new Date(Date.now() + 86_400_000).toISOString();
  const preview = previewAnnouncementFromDraft(
    { ...createAnnouncementDraft(original), startsAt: localDate(futureStart), endsAt: "", bumpRevision: true },
    original,
  );
  assert.equal(preview.status, "scheduled");
  assert.equal(preview.active, false);
  assert.equal(preview.revision, 3);

  // 4 种语言日期格式均保留完整年份与 24 小时时刻，且僧伽罗语带本地月份
  const sampleIso = "2026-12-28T13:00:00.000Z";
  for (const code of ["zh-CN", "en", "fr", "si"]) {
    const formatted = formatAnnouncementDate(sampleIso, true, code);
    assert.match(formatted, /2026/);
    assert.match(formatted, /21[:.]00/);
  }
  assert.match(formatAnnouncementDate(sampleIso, true, "si"), /දෙසැම්බර්/);

  // 跳转链接（action）校验、规范化、Markdown 往返、草稿差异与冲突合并
  assert.equal(isValidAnnouncementHref("/tools/image-converter"), true);
  assert.equal(isValidAnnouncementHref("https://example.com/path?a=1"), true);
  assert.equal(isValidAnnouncementHref("javascript:alert(1)"), false);
  assert.equal(isValidAnnouncementHref("//evil.example"), false);
  assert.equal(isValidAnnouncementHref("https://user:pass@example.com"), false);
  assert.equal(isExternalAnnouncementHref("/tools"), false);
  assert.equal(isExternalAnnouncementHref("https://example.com"), true);

  const withAction = {
    ...original,
    action: { href: "/tools/image-converter", label: "立即体验" },
  };
  const actionMd = renderAnnouncementSource(withAction);
  const parsedWithAction = parseAnnouncementSource(actionMd, "action.md");
  assert.deepEqual(parsedWithAction.action, {
    href: "/tools/image-converter",
    label: "立即体验",
  });
  const actionWithoutLabel = validateAnnouncementSource({
    ...original,
    action: { href: "https://example.com", label: "   " },
  });
  assert.deepEqual(actionWithoutLabel.action, { href: "https://example.com" });
  assert.throws(
    () =>
      validateAnnouncementSource({
        ...original,
        action: { href: "javascript:void(0)" },
      }),
    /action/,
  );
  assert.throws(
    () =>
      validateAnnouncementSource({
        ...original,
        action: { href: "/tools", label: "多行\n文案" },
      }),
    /action/,
  );

  const actionOriginal = {
    ...original,
    action: { href: "/tools/image-converter", label: "立即体验" },
  };
  const actionDraft = createAnnouncementDraft(actionOriginal);
  assert.equal(hasDraftChanges(actionDraft, actionOriginal), false);
  assert.equal(validateAnnouncementDraft(actionDraft).valid, true);
  assert.equal(
    sameAnnouncementRecord(actionOriginal, {
      ...actionOriginal,
      action: { href: "/tools/image-converter", label: "立即体验" },
    }),
    true,
  );
  assert.equal(
    sameAnnouncementRecord(actionOriginal, {
      ...actionOriginal,
      action: { href: "/tools/other", label: "立即体验" },
    }),
    false,
  );
  actionDraft.actionHref = "";
  actionDraft.actionLabel = "";
  assert.deepEqual(announcementChanges(actionDraft, actionOriginal), {
    action: null,
  });
  assert.equal(
    validateAnnouncementDraft({
      ...actionDraft,
      actionHref: "javascript:alert(1)",
    }).actionInvalid,
    true,
  );
  assert.equal(
    validateAnnouncementDraft({
      ...actionDraft,
      actionHref: "",
      actionLabel: "只有文案",
    }).actionInvalid,
    true,
  );
  const actionMerged = mergeDraftWithLatest(
    { ...createAnnouncementDraft(actionOriginal), actionHref: "https://example.com", actionLabel: "访问官网" },
    actionOriginal,
    { ...actionOriginal, revision: 3, summary: "远端更新" },
  );
  assert.equal(actionMerged.summary, "远端更新");
  assert.equal(actionMerged.actionHref, "https://example.com");
  assert.equal(actionMerged.actionLabel, "访问官网");

  // 统一 Markdown 格式化纯函数校验
  assert.equal(editMarkdown("bold", "hello world", 6, 11).text, "**world**");
  assert.equal(editMarkdown("italic", "hello", 0, 5).text, "_hello_");
  assert.equal(editMarkdown("code", "a`b", 0, 3).text, "`` a`b ``");
  assert.equal(editMarkdown("link", "docs", 0, 4).text, "[docs](https://)");
  assert.equal(editMarkdown("task", "one\ntwo", 0, 7).text, "- [ ] one\n- [ ] two");
  assert.match(editMarkdown("details", "hint", 0, 4).text, /> \[!NOTE\]-\n> hint/);
}

console.log("检查通过：公告内容、展示时间与发布流程。");
