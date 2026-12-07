import {
  ANNOUNCEMENTS_SCHEMA_VERSION, announcementStatus, normalizeAnnouncementsPayload, validateAnnouncementInput,
} from "../../../shared/announcements.js";
import { adminAnnouncementBatchActions } from "../../../shared/admin.js";
import { createHttpError } from "../../lib/http.js";

export const announcementsKey = "announcements:v1";

export function normalizeAdminAnnouncements(value) {
  if (!value) return { schemaVersion: ANNOUNCEMENTS_SCHEMA_VERSION, updatedAt: null, items: [] };
  const { updatedAt, items } = normalizeAnnouncementsPayload({
    ...value, items: value.items?.map((item) => ({ ...item, active: false })),
  }, { requireServerTime: false, onInvalidItem: () => { throw new TypeError("INVALID_ANNOUNCEMENT_DATA"); } });
  return { schemaVersion: ANNOUNCEMENTS_SCHEMA_VERSION, updatedAt, items: items.map(({ active, ...item }) => item) };
}

export function describeAnnouncements(payload, now = Date.now()) {
  const counts = { active: 0, scheduled: 0, expired: 0 };
  const items = payload.items.map((item) => {
    const status = announcementStatus(item, now);
    counts[status]++;
    return { ...item, status };
  });
  return { ...payload, items, counts };
}

export function changeAnnouncements(payload, method, segments, input, now) {
  const [id, action] = segments;
  const items = [...payload.items];
  const index = items.findIndex((item) => item.id === id);
  if (!id && method === "POST") {
    const [date, time] = new Date(now).toISOString().slice(0, 16).split("T");
    const prefix = `announcement-${date.replaceAll("-", "")}-${time.replace(":", "")}`;
    let generated = prefix;
    for (let count = 2; items.some((item) => item.id === generated); count++) generated = `${prefix}-${count}`;
    const id = input.item?.id;
    const trimmedId = typeof id === "string" ? id.trim() : "";
    if (id !== undefined && (typeof id !== "string" || trimmedId === "backups" || trimmedId === "batch" || /^\.{1,2}$|[\\/]|[\u0000-\u001f\u007f]/u.test(trimmedId)))
      throw new TypeError("INVALID_ANNOUNCEMENT");
    const item = validateAnnouncementInput({ ...input.item, id: trimmedId || generated, revision: 1 });
    if (items.some(({ id }) => id === item.id)) throw createHttpError("DUPLICATE_ANNOUNCEMENT_ID", "DUPLICATE_ANNOUNCEMENT_ID", 409);
    return { value: { ...payload, items: [item, ...items] }, operation: "create", itemId: item.id };
  }
  if (id === "batch" && method === "POST" && segments.length === 1) {
    const batchAction = input?.action;
    const ids = Array.isArray(input?.ids) ? [...new Set(input.ids.filter((item) => typeof item === "string" && item))] : [];
    if (!adminAnnouncementBatchActions.includes(batchAction) || !ids.length || ids.length > 100)
      throw new TypeError("INVALID_ANNOUNCEMENT");
    const selected = new Set(ids);
    let changed = false;
    let nextItems = items;
    if (batchAction === "delete") {
      nextItems = items.filter((entry) => !selected.has(entry.id));
      changed = nextItems.length !== items.length;
    } else if (batchAction === "pin" || batchAction === "unpin") {
      const pinned = batchAction === "pin";
      nextItems = items.map((entry) => {
        if (!selected.has(entry.id) || entry.pinned === pinned) return entry;
        changed = true;
        return { ...entry, pinned };
      });
    } else if (batchAction === "expire") {
      const ended = new Date(now).toISOString();
      nextItems = items.map((entry) => {
        if (!selected.has(entry.id) || announcementStatus(entry, now) !== "active") return entry;
        changed = true;
        return { ...entry, endsAt: ended };
      });
    }
    if (!changed) return { value: payload };
    const operation = batchAction === "delete" ? "delete" : batchAction === "expire" ? "expire" : "update";
    return { value: { ...payload, items: nextItems }, operation, itemId: `${ids.length} items` };
  }
  if (index < 0) throw createHttpError("NOT_FOUND", "NOT_FOUND", 404);
  const item = items[index];
  let operation;
  if (method === "PUT" && segments.length === 1) {
    if ((input.bumpRevision !== undefined && typeof input.bumpRevision !== "boolean") ||
        (input.item !== undefined && (!input.item || typeof input.item !== "object" || Array.isArray(input.item))))
      throw new TypeError("INVALID_ANNOUNCEMENT");
    items[index] = validateAnnouncementInput({
      ...item, ...input.item, id, revision: item.revision + Number(input.bumpRevision === true),
    });
    operation = "update";
  } else if (method === "DELETE" && segments.length === 1) {
    items.splice(index, 1);
    operation = "delete";
  } else if (method === "POST" && action === "expire" && segments.length === 2) {
    if (Date.parse(item.startsAt) >= now)
      throw createHttpError("ANNOUNCEMENT_NOT_STARTED");
    if (announcementStatus(item, now) === "expired") return { value: payload };
    items[index] = { ...item, endsAt: new Date(now).toISOString() };
    operation = "expire";
  } else {
    throw createHttpError("METHOD_NOT_ALLOWED", "METHOD_NOT_ALLOWED", 405);
  }
  return { value: { ...payload, items }, operation, itemId: id };
}
