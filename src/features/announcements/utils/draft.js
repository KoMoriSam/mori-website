import {
  ANNOUNCEMENT_TEXT_LIMITS as limits,
  announcementStatus,
  isValidAnnouncementHref,
} from "../../../../shared/announcements.js";

const RECORD_FIELDS = [
  "id",
  "revision",
  "title",
  "summary",
  "body",
  "tone",
  "priority",
  "pinned",
  "startsAt",
  "endsAt",
];

// Matches server validation in workers/api/announcements/admin.js.
const INVALID_ID_RE = /^(?:backups|batch|\.{1,2})$|[\\/]|[\u0000-\u001f\u007f]/u;

export function normalizeSingleLine(value) {
  return String(value ?? "").replace(/[\r\n]+/g, " ");
}

export function localDate(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}

export function normalizeDraftAction(draft) {
  const href = String(draft?.actionHref ?? "").trim();
  if (!href) return null;
  const label = normalizeSingleLine(draft?.actionLabel).trim();
  return label ? { href, label } : { href };
}

export function sameAnnouncementAction(a, b) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.href === b.href && (a.label ?? "") === (b.label ?? "");
}

export function createAnnouncementDraft(item) {
  return {
    id: item?.id ?? "",
    title: item?.title ?? "",
    summary: item?.summary ?? "",
    body: item?.body ?? "",
    tone: item?.tone ?? "info",
    priority: item?.priority ?? "normal",
    pinned: item?.pinned ?? false,
    startsAt: localDate(item?.startsAt ?? new Date().toISOString()),
    endsAt: localDate(item?.endsAt),
    actionHref: item?.action?.href ?? "",
    actionLabel: item?.action?.label ?? "",
    bumpRevision: false,
  };
}

export function sameAnnouncementRecord(a, b) {
  if (!a || !b) return false;
  return (
    RECORD_FIELDS.every((key) => (a[key] ?? null) === (b[key] ?? null)) &&
    sameAnnouncementAction(a.action ?? null, b.action ?? null)
  );
}

export function validateAnnouncementDraft(draft, { isNew = false } = {}) {
  if (!draft) {
    return {
      valid: false,
      endsBeforeStart: false,
      idInvalid: false,
      actionInvalid: false,
      missingStartsAt: true,
      missingText: true,
    };
  }
  const title = normalizeSingleLine(draft.title).trim();
  const summary = String(draft.summary ?? "").trim();
  const body = String(draft.body ?? "").trim();
  const id = String(draft.id ?? "").trim();
  const actionHref = String(draft.actionHref ?? "").trim();
  const actionLabel = normalizeSingleLine(draft.actionLabel).trim();
  const startsAtTs = draft.startsAt ? Date.parse(draft.startsAt) : NaN;
  const endsAtTs = draft.endsAt ? Date.parse(draft.endsAt) : NaN;
  const missingStartsAt = !Number.isFinite(startsAtTs);
  const endsBeforeStart = Boolean(
    draft.endsAt &&
      (!Number.isFinite(endsAtTs) ||
        (Number.isFinite(startsAtTs) && endsAtTs <= startsAtTs)),
  );
  const idInvalid = Boolean(
    isNew && id && (id.length > limits.id || INVALID_ID_RE.test(id)),
  );
  const actionInvalid = Boolean(
    (actionHref && !isValidAnnouncementHref(actionHref)) ||
      (!actionHref && actionLabel) ||
      actionLabel.length > limits.actionLabel,
  );
  const missingText =
    !title ||
    title.length > limits.title ||
    !summary ||
    summary.length > limits.summary ||
    !body ||
    body.length > limits.body;

  return {
    valid:
      !missingText &&
      !missingStartsAt &&
      !endsBeforeStart &&
      !idInvalid &&
      !actionInvalid,
    endsBeforeStart,
    idInvalid,
    actionInvalid,
    missingStartsAt,
    missingText,
  };
}

export function announcementChanges(draft, original) {
  const {
    bumpRevision: _bumpRevision,
    actionHref: _actionHref,
    actionLabel: _actionLabel,
    ...raw
  } = draft;
  const item = {
    ...raw,
    id: String(raw.id ?? "").trim(),
    title: normalizeSingleLine(raw.title).trim(),
    summary: String(raw.summary ?? "").trim(),
    body: String(raw.body ?? "").trim(),
    action: normalizeDraftAction(draft),
  };
  // 编辑器按分钟展示时间，正文修订应保留原始秒数和时区。
  for (const key of ["startsAt", "endsAt"]) {
    const time = item[key];
    if (original && time === localDate(original[key])) {
      item[key] = original[key];
    } else if (time) {
      const parsed = Date.parse(time);
      item[key] = Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
    } else {
      item[key] = null;
    }
  }
  if (!original) return item;
  return Object.fromEntries(
    Object.entries(item).filter(([key, value]) =>
      key === "action"
        ? !sameAnnouncementAction(value, original.action ?? null)
        : value !== (original[key] ?? null),
    ),
  );
}

export function hasDraftChanges(draft, original) {
  if (!draft) return false;
  if (original) {
    return (
      Boolean(draft.bumpRevision) ||
      Object.keys(announcementChanges(draft, original)).length > 0
    );
  }
  return Boolean(
    normalizeSingleLine(draft.title).trim() ||
      String(draft.summary ?? "").trim() ||
      String(draft.body ?? "").trim() ||
      String(draft.id ?? "").trim() ||
      String(draft.actionHref ?? "").trim() ||
      normalizeSingleLine(draft.actionLabel).trim() ||
      draft.pinned ||
      draft.tone !== "info" ||
      draft.priority !== "normal" ||
      draft.endsAt,
  );
}

export function previewAnnouncementFromDraft(draft, original, now = Date.now()) {
  const changes = announcementChanges(draft, original);
  const startsAt =
    changes.startsAt ?? original?.startsAt ?? new Date(now).toISOString();
  const endsAt = Object.hasOwn(changes, "endsAt")
    ? changes.endsAt
    : (original?.endsAt ?? null);
  const action = Object.hasOwn(changes, "action")
    ? changes.action
    : (original?.action ?? null);
  const status = announcementStatus({ startsAt, endsAt }, now);
  return {
    ...(original || {}),
    ...changes,
    startsAt,
    endsAt,
    action,
    status,
    active: status === "active",
    revision: (original?.revision ?? 1) + (original && draft.bumpRevision ? 1 : 0),
  };
}

export function mergeDraftWithLatest(draft, original, latest) {
  const next = createAnnouncementDraft(latest);
  const changes = announcementChanges(draft, original);
  for (const key of Object.keys(changes)) {
    if (key === "action") {
      next.actionHref = draft.actionHref;
      next.actionLabel = draft.actionLabel;
    } else {
      next[key] = draft[key];
    }
  }
  next.bumpRevision = Boolean(draft.bumpRevision);
  return next;
}
