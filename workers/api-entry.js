import { WorkerEntrypoint } from "cloudflare:workers";
import { handleComments } from "./github/comments.js";
import { handleCommentAttachment } from "./github/comment-attachments.js";

import api from "./api.js";
import { discussionEnvironment } from "./github/discussion-env.js";
import { configuredDiscussionScopes } from "../shared/discussions.js";

export { AdminInternal } from "./admin/internal.js";
export { AdminContent } from "./admin/content.js";
export { GameRoom } from "./api.js";

export default {
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname.replace(/\/+$/, "") !== "/github/discussions/counts")
      return api.fetch(request, env, ctx);
    try {
      return await api.fetch(request, await discussionEnvironment(env), ctx);
    } catch (error) {
      const requestId = crypto.randomUUID();
      console.error(JSON.stringify({
        event: "discussions_counts_failed",
        requestId,
        error: String(error?.message || error),
      }));
      return Response.json({ error: "DISCUSSIONS_UNAVAILABLE", requestId }, { status: 503 });
    }
  },
  scheduled: api.scheduled,
};

export class CommentsInternal extends WorkerEntrypoint {
  async handle(request, token, target) {
    try {
      const env = await discussionEnvironment(this.env);
      const handler = new URL(request.url).pathname === "/api/comments/attachments" ? handleCommentAttachment : handleComments;
      if (env.MORI_ENV !== "test") return handler(request, env, token, target);
      const scope = configuredDiscussionScopes(env)[target.scope];
      if (!scope) return { status: 404, body: { error: "DISCUSSION_NOT_FOUND" } };
      return handler(request, env, token, { ...target, ...scope, privateRepository: true });
    } catch (error) {
      const requestId = crypto.randomUUID();
      console.error(JSON.stringify({
        event: "comments_internal_failed",
        requestId,
        error: String(error?.message || error),
      }));
      return { status: 503, body: { error: "DISCUSSIONS_UNAVAILABLE", requestId } };
    }
  }
}
