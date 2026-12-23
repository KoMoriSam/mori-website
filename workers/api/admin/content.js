import { DurableObject } from "cloudflare:workers";
import { adminErrors } from "../../../shared/admin.js";
import { siteConfigKey, validateSiteConfig } from "../../../shared/site-config.js";
import { json } from "../../lib/auth-http.js";
import { announcementsKey, changeAnnouncements, describeAnnouncements, normalizeAdminAnnouncements } from "../announcements/admin.js";
import { normalizeSiteConfig, siteConfigStorage } from "../site/site-config.js";

const backupLimit = 20;
const resources = {
  announcements: {
    key: announcementsKey, storage: (env) => env.ANNOUNCEMENTS_KV,
    normalize: normalizeAdminAnnouncements, describe: describeAnnouncements,
    change: changeAnnouncements, count: (value) => value.items.length,
  },
  "site-config": {
    key: siteConfigKey, storage: siteConfigStorage, normalize: normalizeSiteConfig,
    describe: (value) => value, count: (value) => Object.keys(value.overrides).length,
    change: (value, method, segments, input) => method === "PUT" && !segments.length
      ? { value: { ...value, overrides: validateSiteConfig(input.overrides) }, operation: "update" }
      : null,
  },
};

export class AdminContent extends DurableObject {
  queue = Promise.resolve();

  handle(resource, method, segments, input) {
    const pending = this.queue.then(() => this.run(resource, method, segments, input));
    this.queue = pending.catch(() => undefined);
    return pending;
  }

  async run(resource, method, [collection, backupId, action, ...extra], input) {
    const { key, storage, normalize, describe, change, count } = resources[resource];
    const prefix = key.replace(/:v1$/, ":backups:");
    const indexKey = prefix + "index";
    const kv = storage(this.env);
    const state = this.ctx.storage;
    const staged = await state.get("pending");
    if (staged) await this.finish(kv, state, key, indexKey, staged);
    const [raw, saved, storedIndex] = await Promise.all([
      kv.get(key), state.get("latest"), state.get("index"),
    ]);
    const remote = normalize(raw ? JSON.parse(raw.replace(/^\uFEFF/, "")) : null);
    const current = saved && (!remote.updatedAt || Date.parse(saved.updatedAt) >= Date.parse(remote.updatedAt))
      ? saved : remote;
    const index = storedIndex ?? await kv.get(indexKey, "json") ?? [];
    const snapshot = async (id) => {
      if (!index.some((entry) => entry.id === id)) return null;
      const entry = await state.get("backup:" + id) ?? await kv.get(prefix + id, "json");
      return entry?.value ?? null;
    };

    if (method === "GET" && !collection) return json(describe(current));
    if (collection === "backups" && !action && method === "GET") {
      if (!backupId) return json({ backups: index });
      const value = await snapshot(backupId);
      return value ? json(describe(value)) : json({ error: "NOT_FOUND" }, 404);
    }
    if (method === "GET" || extra.length)
      return json({ error: "NOT_FOUND" }, 404);
    if (!Object.hasOwn(input, "expectedUpdatedAt") ||
        (input.expectedUpdatedAt !== null && typeof input.expectedUpdatedAt !== "string"))
      return json({ error: "EXPECTED_UPDATED_AT_REQUIRED" }, 400);
    if (input.expectedUpdatedAt !== current.updatedAt)
      return json({ error: adminErrors.conflict }, 409);
    const now = Date.now();
    let result;
    if (collection === "backups" && method === "POST" && action === "restore") {
      const value = await snapshot(backupId);
      if (!value) return json({ error: "NOT_FOUND" }, 404);
      result = { value, operation: "restore" };
    } else {
      try {
        result = change(current, method, [collection, backupId, action].filter(Boolean), input, now);
      } catch (error) {
        if (error instanceof TypeError || error.status)
          return json({ error: error.code || error.message }, error.status || 400);
        throw error;
      }
    }
    if (!result) return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    if (!result.operation) return json(describe(current));
    const id = crypto.randomUUID();
    const updatedAt = new Date(Math.max(now, (Date.parse(current.updatedAt) || 0) + 1)).toISOString();
    const metadata = { id, updatedAt, operation: result.operation, itemId: result.itemId ?? null,
      count: count(current), nextCount: count(result.value) };
    const removed = index.slice(backupLimit - 1);
    const pending = {
      value: { ...result.value, updatedAt },
      backup: { ...metadata, value: current },
      index: [metadata, ...index.slice(0, backupLimit - 1)],
      removed,
    };
    await state.put("pending", pending);
    await this.finish(kv, state, key, indexKey, pending);
    return json(describe(pending.value));
  }

  async finish(kv, state, key, indexKey, pending) {
    const { value, backup, index, removed } = pending;
    const backupKey = indexKey.replace(/index$/, backup.id);
    await this.putIfChanged(kv, backupKey, backup);
    await this.putIfChanged(kv, key, value);
    await this.putIfChanged(kv, indexKey, index);
    await state.transaction(async (txn) => {
      await txn.put({ latest: value, index, ["backup:" + backup.id]: backup });
      await txn.delete(["pending", ...removed.map(({ id }) => "backup:" + id)]);
    });
    if (removed.length) {
      this.ctx.waitUntil(Promise.all(removed.map(({ id }) =>
        kv.delete(indexKey.replace(/index$/, id)))).catch((error) => {
        console.error(JSON.stringify({ event: "admin_backup_cleanup_failed", error: error.message }));
      }));
    }
  }

  async putIfChanged(kv, key, value) {
    const serialized = JSON.stringify(value);
    if (await kv.get(key) !== serialized) await kv.put(key, serialized);
  }
}

export function handleAdminContent(env, resource, method, segments, input) {
  return env.ADMIN_CONTENT.getByName(resource).handle(resource, method, segments, input);
}
