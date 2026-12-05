import { adminCommentBatchActions, adminCommentScopes } from "../../shared/admin.js";
import { bookTerm, configuredDiscussionScopes } from "../../shared/discussions.js";
import { json } from "../auth/http.js";
import { moderateComment, moderationFields, validateModeration } from "../github/comment-moderation.js";
import { discussionEnvironment } from "../github/discussion-env.js";
import { purgeDiscussionCountsCache } from "../github/discussions.js";
import { discussionGithub } from "../github/installation.js";

const RECENT_COMMENTS_LIMIT = 10;

function inferScope(scopes, repoName, categoryId, title) {
  if (title === bookTerm) return "book";
  const match = Object.entries(scopes).find(([key, cfg]) =>
    key !== "book" &&
    cfg.repo.name.toLowerCase() === repoName.toLowerCase() &&
    cfg.category.id === categoryId,
  );
  return match?.[0] ?? "article";
}

function summarizeComment(comment, resolved = null) {
  const author = comment.author;
  const site =
    (author?.databaseId != null && resolved?.[`id:${author.databaseId}`]) ||
    (author?.login && resolved?.[`login:${author.login.toLowerCase()}`]) ||
    null;
  return {
    id: comment.id,
    author: author?.login ?? "ghost",
    displayName: site?.displayName || "",
    avatarUrl: site?.avatarUrl || author?.avatarUrl || "",
    body: comment.isMinimized ? "" : String(comment.body || ""),
    createdAt: comment.createdAt,
    isMinimized: Boolean(comment.isMinimized),
    minimizedReason: comment.minimizedReason ?? null,
    viewerCanMinimize: comment.viewerCanMinimize ?? !comment.isMinimized,
    viewerCanUnminimize: comment.viewerCanUnminimize ?? Boolean(comment.isMinimized),
  };
}

async function resolveDiscussionAuthors(env, rawComments) {
  const auth = env.MORI_COMMENT_AUTH;
  if (!auth || !rawComments.length) return {};
  const actors = rawComments
    .map((comment) => comment?.author)
    .filter(Boolean)
    .map((author) => ({
      providerUserId: author.databaseId != null ? String(author.databaseId) : "",
      login: author.login || "",
    }));
  if (!actors.length) return {};
  return auth.resolveAuthors(actors);
}

function countByScope(discussions) {
  const counts = { all: discussions.length, article: 0, novel: 0, locked: 0 };
  for (const item of discussions) {
    if (item.scope === "article" || item.scope === "article-paragraph") counts.article++;
    else counts.novel++;
    if (item.locked) counts.locked++;
  }
  return counts;
}

function filterDiscussions(discussions, scope, query) {
  const key = query.toLowerCase();
  return discussions.filter((item) => {
    if (scope === "article" && !["article", "article-paragraph"].includes(item.scope)) return false;
    if (scope === "novel" && !["book", "chapter", "novel-paragraph"].includes(item.scope)) return false;
    if (scope === "locked" && !item.locked) return false;
    if (!key) return true;
    return item.title.toLowerCase().includes(key) ||
      item.comments.some((c) =>
        c.author.toLowerCase().includes(key) ||
        (c.displayName && c.displayName.toLowerCase().includes(key)) ||
        c.body.toLowerCase().includes(key),
      );
  });
}

async function listLocalDiscussions(env, scopes) {
  const listed = await env.LOCAL_COMMENTS.list({ prefix: "thread:" });
  const threads = (await Promise.all(listed.keys.map(({ name }) => env.LOCAL_COMMENTS.get(name, "json")))).filter(Boolean);
  const prepared = threads.map((thread) => {
    const repoEntry = Object.values(scopes).find(({ repo }) => repo.id === thread.repository?.id);
    const repoName = repoEntry?.repo.name ?? "";
    const allComments = [];
    for (const c of thread.comments || []) {
      allComments.push(c);
      for (const r of c.replies || []) allComments.push(r);
    }
    const latest = allComments
      .toSorted((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0))
      .slice(0, RECENT_COMMENTS_LIMIT);
    return { thread, repoName, totalCount: allComments.length, latest };
  });
  const resolved = await resolveDiscussionAuthors(
    env,
    prepared.flatMap((entry) => entry.latest),
  );
  return prepared.map(({ thread, repoName, totalCount, latest }) => {
    const updatedAt = latest[0]?.createdAt ?? new Date(0).toISOString();
    return {
      id: thread.id,
      title: thread.title,
      url: thread.url,
      repo: repoName,
      category: thread.category?.id ?? "",
      scope: inferScope(scopes, repoName, thread.category?.id, thread.title),
      locked: Boolean(thread.locked),
      updatedAt,
      commentCount: totalCount,
      comments: latest.map((comment) => summarizeComment(comment, resolved)),
    };
  }).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

async function listGithubDiscussions(env, scopes, createClient) {
  const uniqueRepos = [...new Map(Object.values(scopes).map(({ repo }) => [repo.name.toLowerCase(), repo])).values()];
  const rawGroups = await Promise.all(uniqueRepos.map(async (repo) => {
    const github = await createClient(env, repo.name);
    const [owner, name] = repo.name.split("/");
    const data = await github.graphql(`
      query AdminDiscussions($owner: String!, $name: String!) {
        repository(owner: $owner, name: $name) {
          discussions(first: 30, orderBy: { field: UPDATED_AT, direction: DESC }) {
            nodes {
              id title url locked updatedAt
              category { id name }
              comments(last: ${RECENT_COMMENTS_LIMIT}) {
                totalCount
                nodes {
                  id body createdAt isMinimized minimizedReason
                  author { login avatarUrl ... on User { databaseId } }
                }
              }
            }
          }
        }
      }
    `, { owner, name });
    return (data.repository?.discussions?.nodes || []).map((node) => ({
      repoName: repo.name,
      node,
      comments: (node.comments?.nodes || []).toReversed(),
    }));
  }));
  const flat = rawGroups.flat();
  const resolved = await resolveDiscussionAuthors(
    env,
    flat.flatMap((entry) => entry.comments),
  );
  return flat.map(({ repoName, node, comments }) => ({
    id: node.id,
    title: node.title,
    url: node.url,
    repo: repoName,
    category: node.category?.name ?? "",
    scope: inferScope(scopes, repoName, node.category?.id, node.title),
    locked: Boolean(node.locked),
    updatedAt: node.updatedAt,
    commentCount: node.comments?.totalCount ?? 0,
    comments: comments.map((comment) => summarizeComment(comment, resolved)),
  })).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

async function moderateLocal(env, { discussionId, commentId, action, reason }) {
  const key = "thread:" + discussionId;
  const thread = await env.LOCAL_COMMENTS.get(key, "json");
  if (!thread) return json({ error: "NOT_FOUND" }, 404);
  if (action === "lock" || action === "unlock") {
    thread.locked = action === "lock";
  } else {
    let subject = null;
    for (const c of thread.comments || []) {
      if (c.id === commentId) { subject = c; break; }
      const reply = (c.replies || []).find((r) => r.id === commentId);
      if (reply) { subject = reply; break; }
    }
    if (!subject) return json({ error: "NOT_FOUND" }, 404);
    subject.isMinimized = action === "minimize";
    subject.minimizedReason = subject.isMinimized ? reason.toLowerCase().replaceAll("_", "-") : null;
  }
  await env.LOCAL_COMMENTS.put(key, JSON.stringify(thread));
  return json({ ok: true });
}

export async function handleAdminComments(env, method, rest, url, token, input, {
  createClient = discussionGithub, userGraphql,
} = {}) {
  let resolvedEnv = env;
  let scopes;
  try {
    resolvedEnv = env.LOCAL_COMMENTS ? env : await discussionEnvironment(env, { createClient });
    scopes = configuredDiscussionScopes(resolvedEnv);
  } catch (error) {
    console.error(JSON.stringify({ event: "admin_comments_github_unavailable", error: String(error?.message || error) }));
    return json({ error: "GITHUB_UNAVAILABLE" }, 503);
  }
  if (method === "GET" && !rest.length) {
    const scope = url.searchParams.get("scope") || "all";
    const q = (url.searchParams.get("q") || "").trim().slice(0, 120);
    if (!adminCommentScopes.includes(scope)) return json({ error: "INVALID_QUERY" }, 400);
    let all;
    try {
      all = resolvedEnv.LOCAL_COMMENTS
        ? await listLocalDiscussions(resolvedEnv, scopes)
        : await listGithubDiscussions(resolvedEnv, scopes, createClient);
    } catch (error) {
      console.error(JSON.stringify({ event: "admin_comments_github_unavailable", error: String(error?.message || error) }));
      return json({ error: "GITHUB_UNAVAILABLE" }, 503);
    }
    return json({
      discussions: filterDiscussions(all, scope, q),
      counts: countByScope(all),
      mode: resolvedEnv.LOCAL_COMMENTS ? "local" : "github",
    });
  }
  if (method === "POST" && rest.length === 1 && rest[0] === "moderate") {
    const { repo, discussionId, commentId, action, reason } = input || {};
    const repoEntry = Object.values(scopes).find((cfg) => cfg.repo.name === repo)?.repo;
    if (!repoEntry || typeof discussionId !== "string" || !discussionId)
      return json({ error: "INVALID_COMMENT" }, 400);
    try {
      validateModeration({ action, id: commentId, reason }, true);
    } catch (error) {
      return json({ error: error.code || "INVALID_COMMENT" }, error.status || 400);
    }
    if (resolvedEnv.LOCAL_COMMENTS) return moderateLocal(resolvedEnv, { discussionId, commentId, action, reason });
    const user = {
      async graphql(query, variables) {
        if (userGraphql) return userGraphql(query, variables);
        const result = await resolvedEnv.MORI_COMMENT_AUTH.graphql(token, query, variables);
        if (!result.data) throw Object.assign(new Error(result.error || "GITHUB_REQUEST_FAILED"), { status: result.status, code: result.error });
        return result.data;
      },
    };
    let subject = null;
    if (commentId) {
      const { node } = await user.graphql(`
        query AdminCommentById($id: ID!) {
          node(id: $id) { ... on DiscussionComment { id discussion { id } isMinimized ${moderationFields} } }
        }
      `, { id: commentId });
      if (node?.discussion?.id !== discussionId) return json({ error: "NOT_FOUND" }, 404);
      subject = node;
    }
    try {
      await moderateComment(user, { repo: repoEntry }, { id: discussionId }, subject, {
        action, reason, requestId: crypto.randomUUID(),
      });
    } catch (error) {
      return json({ error: error.code || "COMMENT_FORBIDDEN" }, error.status || 403);
    }
    await purgeDiscussionCountsCache(resolvedEnv);
    return json({ ok: true });
  }
  if (method === "POST" && rest.length === 1 && rest[0] === "batch") {
    const { action, reason, items } = input || {};
    if (!adminCommentBatchActions.includes(action) || !Array.isArray(items) || !items.length || items.length > 50)
      return json({ error: "INVALID_COMMENT" }, 400);
    try {
      validateModeration({ action, reason }, true);
    } catch (error) {
      return json({ error: error.code || "INVALID_COMMENT" }, error.status || 400);
    }
    const targets = [];
    const seen = new Set();
    for (const entry of items) {
      const repoEntry = Object.values(scopes).find((cfg) => cfg.repo.name === entry?.repo)?.repo;
      if (!repoEntry || typeof entry?.discussionId !== "string" || !entry.discussionId)
        return json({ error: "INVALID_COMMENT" }, 400);
      if (seen.has(entry.discussionId)) continue;
      seen.add(entry.discussionId);
      targets.push({ repoEntry, discussionId: entry.discussionId });
    }
    if (resolvedEnv.LOCAL_COMMENTS) {
      let updated = 0;
      for (const { discussionId } of targets) {
        const res = await moderateLocal(resolvedEnv, { discussionId, action, reason });
        if (res.ok) updated++;
      }
      return json({ ok: true, updated });
    }
    const user = {
      async graphql(query, variables) {
        if (userGraphql) return userGraphql(query, variables);
        const result = await resolvedEnv.MORI_COMMENT_AUTH.graphql(token, query, variables);
        if (!result.data) throw Object.assign(new Error(result.error || "GITHUB_REQUEST_FAILED"), { status: result.status, code: result.error });
        return result.data;
      },
    };
    let updated = 0;
    try {
      for (const { repoEntry, discussionId } of targets) {
        await moderateComment(user, { repo: repoEntry }, { id: discussionId }, null, {
          action, reason, requestId: crypto.randomUUID(),
        });
        updated++;
      }
    } catch (error) {
      return json({ error: error.code || "COMMENT_FORBIDDEN" }, error.status || 403);
    }
    await purgeDiscussionCountsCache(resolvedEnv);
    return json({ ok: true, updated });
  }
  return json({ error: "NOT_FOUND" }, 404);
}
