/**
 * Modération de la marketplace et traitement des signalements.
 *
 *  - `marketplace.moderate` : suspendre / rétablir une annonce (motif obligatoire,
 *    communiqué au vendeur). Aucune suppression : l'annonce reste archivée en base.
 *  - `reports.manage` : traiter les signalements (classement ou mesure prise).
 * Un signalement visant un MESSAGE n'expose pas la conversation : seul le message
 * signalé peut être consulté par `reports.manage`, sur justification écrite
 * journalisée (`REPORTED_MESSAGE_CONSULTED`). Le reste de la conversation reste
 * derrière `disputes.evidence` (consultation justifiée dans un litige).
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, nowIso } from '../../db/database.ts';
import { badRequest, conflict, notFound } from '../../lib/errors.ts';
import { decrypt } from '../../lib/crypto.ts';
import { attachmentMeta } from '../messages/attachments.ts';
import { audit } from '../../lib/audit.ts';
import { notify } from '../../lib/events.ts';
import { clientIp, pageSchema, validate } from '../../http/core.ts';
import { currentAdmin, hasPermission, logAdminAction, requireAdmin, type AuthedAdmin } from '../admin/adminSession.ts';

export const router = Router();

interface ListingRow {
  id: string;
  seller_id: string;
  title: string;
  description: string;
  kind: string;
  price_xof: number;
  price_usd_cents: number;
  quantity: number;
  city: string;
  status: string;
  moderation_reason: string | null;
  is_demo: number;
  created_at: string;
  updated_at: string;
}

const reasonSchema = z.object({ reason: z.string().trim().min(10, 'Motif obligatoire (10 caractères minimum).').max(1000) });

function sellerName(id: string) {
  return db().one<{ display_name: string }>('SELECT display_name FROM user_profiles WHERE user_id = ?', id)?.display_name ?? 'Utilisateur';
}

function log(req: Request, a: AuthedAdmin, action: string, resourceType: string, id: string, extra: { oldValue?: unknown; newValue?: unknown; justification?: string } = {}) {
  audit({ actorType: 'ADMIN', actorId: a.id, actorLabel: a.row.email, action, resourceType, resourceId: id, ip: clientIp(req), ...extra });
  logAdminAction(req, { adminId: a.id, email: a.row.email, action, resource: `${resourceType.toLowerCase()}:${id}`, success: true });
}

/* --------------------------------------------------------------- Annonces */

router.get('/listings', requireAdmin('marketplace.moderate'), (req, res) => {
  const q = validate(pageSchema.extend({ status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED', 'SUSPENDED']).optional(), search: z.string().trim().max(100).optional(), reported: z.enum(['1', 'true']).optional() }), req.query);
  const where: string[] = [];
  const params: string[] = [];
  if (q.status) {
    where.push('l.status = ?');
    params.push(q.status);
  }
  if (q.search) {
    where.push('(l.title LIKE ? OR l.id = ?)');
    params.push(`%${q.search}%`, q.search);
  }
  if (q.reported) where.push("EXISTS (SELECT 1 FROM listing_reports r WHERE r.listing_id = l.id AND r.status = 'OPEN')");
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db().one<{ n: number }>(`SELECT COUNT(*) AS n FROM listings l ${w}`, ...params)!.n;
  const rows = db().all<ListingRow & { open_reports: number }>(
    `SELECT l.*, (SELECT COUNT(*) FROM listing_reports r WHERE r.listing_id = l.id AND r.status = 'OPEN') AS open_reports FROM listings l ${w}
     ORDER BY open_reports DESC, l.updated_at DESC LIMIT ? OFFSET ?`,
    ...params,
    q.pageSize,
    (q.page - 1) * q.pageSize
  );
  res.json({
    total,
    page: q.page,
    pageSize: q.pageSize,
    items: rows.map((l) => ({
      id: l.id,
      title: l.title,
      kind: l.kind,
      priceXof: l.price_xof,
      priceUsdCents: l.price_usd_cents,
      quantity: l.quantity,
      city: l.city,
      status: l.status,
      moderationReason: l.moderation_reason,
      seller: { id: l.seller_id, displayName: sellerName(l.seller_id) },
      openReports: l.open_reports,
      isDemo: l.is_demo === 1,
      updatedAt: l.updated_at
    }))
  });
});

router.get('/listings/:id', requireAdmin('marketplace.moderate'), (req, res) => {
  const l = db().one<ListingRow>('SELECT * FROM listings WHERE id = ?', String(req.params.id));
  if (!l) throw notFound('Annonce introuvable.');
  const images = db().all<{ id: string; path: string }>('SELECT id, path FROM listing_images WHERE listing_id = ? ORDER BY sort_order, created_at', l.id);
  const reports = db().all<{ id: string; reason: string; details: string | null; status: string; created_at: string }>('SELECT id, reason, details, status, created_at FROM listing_reports WHERE listing_id = ? ORDER BY created_at DESC', l.id);
  res.json({
    listing: {
      id: l.id,
      title: l.title,
      description: l.description,
      kind: l.kind,
      priceXof: l.price_xof,
      quantity: l.quantity,
      city: l.city,
      status: l.status,
      moderationReason: l.moderation_reason,
      seller: { id: l.seller_id, displayName: sellerName(l.seller_id) },
      images: images.map((i) => ({ id: i.id, url: i.path })),
      createdAt: l.created_at,
      updatedAt: l.updated_at
    },
    reports: reports.map((r) => ({ id: r.id, reason: r.reason, details: r.details, status: r.status, createdAt: r.created_at }))
  });
});

function suspendListing(req: Request, a: AuthedAdmin, l: ListingRow, reason: string) {
  const now = nowIso();
  db().run("UPDATE listings SET status = 'SUSPENDED', moderation_reason = ?, updated_at = ? WHERE id = ?", reason, now, l.id);
  log(req, a, 'LISTING_SUSPENDED', 'LISTING', l.id, { oldValue: { status: l.status }, newValue: { status: 'SUSPENDED' }, justification: reason });
  notify({ recipientType: 'USER', recipientId: l.seller_id, type: 'LISTING_SUSPENDED', title: 'Annonce suspendue', body: `« ${l.title} » a été suspendue par la modération. Motif : ${reason}`, link: `/app/listings/${l.id}` });
}

router.post('/listings/:id/suspend', requireAdmin('marketplace.moderate'), (req, res) => {
  const a = currentAdmin(req);
  const l = db().one<ListingRow>('SELECT * FROM listings WHERE id = ?', String(req.params.id));
  if (!l) throw notFound('Annonce introuvable.');
  if (l.status === 'SUSPENDED') throw conflict('ALREADY_SUSPENDED', 'Cette annonce est déjà suspendue.');
  const { reason } = validate(reasonSchema, req.body);
  db().tx(() => suspendListing(req, a, l, reason));
  res.json({ ok: true, status: 'SUSPENDED' });
});

router.post('/listings/:id/restore', requireAdmin('marketplace.moderate'), (req, res) => {
  const a = currentAdmin(req);
  const l = db().one<ListingRow>('SELECT * FROM listings WHERE id = ?', String(req.params.id));
  if (!l) throw notFound('Annonce introuvable.');
  if (l.status !== 'SUSPENDED') throw conflict('NOT_SUSPENDED', 'Seule une annonce suspendue peut être rétablie.');
  const { reason } = validate(reasonSchema, req.body);
  // Rétablie en brouillon : le vendeur la republie lui-même (KYC revérifié à la publication).
  db().tx(() => {
    db().run("UPDATE listings SET status = 'DRAFT', moderation_reason = NULL, updated_at = ? WHERE id = ?", nowIso(), l.id);
    log(req, a, 'LISTING_RESTORED', 'LISTING', l.id, { oldValue: { status: 'SUSPENDED' }, newValue: { status: 'DRAFT' }, justification: reason });
    notify({ recipientType: 'USER', recipientId: l.seller_id, type: 'LISTING_RESTORED', title: 'Annonce rétablie', body: `« ${l.title} » peut être republiée.`, link: `/app/listings/${l.id}` });
  });
  res.json({ ok: true, status: 'DRAFT' });
});

/* ----------------------------------------------------------- Signalements */

router.get('/reports', requireAdmin('reports.manage'), (req, res) => {
  const q = validate(pageSchema.extend({ status: z.enum(['OPEN', 'ACTION_TAKEN', 'DISMISSED']).optional(), targetType: z.enum(['LISTING', 'USER', 'MESSAGE']).optional() }), req.query);
  const where: string[] = [];
  const params: string[] = [];
  if (q.status) {
    where.push('r.status = ?');
    params.push(q.status);
  }
  if (q.targetType) {
    where.push('r.target_type = ?');
    params.push(q.targetType);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db().one<{ n: number }>(`SELECT COUNT(*) AS n FROM listing_reports r ${w}`, ...params)!.n;
  const rows = db().all<{ id: string; target_type: string; listing_id: string | null; reported_user_id: string | null; message_id: string | null; reason: string; details: string | null; status: string; resolution: string | null; handled_at: string | null; created_at: string; listing_title: string | null }>(
    `SELECT r.*, l.title AS listing_title FROM listing_reports r LEFT JOIN listings l ON l.id = r.listing_id ${w}
     ORDER BY CASE r.status WHEN 'OPEN' THEN 0 ELSE 1 END, r.created_at DESC LIMIT ? OFFSET ?`,
    ...params,
    q.pageSize,
    (q.page - 1) * q.pageSize
  );
  res.json({
    total,
    page: q.page,
    pageSize: q.pageSize,
    items: rows.map((r) => ({
      id: r.id,
      targetType: r.target_type,
      listing: r.listing_id ? { id: r.listing_id, title: r.listing_title } : null,
      reportedUser: r.reported_user_id ? { id: r.reported_user_id, displayName: sellerName(r.reported_user_id) } : null,
      messageId: r.message_id,
      reason: r.reason,
      details: r.details,
      status: r.status,
      resolution: r.resolution,
      handledAt: r.handled_at,
      createdAt: r.created_at
    }))
  });
});

router.post('/reports/:id/message', requireAdmin('reports.manage'), (req, res) => {
  const a = currentAdmin(req);
  const r = db().one<{ id: string; target_type: string; message_id: string | null }>('SELECT id, target_type, message_id FROM listing_reports WHERE id = ?', String(req.params.id));
  if (!r) throw notFound('Signalement introuvable.');
  if (r.target_type !== 'MESSAGE' || !r.message_id) throw badRequest('NOT_A_MESSAGE_REPORT', 'Ce signalement ne vise pas un message.');
  const { justification } = validate(z.object({ justification: z.string().trim().min(10, 'Indiquez le motif de la consultation (10 caractères minimum).').max(500) }), req.body);
  const m = db().one<{ id: string; sender_type: string; sender_id: string | null; body_enc: string; body_sha256: string; created_at: string; order_id: string; reference: string }>(
    `SELECT m.id, m.sender_type, m.sender_id, m.body_enc, m.body_sha256, m.created_at, o.id AS order_id, o.reference
       FROM messages m JOIN conversations c ON c.id = m.conversation_id JOIN orders o ON o.id = c.order_id WHERE m.id = ?`,
    r.message_id
  );
  if (!m) throw notFound('Message introuvable.');
  log(req, a, 'REPORTED_MESSAGE_CONSULTED', 'REPORT', r.id, { newValue: { messageId: m.id }, justification });
  const att = db().one<{ id: string }>("SELECT id FROM attachments WHERE owner_type = 'MESSAGE' AND owner_id = ?", m.id);
  res.json({
    message: {
      id: m.id,
      sender: m.sender_id ? { id: m.sender_id, displayName: sellerName(m.sender_id) } : null,
      senderType: m.sender_type,
      body: decrypt(m.body_enc),
      sha256: m.body_sha256,
      attachment: attachmentMeta(att?.id ?? null),
      createdAt: m.created_at,
      order: { id: m.order_id, reference: m.reference }
    }
  });
});

router.post('/reports/:id/resolve', requireAdmin('reports.manage'), (req, res) => {
  const a = currentAdmin(req);
  const r = db().one<{ id: string; status: string; listing_id: string | null; reporter_id: string; target_type: string }>('SELECT * FROM listing_reports WHERE id = ?', String(req.params.id));
  if (!r) throw notFound('Signalement introuvable.');
  if (r.status !== 'OPEN') throw conflict('REPORT_HANDLED', 'Ce signalement a déjà été traité.');
  const input = validate(
    z.object({
      outcome: z.enum(['DISMISSED', 'ACTION_TAKEN']),
      resolution: z.string().trim().min(10, 'Décrivez la suite donnée (10 caractères minimum).').max(1000),
      suspendListing: z.boolean().default(false)
    }),
    req.body
  );
  // La suspension d'annonce exige aussi le droit de modération.
  if (input.suspendListing && !hasPermission(a, 'marketplace.moderate')) {
    throw conflict('PERMISSION_REQUIRED', 'La suspension d\'une annonce exige la permission de modération.');
  }
  const now = nowIso();
  db().tx(() => {
    db().run('UPDATE listing_reports SET status = ?, resolution = ?, handled_by = ?, handled_at = ? WHERE id = ?', input.outcome, input.resolution, a.id, now, r.id);
    log(req, a, 'REPORT_RESOLVED', 'REPORT', r.id, { newValue: { outcome: input.outcome, suspendListing: input.suspendListing }, justification: input.resolution });
    if (input.suspendListing && r.listing_id) {
      const l = db().one<ListingRow>('SELECT * FROM listings WHERE id = ?', r.listing_id);
      if (l && l.status !== 'SUSPENDED') suspendListing(req, a, l, input.resolution);
    }
    notify({ recipientType: 'USER', recipientId: r.reporter_id, type: 'REPORT_HANDLED', title: 'Signalement traité', body: input.outcome === 'ACTION_TAKEN' ? 'Merci : votre signalement a donné lieu à une mesure.' : 'Votre signalement a été examiné et classé.', link: null });
  });
  res.json({ ok: true, status: input.outcome });
});
