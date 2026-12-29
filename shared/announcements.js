export const ANNOUNCEMENTS_SCHEMA_VERSION = 1;

export const ANNOUNCEMENT_TONES = new Set(["info", "warning", "error"]);
export const ANNOUNCEMENT_PRIORITIES = new Set(["normal", "important"]);
export const ANNOUNCEMENT_TEXT_LIMITS = Object.freeze({
  id: 128,
  title: 160,
  summary: 320,
  body: 20000,
  actionLabel: 48,
  actionPath: 512,
  actionUrl: 2048,
});

const INTERNAL_HREF_RE = /^\/(?!\/)[^\s\\]*$/;
const EXTERNAL_HREF_RE = /^https?:\/\/[^\s\\]+$/i;

export function isExternalAnnouncementHref(href) {
  return typeof href === "string" && EXTERNAL_HREF_RE.test(href.trim());
}

export function isValidAnnouncementHref(href) {
  if (typeof href !== "string") return false;
  const trimmed = href.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/")) {
    return (
      trimmed.length <= ANNOUNCEMENT_TEXT_LIMITS.actionPath &&
      INTERNAL_HREF_RE.test(trimmed)
    );
  }
  if (
    trimmed.length > ANNOUNCEMENT_TEXT_LIMITS.actionUrl ||
    !EXTERNAL_HREF_RE.test(trimmed)
  ) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return Boolean(parsed.hostname) && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

const normalizeAnnouncementAction = (value) => {
  if (value == null) return { valid: true, action: null };
  if (typeof value !== "object" || Array.isArray(value)) {
    return { valid: false, action: null };
  }
  const href = typeof value.href === "string" ? value.href.trim() : "";
  if (!isValidAnnouncementHref(href)) return { valid: false, action: null };
  const rawLabel = value.label;
  if (rawLabel != null && typeof rawLabel !== "string") {
    return { valid: false, action: null };
  }
  const label = typeof rawLabel === "string" ? rawLabel.trim() : "";
  if (
    label.length > ANNOUNCEMENT_TEXT_LIMITS.actionLabel ||
    /[\r\n]/.test(label)
  ) {
    return { valid: false, action: null };
  }
  return { valid: true, action: label ? { href, label } : { href } };
};

const normalizeBoundedText = (value, maxLength) => {
  if (typeof value !== "string") return "";
  const text = value.trim();
  return text && text.length <= maxLength ? text : "";
};

const normalizeAnnouncement = (value, { now, onInvalid } = {}) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;

  const id = normalizeBoundedText(value.id, ANNOUNCEMENT_TEXT_LIMITS.id);
  const title = normalizeBoundedText(
    value.title,
    ANNOUNCEMENT_TEXT_LIMITS.title,
  );
  const summary = normalizeBoundedText(
    value.summary,
    ANNOUNCEMENT_TEXT_LIMITS.summary,
  );
  const body = normalizeBoundedText(value.body, ANNOUNCEMENT_TEXT_LIMITS.body);
  const revision = value.revision;
  const tone = typeof value.tone === "string" ? value.tone.trim() : "";
  const priority =
    typeof value.priority === "string" ? value.priority.trim() : "";
  const pinned = value.pinned ?? false;
  const startsAt =
    typeof value.startsAt === "string" ? value.startsAt.trim() : "";
  const startsAtTimestamp = Date.parse(startsAt);
  const endsAt =
    value.endsAt == null
      ? null
      : typeof value.endsAt === "string"
        ? value.endsAt.trim()
        : "";
  const endsAtTimestamp = endsAt === null ? null : Date.parse(endsAt);
  const actionResult = normalizeAnnouncementAction(value.action);
  const evaluateAtNow = Number.isFinite(now);

  const invalid = [
    ["id", !id],
    ["title", !title],
    ["summary", !summary],
    ["body", !body],
    ["revision", !Number.isSafeInteger(revision) || revision < 1],
    ["tone", !ANNOUNCEMENT_TONES.has(tone)],
    ["priority", !ANNOUNCEMENT_PRIORITIES.has(priority)],
    ["pinned", typeof pinned !== "boolean"],
    ["startsAt", !Number.isFinite(startsAtTimestamp)],
    ["endsAt", endsAtTimestamp !== null && !Number.isFinite(endsAtTimestamp)],
    ["endBeforeStart", endsAtTimestamp !== null && endsAtTimestamp <= startsAtTimestamp],
    ["action", !actionResult.valid],
    ["active", !evaluateAtNow && typeof value.active !== "boolean"],
  ].find(([, invalid]) => invalid);
  if (invalid) {
    onInvalid?.(invalid[0]);
    return null;
  }

  // 定时公告在生效前不通过公开接口泄露。
  if (evaluateAtNow && startsAtTimestamp > now) {
    return null;
  }

  return {
    id,
    revision,
    title,
    summary,
    body,
    tone,
    priority,
    pinned,
    startsAt: new Date(startsAtTimestamp).toISOString(),
    endsAt:
      endsAtTimestamp === null ? null : new Date(endsAtTimestamp).toISOString(),
    action: actionResult.action,
    active: evaluateAtNow
      ? endsAtTimestamp === null || endsAtTimestamp > now
      : value.active,
  };
};

export const normalizeAnnouncementsPayload = (
  payload,
  {
    now,
    requireServerTime = true,
    sortByStartsAt = false,
    onInvalidItem = null,
  } = {},
) => {
  const updatedAtRaw =
    typeof payload?.updatedAt === "string" ? payload.updatedAt.trim() : "";
  const updatedAtTimestamp = Date.parse(updatedAtRaw);
  const hasServerTime = typeof payload?.serverTime === "string";
  const serverTimeTimestamp = hasServerTime
    ? Date.parse(payload.serverTime.trim())
    : NaN;
  const evaluateAtNow = Number.isFinite(now);

  if (
    !payload ||
    typeof payload !== "object" ||
    Array.isArray(payload) ||
    payload.schemaVersion !== ANNOUNCEMENTS_SCHEMA_VERSION ||
    !Array.isArray(payload.items) ||
    !Number.isFinite(updatedAtTimestamp) ||
    (requireServerTime && !Number.isFinite(serverTimeTimestamp)) ||
    (hasServerTime && !Number.isFinite(serverTimeTimestamp))
  ) {
    throw new TypeError("公告接口返回了无效的数据结构。");
  }

  const seenIds = new Set();
  const items = [];

  for (const value of payload.items) {
    if (evaluateAtNow) {
      const startsAtTimestamp = Date.parse(value?.startsAt);
      if (Number.isFinite(startsAtTimestamp) && startsAtTimestamp > now) {
        continue;
      }
    }

    const item = normalizeAnnouncement(value, { now });
    if (!item || seenIds.has(item.id)) {
      onInvalidItem?.(value);
      continue;
    }

    seenIds.add(item.id);
    items.push(item);
  }

  if (sortByStartsAt) {
    items.sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));
  }

  const resolvedServerTime = Number.isFinite(serverTimeTimestamp)
    ? new Date(serverTimeTimestamp).toISOString()
    : evaluateAtNow
      ? new Date(now).toISOString()
      : undefined;

  return {
    schemaVersion: ANNOUNCEMENTS_SCHEMA_VERSION,
    updatedAt: evaluateAtNow
      ? new Date(updatedAtTimestamp).toISOString()
      : payload.updatedAt,
    ...(resolvedServerTime ? { serverTime: resolvedServerTime } : {}),
    items,
  };
};

export const announcementStatus = (item, now = Date.now()) =>
  Date.parse(item.startsAt) > now ? "scheduled"
    : item.endsAt && Date.parse(item.endsAt) <= now ? "expired" : "active";

export function validateAnnouncementInput(value) {
  const item = normalizeAnnouncement({ ...value, active: false }, {
    onInvalid(field) { throw new TypeError("INVALID_ANNOUNCEMENT", { cause: field }); },
  });
  const { active, ...announcement } = item;
  return announcement;
}

export function formatAnnouncementMarkdown(item) {
  const { id, revision, title, summary, tone, priority, pinned, startsAt, endsAt, action, body } =
    validateAnnouncementInput(item);
  const metadata = { id, revision, title, summary, tone, priority, pinned, startsAt,
    ...(endsAt && { endsAt }), ...(action && { action }) };
  const lines = Object.entries(metadata).map(([key, value]) => `${key}: ${JSON.stringify(value)}`);
  return `---\n${lines.join("\n")}\n---\n\n${body}\n`;
}
