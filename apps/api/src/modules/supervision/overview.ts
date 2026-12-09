/**
 * Tableau de bord, statistiques et journaux (KOLIS SUPERVISION ADMIN).
 * Chiffres calculés en base à la demande : aucune donnée fictive. Les données de
 * démonstration (is_demo = 1) sont exclues des indicateurs.
 */
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/database.ts';
import { verifyAuditChain } from '../../lib/audit.ts';
import { pageSchema, validate } from '../../http/core.ts';
import { currentAdmin, hasPermission, requireAdmin } from '../admin/adminSession.ts';

export const router = Router();

const n = (sql: string, ...p: Array<string | number>) => db().one<{ n: number }>(sql, ...p)!.n;

router.get('/dashboard', requireAdmin('dashboard.view'), (req, res) => {
  const a = currentAdmin(req);
  const can = (p: Parameters<typeof hasPermission>[1]) => hasPermission(a, p);
  const widgets: Record<string, unknown> = {};
  if (can('users.view')) {
    widgets.users = {
      total: n('SELECT COUNT(*) AS n FROM users WHERE is_demo = 0'),
      last7Days: n("SELECT COUNT(*) AS n FROM users WHERE is_demo = 0 AND created_at >= strftime('%Y-%m-%dT%H:%M:%fZ','now','-7 days')"),
      restricted: n("SELECT COUNT(*) AS n FROM users WHERE account_status <> 'ACTIVE'")
    };
  }
  if (can('kyc.view')) {
    widgets.kyc = {
      pending: n("SELECT COUNT(*) AS n FROM kyc_submissions WHERE status = 'PENDING'"),
      inReview: n("SELECT COUNT(*) AS n FROM kyc_submissions WHERE status = 'IN_REVIEW'"),
      flagged: n("SELECT COUNT(*) AS n FROM kyc_submissions WHERE status IN ('PENDING','IN_REVIEW') AND fraud_flags <> '[]'")
    };
  }
  if (can('transactions.view')) {
    const byStatus = db().all<{ status: string; n: number }>('SELECT status, COUNT(*) AS n FROM orders WHERE is_demo = 0 GROUP BY status');
    widgets.orders = {
      byStatus: Object.fromEntries(byStatus.map((r) => [r.status, r.n])),
      fundedEscrows: n("SELECT COUNT(*) AS n FROM transactions WHERE escrow_status = 'FUNDED'"),
      anomalies: n("SELECT COUNT(*) AS n FROM transaction_events WHERE type IN ('CHAIN_STATE_MISMATCH','PAYMENT_INVALID','LATE_PAYMENT') AND created_at >= strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 days')")
    };
  }
  if (can('disputes.view')) {
    widgets.disputes = {
      open: n("SELECT COUNT(*) AS n FROM disputes WHERE status <> 'CLOSED'"),
      overdue: n("SELECT COUNT(*) AS n FROM disputes WHERE status IN ('OPEN','AWAITING_RESPONSE','INFO_REQUESTED') AND response_deadline < strftime('%Y-%m-%dT%H:%M:%fZ','now')"),
      decisionsToApprove: n("SELECT COUNT(*) AS n FROM arbitration_decisions WHERE status = 'PROPOSED' AND proposed_by_admin_id <> ?", a.id)
    };
  }
  if (can('marketplace.moderate') || can('reports.manage')) {
    widgets.marketplace = {
      activeListings: n("SELECT COUNT(*) AS n FROM listings WHERE status = 'ACTIVE' AND is_demo = 0"),
      suspendedListings: n("SELECT COUNT(*) AS n FROM listings WHERE status = 'SUSPENDED'"),
      openReports: n("SELECT COUNT(*) AS n FROM listing_reports WHERE status = 'OPEN'")
    };
  }
  res.json({ widgets, generatedAt: new Date().toISOString() });
});

router.get('/stats', requireAdmin('stats.view'), (req, res) => {
  const { days } = validate(z.object({ days: z.coerce.number().int().min(7).max(365).default(30) }), req.query);
  const since = `-${days} days`;
  const series = (sql: string) => db().all<{ day: string; n: number }>(sql, since);
  // Volume en cents USD (entiers) des commandes dont les fonds ont été sécurisés.
  const volume = db().all<{ day: string; cents: number; orders: number }>(
    `SELECT substr(o.created_at, 1, 10) AS day, SUM(o.total_usd_cents) AS cents, COUNT(*) AS orders
       FROM orders o JOIN transactions t ON t.order_id = o.id
      WHERE o.is_demo = 0 AND t.payment_status = 'CONFIRMED' AND o.created_at >= strftime('%Y-%m-%dT%H:%M:%fZ','now', ?)
      GROUP BY day ORDER BY day`,
    since
  );
  const byAsset = db().all<{ asset: string; orders: number; cents: number }>(
    `SELECT t.asset, COUNT(*) AS orders, SUM(o.total_usd_cents) AS cents FROM orders o JOIN transactions t ON t.order_id = o.id
      WHERE o.is_demo = 0 AND t.payment_status = 'CONFIRMED' AND o.created_at >= strftime('%Y-%m-%dT%H:%M:%fZ','now', ?) GROUP BY t.asset`,
    since
  );
  const outcomes = db().all<{ status: string; n: number }>(
    "SELECT status, COUNT(*) AS n FROM orders WHERE is_demo = 0 AND status IN ('COMPLETED','REFUNDED','CANCELLED','EXPIRED') AND updated_at >= strftime('%Y-%m-%dT%H:%M:%fZ','now', ?) GROUP BY status",
    since
  );
  const fees = db().one<{ cents: number | null }>("SELECT SUM(f.amount_usd_cents) AS cents FROM fees f JOIN orders o ON o.id = f.order_id WHERE o.is_demo = 0 AND f.status = 'COLLECTED' AND f.updated_at >= strftime('%Y-%m-%dT%H:%M:%fZ','now', ?)", since)!;
  res.json({
    days,
    signups: series("SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM users WHERE is_demo = 0 AND created_at >= strftime('%Y-%m-%dT%H:%M:%fZ','now', ?) GROUP BY day ORDER BY day"),
    securedVolume: volume.map((v) => ({ day: v.day, usdCents: v.cents, orders: v.orders })),
    byAsset: byAsset.map((b) => ({ asset: b.asset, orders: b.orders, usdCents: b.cents })),
    outcomes: Object.fromEntries(outcomes.map((o) => [o.status, o.n])),
    disputesOpened: series("SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM disputes WHERE created_at >= strftime('%Y-%m-%dT%H:%M:%fZ','now', ?) GROUP BY day ORDER BY day"),
    collectedFeesUsdCents: fees.cents ?? 0,
    notice: 'Montants en cents USD (stablecoins de TEST pendant la phase actuelle : aucune valeur réelle).'
  });
});

/* -------------------------------------------------------------------- Audit */

router.get('/audit', requireAdmin('audit.view'), (req, res) => {
  const q = validate(
    pageSchema.extend({
      action: z.string().max(80).optional(),
      actorType: z.enum(['USER', 'ADMIN', 'SYSTEM', 'CHAIN']).optional(),
      actorId: z.string().max(80).optional(),
      resourceType: z.string().max(40).optional(),
      resourceId: z.string().max(80).optional()
    }),
    req.query
  );
  const where: string[] = [];
  const params: string[] = [];
  const eq = (col: string, v: string | undefined) => {
    if (v) {
      where.push(`${col} = ?`);
      params.push(v);
    }
  };
  eq('action', q.action);
  eq('actor_type', q.actorType);
  eq('actor_id', q.actorId);
  eq('resource_type', q.resourceType);
  eq('resource_id', q.resourceId);
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = n(`SELECT COUNT(*) AS n FROM audit_logs ${w}`, ...params);
  const rows = db().all<{ seq: number; actor_type: string; actor_id: string | null; actor_label: string | null; action: string; resource_type: string; resource_id: string | null; old_value: string | null; new_value: string | null; justification: string | null; result: string; ip: string | null; created_at: string; hash: string }>(
    `SELECT * FROM audit_logs ${w} ORDER BY seq DESC LIMIT ? OFFSET ?`,
    ...params,
    q.pageSize,
    (q.page - 1) * q.pageSize
  );
  res.json({
    total,
    page: q.page,
    pageSize: q.pageSize,
    items: rows.map((r) => ({
      seq: r.seq,
      actorType: r.actor_type,
      actorId: r.actor_id,
      actorLabel: r.actor_label,
      action: r.action,
      resourceType: r.resource_type,
      resourceId: r.resource_id,
      oldValue: r.old_value ? (JSON.parse(r.old_value) as unknown) : null,
      newValue: r.new_value ? (JSON.parse(r.new_value) as unknown) : null,
      justification: r.justification,
      result: r.result,
      ip: r.ip,
      createdAt: r.created_at,
      hash: r.hash
    }))
  });
});

router.get('/audit/verify', requireAdmin('audit.view'), (_req, res) => {
  res.json(verifyAuditChain());
});

/** Journal d'accès administratif (connexions, consultations sensibles). */
router.get('/access-log', requireAdmin('audit.view'), (req, res) => {
  const q = validate(pageSchema.extend({ adminId: z.string().max(80).optional(), action: z.string().max(80).optional(), failedOnly: z.enum(['1', 'true']).optional() }), req.query);
  const where: string[] = [];
  const params: string[] = [];
  if (q.adminId) {
    where.push('admin_id = ?');
    params.push(q.adminId);
  }
  if (q.action) {
    where.push('action = ?');
    params.push(q.action);
  }
  if (q.failedOnly) where.push('success = 0');
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = n(`SELECT COUNT(*) AS n FROM admin_actions ${w}`, ...params);
  const rows = db().all<{ admin_id: string | null; email: string | null; action: string; resource: string | null; ip: string | null; user_agent: string | null; success: number; created_at: string }>(
    `SELECT * FROM admin_actions ${w} ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?`,
    ...params,
    q.pageSize,
    (q.page - 1) * q.pageSize
  );
  res.json({ total, page: q.page, pageSize: q.pageSize, items: rows.map((r) => ({ adminId: r.admin_id, email: r.email, action: r.action, resource: r.resource, ip: r.ip, userAgent: r.user_agent, success: r.success === 1, createdAt: r.created_at })) });
});
