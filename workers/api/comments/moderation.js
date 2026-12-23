import { discussionLockReasons, discussionMinimizeReasons } from "../../../shared/discussions.js";
import { createHttpError } from "../../lib/http.js";

const operations = {
  lock: ["lockLockable", "LockLockableInput"],
  unlock: ["unlockLockable", "UnlockLockableInput"],
  minimize: ["minimizeComment", "MinimizeCommentInput"],
  unminimize: ["unminimizeComment", "UnminimizeCommentInput"],
};
const repositoryRoles = new Set(["ADMIN", "MAINTAIN", "WRITE", "MODERATE", "TRIAGE_PLUS", "TRIAGE"]);
export const moderationFields = "viewerCanMinimize viewerCanUnminimize";
export const isModerationAction = (action) => Object.hasOwn(operations, action);

export function validateModeration(input, isAdmin) {
  if (!isAdmin) throw createHttpError("COMMENT_FORBIDDEN", "COMMENT_FORBIDDEN", 403);
  const { action, id, reason } = input;
  const commentAction = action === "minimize" || action === "unminimize";
  const reasons = action === "lock" ? discussionLockReasons
    : action === "minimize" ? discussionMinimizeReasons : [];
  if (commentAction !== Boolean(id) || (reason != null && !reasons.includes(reason)) ||
      (action === "minimize" && !reason))
    throw createHttpError("INVALID_COMMENT");
}

export async function canLockDiscussion(github, target) {
  const [owner, name] = target.repo.name.split("/");
  const { repository } = await github.graphql(`
    query DiscussionModerationPermission($owner: String!, $name: String!) {
      repository(owner: $owner, name: $name) { id viewerPermission }
    }
  `, { owner, name });
  return repository?.id === target.repo.id && repositoryRoles.has(repository.viewerPermission);
}

export async function moderateComment(user, target, discussion, subject, { action, reason, requestId }) {
  const args = { clientMutationId: requestId };
  let permitted;
  if (action === "lock" || action === "unlock") {
    permitted = await canLockDiscussion(user, target);
    // GitHub supports lockReason for issues and pull requests. Discussion reasons belong in the site audit log.
    args.lockableId = discussion.id;
  } else {
    permitted = action === "minimize"
      ? subject?.viewerCanMinimize && !subject.isMinimized
      : subject?.viewerCanUnminimize && subject.isMinimized;
    args.subjectId = subject?.id;
    if (reason) args.classifier = reason;
  }
  if (!permitted) throw createHttpError("COMMENT_FORBIDDEN", "COMMENT_FORBIDDEN", 403);
  const [name, type] = operations[action];
  await user.graphql(`mutation ${name}($input: ${type}!) { ${name}(input: $input) { clientMutationId } }`, { input: args });
  return { ok: true };
}
