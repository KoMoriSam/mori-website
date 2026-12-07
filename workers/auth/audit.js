import { adminAuditResources, adminAuditSortKeys, adminPageSize, adminSortDirections } from "../../shared/admin.js";
import { json } from "../lib/auth-http.js";

const AUDIT_LIMIT = 500;
const AUDIT_RETENTION_MS = 180 * 86_400_000;

export function auditInsert(db, { actorId, actorLogin, action, resource, targetId = null, summary = "" }, now = Date.now()) {
  return db.prepare(`
    INSERT INTO admin_audit_logs (id, actor_id, actor_login, action, resource, target_id, summary, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    crypto.randomUUID(),
    actorId,
    actorLogin || actorId,
    String(action).slice(0, 80),
    String(resource).slice(0, 40),
    targetId == null ? null : String(targetId).slice(0, 160),
    String(summary).slice(0, 240),
    now,
  );
}

export function pruneAuditStatements(db, now = Date.now()) {
  return [
    db.prepare("DELETE FROM admin_audit_logs WHERE created_at <= ?").bind(now - AUDIT_RETENTION_MS),
    db.prepare(`
      DELETE FROM admin_audit_logs WHERE id NOT IN (
        SELECT id FROM admin_audit_logs ORDER BY created_at DESC LIMIT ?
      )
    `).bind(AUDIT_LIMIT),
  ];
}

export async function recordAuditEntry(env, operator, entry) {
  const now = Date.now();
  await env.AUTH_DB.batch([
    auditInsert(env.AUTH_DB, {
      actorId: operator.id,
      actorLogin: operator.login || operator.name || operator.id,
      action: entry.action,
      resource: entry.resource,
      targetId: entry.targetId ?? null,
      summary: entry.summary ?? "",
    }, now),
    ...pruneAuditStatements(env.AUTH_DB, now),
  ]);
}

export async function handleAdminAudit(env, url) {
  const resource = url.searchParams.get("resource") || "all";
  const sort = url.searchParams.get("sort") || "createdAt";
  const dir = url.searchParams.get("dir") || "desc";
  const page = Number(url.searchParams.get("page") || 1);
  if (
    !adminAuditResources.includes(resource) ||
    !adminAuditSortKeys.includes(sort) ||
    !adminSortDirections.includes(dir) ||
    !Number.isSafeInteger(page) ||
    page < 1 ||
    page > 1_000_000
  ) {
    return json({ error: "INVALID_QUERY" }, 400);
  }
  const dirSql = dir === "asc" ? "ASC" : "DESC";
  const orderSql = {
    createdAt: `created_at ${dirSql}`,
    resource: `resource ${dirSql}`,
    action: `action ${dirSql}`,
    target: `lower(coalesce(target_id, summary, '')) ${dirSql}`,
    actor: `lower(actor_login) ${dirSql}`,
  }[sort];
  const where = resource === "all" ? "" : "WHERE resource = ?";
  const bind = resource === "all" ? [] : [resource];
  const db = env.AUTH_DB;
  const [rows, total] = await db.batch([
    db.prepare(`
      SELECT id, actor_id AS actorId, actor_login AS actorLogin, action, resource,
        target_id AS targetId, summary, created_at AS createdAt
      FROM admin_audit_logs ${where}
      ORDER BY ${orderSql}, created_at DESC, id ASC LIMIT ? OFFSET ?
    `).bind(...bind, adminPageSize, (page - 1) * adminPageSize),
    db.prepare(`SELECT count(*) AS total FROM admin_audit_logs ${where}`).bind(...bind),
  ]);
  return json({ logs: rows.results, total: total.results[0].total, page, pageSize: adminPageSize });
}
