import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const port = Number(process.env.MORI_DEV_PORT || 5173);
const origin = `http://localhost:${port}`;
const fetchLocal = (path, options) => {
  const url = new URL(path, origin);
  assert.equal(url.origin, origin);
  return fetch(url, { redirect: "manual", signal: AbortSignal.timeout(20_000), ...options });
};

async function signIn(fixture) {
  const cookies = new Map();
  let path = "/auth/login?fixture=" + fixture;
  for (let index = 0; index < 4; index++) {
    const response = await fetchLocal(path, { headers: { Cookie: [...cookies.values()].join("; ") } });
    for (const header of response.headers.getSetCookie()) {
      const pair = header.split(";")[0];
      cookies.set(pair.split("=")[0], pair);
    }
    assert.equal(response.status, 303, "Local auth redirect");
    path = response.headers.get("Location");
    if (new URL(path, origin).pathname === "/") break;
  }
  return [...cookies.values()].join("; ");
}

const release = await fetchLocal("/site-data/novel-release.json").then((response) => response.json());
const book = `/api/novel/${release.version}`;
const chapter = Object.values(release.catalog)[0].chapters[0].path;
const path = book + "/chapters/" + chapter;
assert.equal((await fetchLocal(path)).status, 401);
for (const [account, expected] of [["reader", 200], ["restricted", 403], ["expired", 401], ["revoked", 401]]) {
  const cookie = await signIn(account);
  const session = await fetchLocal("/api/auth/session", { headers: { Cookie: cookie } });
  assert.equal(session.status, expected === 401 ? 401 : 200, account + " session");
  assert.equal((await fetchLocal(path, { headers: { Cookie: cookie } })).status, expected, account + " chapter");
}

const cookie = await signIn("reader");
for (const resource of ["/search/pagefind-entry.json", "/search/pagefind.js", "/assets/images/local.svg"]) {
  const response = await fetchLocal(book + resource, { headers: { Cookie: cookie } });
  assert.equal(response.status, 200, resource);
  assert.match(response.headers.get("Cache-Control"), /no-store/);
}
const registry = await fetchLocal("/site-data/discussion-targets.json").then((response) => response.json());
const article = Object.keys(registry.articles)[0];
const discussion = "/api/comments?scope=article&target=" + encodeURIComponent(article);
const thread = async (session = cookie) => fetchLocal(discussion + "&sort=newest", {
  headers: { Cookie: session },
}).then((response) => response.json());
const write = (action, fields = {}, session = cookie) => fetchLocal(discussion, {
  method: "POST", headers: { Origin: origin, Cookie: session, "Content-Type": "application/json" },
  body: JSON.stringify({ action, requestId: randomUUID(), ...fields }),
});
const counts = async () => {
  const response = await fetchLocal("/api/github/discussions/counts", {
    method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ sourceType: "article", scope: "content-total", contents: [{ contentId: article, discussionTerm: article }] }),
  });
  assert.equal(response.status, 200);
  return (await response.json()).counts[article];
};
const attachmentEndpoint = "/api/comments/attachments?scope=article&target=" + encodeURIComponent(article);
const capabilities = await fetchLocal(attachmentEndpoint, { headers: { Cookie: cookie } });
assert.equal(capabilities.status, 200);
assert.equal((await capabilities.json()).available, true);
const signatures = {
  png: "\x89PNG\r\n\x1a\n", jpg: "\xff\xd8\xff", jpeg: "\xff\xd8\xff", gif: "GIF89a",
  svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>', webp: "RIFF0000WEBP",
  mp4: "0000ftypisom", mov: "0000ftypqt  ", webm: "\x1aE\xdf\xa3",
};
const { mediaAttachmentTypes, attachmentMarkdown } = await import("../../shared/comment-attachments.js");
const attachmentReferences = [];
for (const [extension, type] of Object.entries(mediaAttachmentTypes)) {
  const bytes = Uint8Array.from(signatures[extension], (character) => character.charCodeAt(0));
  const response = await fetchLocal(attachmentEndpoint, {
    method: "POST", headers: {
      Origin: origin, Cookie: cookie, "Content-Type": type.mime,
      "X-Attachment-Name": encodeURIComponent("附件." + extension), "X-Attachment-Size": String(bytes.length),
    }, body: bytes,
  });
  assert.equal(response.status, 201, extension);
  const attachment = await response.json();
  assert.equal(attachment.name, "附件." + extension);
  const path = new URL(attachment.url).pathname;
  assert.equal((await fetchLocal(path)).status, 401);
  const downloaded = await fetchLocal(path, { headers: { Cookie: cookie } });
  assert.equal(downloaded.status, 200);
  assert.equal(downloaded.headers.get("Content-Type"), type.mime);
  assert.deepEqual(new Uint8Array(await downloaded.arrayBuffer()), bytes);
  attachmentReferences.push(attachmentMarkdown(attachment));
}
const anonymousUpload = await fetchLocal(attachmentEndpoint, {
  method: "POST", headers: { Origin: origin, "X-Attachment-Name": "file.png", "X-Attachment-Size": "8", "Content-Type": "image/png" },
  body: "12345678",
});
assert.equal(anonymousUpload.status, 401);
const otherFile = await fetchLocal(attachmentEndpoint, {
  method: "POST", headers: { Origin: origin, Cookie: cookie, "X-Attachment-Name": "file.pdf", "X-Attachment-Size": "1", "Content-Type": "application/pdf" }, body: "x",
});
assert.equal(otherFile.status, 415);
const initialCount = await counts();
const body = "本地联调 " + randomUUID() + "\n\n" + attachmentReferences.join("\n\n");
assert.equal((await write("post", { body }, "")).status, 401);
const posted = await write("post", { body });
assert.equal(posted.status, 200);
const comment = (await thread()).discussion.comments.nodes.find((node) => node.body === body);
assert.equal(comment.viewerCanUpdate, true);
const { id } = comment;
assert.equal((await write("edit", { id, body }, await signIn("restricted"))).status, 403);
assert.equal((await write("edit", { id, body: body + " 编辑" })).status, 200);
assert.equal((await write("reply", { id, body })).status, 200);
assert.equal((await write("add", { id, reaction: "HEART" })).status, 200);
const updated = (await thread()).discussion.comments.nodes.find((node) => node.id === id);
assert.equal(updated.body, body + " 编辑");
assert.equal(updated.replies.totalCount, 1);
assert.equal(updated.reactionGroups.find(({ content }) => content === "HEART").viewerHasReacted, true);
assert.equal(await counts(), initialCount + 2);
assert.equal((await write("remove", { id, reaction: "HEART" })).status, 200);
const admin = await signIn("admin");
const adminSession = await fetchLocal("/api/auth/session", { headers: { Cookie: admin } }).then((response) => response.json());
assert.equal(adminSession.isAdmin, true);

// 本地开发测试账号列表、新建、复选登录与删除清理
const localAccountsInitial = await fetchLocal("/auth/local/accounts");
assert.equal(localAccountsInitial.status, 200);
const initialAccountsData = await localAccountsInitial.json();
assert.deepEqual(initialAccountsData.presets.map((item) => item.fixture), ["admin", "staff", "reader", "site", "restricted"]);
assert.ok(["user", "member"].includes(initialAccountsData.defaultRole));
// 本站独立账号（未绑定 GitHub）登录与评论未绑定拦截校验
const siteCookie = await signIn("site");
const siteSession = await fetchLocal("/api/auth/session", { headers: { Cookie: siteCookie } }).then((response) => response.json());
assert.equal(siteSession.profile.githubLinked, false);
assert.equal(siteSession.profile.hasPassword, true);
const unlinkedAttachment = await fetchLocal(attachmentEndpoint, { headers: { Cookie: siteCookie } });
assert.equal(unlinkedAttachment.status, 409);
assert.equal((await unlinkedAttachment.json()).error, "GITHUB_NOT_LINKED");
const authBootstrap = await fetchLocal("/auth-center/api/bootstrap");
assert.equal(authBootstrap.status, 200);
assert.ok(Array.isArray((await authBootstrap.json()).providers));
const createdRes = await fetchLocal("/auth/local/accounts", {
  method: "POST",
  headers: { Origin: origin, "Content-Type": "application/json" },
  body: JSON.stringify({ name: "本地测试员", role: "user" }),
});
assert.equal(createdRes.status, 201);
const { account: createdAccount } = await createdRes.json();
assert.equal(createdAccount.name, "本地测试员");
assert.equal(createdAccount.role, "user");
assert.match(createdAccount.fixture, /^guest-[a-z0-9]{1,12}$/);
const listedAfterCreate = await fetchLocal("/auth/local/accounts").then((response) => response.json());
assert.ok(listedAfterCreate.custom.some((item) => item.fixture === createdAccount.fixture));
const createdCookie = await signIn(createdAccount.fixture);
const createdSession = await fetchLocal("/api/auth/session", { headers: { Cookie: createdCookie } }).then((response) => response.json());
assert.equal(createdSession.profile.name, "本地测试员");
assert.equal(createdSession.role, "user");
assert.equal(createdSession.canReadNovel, false);
assert.equal((await fetchLocal("/auth/local/accounts/admin", { method: "DELETE", headers: { Origin: origin, Cookie: admin } })).status, 400);
assert.equal((await fetchLocal("/auth/local/accounts/" + createdAccount.fixture, { method: "DELETE", headers: { Origin: origin, Cookie: createdCookie } })).status, 409);
assert.equal((await fetchLocal("/auth/local/accounts/" + createdAccount.fixture, { method: "DELETE", headers: { Origin: origin, Cookie: admin } })).status, 200);
const listedAfterDelete = await fetchLocal("/auth/local/accounts").then((response) => response.json());
assert.ok(!listedAfterDelete.custom.some((item) => item.fixture === createdAccount.fixture));
const adminResource = (path, session = admin) => fetchLocal("/api/admin/" + path, { headers: { Cookie: session } });
for (const path of ["users", "comments", "media", "system", "audit"]) {
  assert.equal((await adminResource(path, cookie)).status, 403, path + " forbidden");
}
for (const path of ["announcements", "users", "site-config", "analytics?days=7", "comments", "media", "system", "audit"]) {
  const response = await adminResource(path);
  assert.equal(response.status, 200, path);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
}

// 公开媒体桶默认轮播照片读取与后台上传/清理闭环
const defaultSlide = await fetchLocal("/api/media/slides/ginkgo.webp");
assert.equal(defaultSlide.status, 200, "default slide from local R2");
assert.equal(defaultSlide.headers.get("Content-Type"), "image/webp");
assert.equal(defaultSlide.headers.get("X-Content-Type-Options"), "nosniff");
assert.ok((await defaultSlide.arrayBuffer()).byteLength > 1000);
const initialMedia = await adminResource("media").then((response) => response.json());
assert.ok(initialMedia.totalCount >= 14, "seeded slide count");
assert.equal(initialMedia.items.find((item) => item.key === "slides/ginkgo.webp")?.inUse, true);
const sampleWebp = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20, ...Array.from(randomUUID(), (c) => c.charCodeAt(0))]);
const uploadedMediaRes = await fetchLocal("/api/admin/media", {
  method: "POST",
  headers: {
    Origin: origin,
    Cookie: admin,
    "Content-Type": "image/webp",
    "X-Media-Name": "dev-check.webp",
    "X-Media-Size": String(sampleWebp.byteLength),
  },
  body: sampleWebp,
});
assert.equal(uploadedMediaRes.status, 201, "upload slide to local R2");
const uploadedMedia = await uploadedMediaRes.json();
const fetchedUploaded = await fetchLocal(uploadedMedia.url);
assert.equal(fetchedUploaded.status, 200);
assert.deepEqual(new Uint8Array(await fetchedUploaded.arrayBuffer()), sampleWebp);
const deletedMedia = await fetchLocal("/api/admin/media/" + encodeURIComponent(uploadedMedia.key.slice("slides/".length)), {
  method: "DELETE",
  headers: { Origin: origin, Cookie: admin, "Content-Type": "application/json" },
  body: "{}",
});
assert.equal(deletedMedia.status, 200, "delete temporary uploaded slide");
const configuration = await adminResource("site-config").then((response) => response.json());
const adminWrite = (path, method, data) => fetchLocal("/api/admin/" + path, {
  method,
  headers: { Origin: origin, Cookie: admin, "Content-Type": "application/json" },
  body: JSON.stringify(data),
});
const configWrites = await Promise.all([1, 2].map((number) => adminWrite("site-config", "PUT", {
  expectedUpdatedAt: configuration.updatedAt,
  overrides: { ...configuration.overrides, site: { ...configuration.overrides.site, footerCopyright: "Local " + number } },
})));
assert.deepEqual(configWrites.map((response) => response.status).sort(), [200, 409]);
const updatedConfig = await configWrites.find((response) => response.ok).json();
const { backups } = await adminResource("site-config/backups").then((response) => response.json());
const restoredConfig = await adminWrite("site-config/backups/" + backups[0].id + "/restore", "POST", {
  expectedUpdatedAt: updatedConfig.updatedAt,
});
assert.equal(restoredConfig.status, 200);
assert.deepEqual((await restoredConfig.json()).overrides, configuration.overrides);

const locked = await write("lock", { reason: "RESOLVED" }, admin);
assert.equal(locked.status, 200);
assert.equal((await thread(admin)).discussion.locked, true);
assert.equal((await write("unlock", {}, admin)).status, 200);
assert.equal((await thread(admin)).discussion.locked, false);
assert.equal((await write("minimize", { id, reason: "SPAM" }, admin)).status, 200);
const hidden = (await thread(admin)).discussion.comments.nodes.find((node) => node.id === id);
assert.equal(hidden.isMinimized, true);
assert.equal(hidden.viewerCanUnminimize, true);
assert.equal(hidden.body, "");
assert.equal((await write("unminimize", { id }, admin)).status, 200);
assert.equal((await thread(admin)).discussion.comments.nodes.find((node) => node.id === id).isMinimized, false);
assert.equal((await write("delete", { id })).status, 200);
assert.equal(await counts(), initialCount);
for (const endpoint of ["announcements", "changelog"]) {
  const response = await fetchLocal("/api/" + endpoint);
  assert.equal(response.status, 200, endpoint);
  const data = await response.json();
  assert.equal(data.schemaVersion, 1, endpoint);
  assert.ok(Array.isArray(data.items), endpoint);
}
assert.equal((await fetchLocal("/api/auth/logout", { method: "POST", headers: { Origin: origin, Cookie: cookie } })).status, 200);
assert.equal((await fetchLocal(path, { headers: { Cookie: cookie } })).status, 401);
console.log("检查通过：本地登录、管理员、评论治理、公告、统计、站点配置、小说权限与退出。");
