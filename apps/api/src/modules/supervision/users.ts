/**
 * Gestion des utilisateurs (KOLIS SUPERVISION ADMIN).
 *
 *  - `users.view` / `support.view` : recherche et fiche (sans document KYC : ceux-ci
 *    restent derrière `kyc.documents`) ;
 *  - `users.manage` : restriction / suspension / réactivation, motivée et journalisée.
 *    Une suspension révoque immédiatement les sessions. Aucune suppression de compte.
 */
import { Router } from 'express';
import { z } from 'zod';
import { db, nowIso } from '../../db/database.ts';
import { conflict, notFound } from '../../lib/errors.ts';
import { audit } from '../../lib/audit.ts';
import { emitEvent, notify } from '../../lib/events.ts';
import { clientIp, pageSchema, validate } from '../../http/core.ts';
import { currentAdmin, logAdminAction, requireAdmin } from '../admin/adminSession.ts';

export const router = Router();

interface UserRow {
  id: string;
  email: string;
  phone: string;
  first_name: string;
  last_name: string;
  email_verified_at: string | null;
  phone_verified_at: string | null;
  account_status: string;
  status_reason: string | null;
  kyc_status: string;
  mfa_enabled: number;
  locked_until: string | null;
  is_demo: number;
  created_at: string;
  updated_at: string;
}

function summary(u: UserRow) {
  return {
    id: u.id,
    email: u.email,
    phone: u.phone,
    firstName: u.first_name,
    lastName: u.last_name,
    accountStatus: u.account_status,
    kycStatus: u.kyc_status,
    emailVerified: !!u.email_verified_at,
    phoneVerified: !!u.phone_verified_at,
    isDemo: u.is_demo === 1,
    createdAt: u.created_at
  };
}

router.get('/', requireAdmin(['users.view', 'support.view']), (req, res) => {
  const q = validate(
    pageSchema.extend({
      search: z.string().trim().max(100).optional(),
      accountStatus: z.enum(['ACTIVE', 'RESTRICTED', 'SUSPENDED']).optional(),
      kycStatus: z.enum(['NOT_STARTED', 'PENDING', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'INFO_REQUESTED']).optional()
    }),
    req.query
  );
  const where: string[] = [];
  const params: string[] = [];
  if (q.search) {
    where.push('(email LIKE ? OR phone LIKE ? OR first_name LIKE ? OR last_name LIKE ? OR id = ?)');
    const like = `%${q.search}%`;
    params.push(like, like, like, like, q.search);
  }
  if (q.accountStatus) {
    where.push('account_status = ?');
    params.push(q.accountStatus);
  }
  if (q.kycStatus) {
    where.push('kyc_status = ?');
    params.push(q.kycStatus);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db().one<{ n: number }>(`SELECT COUNT(*) AS n FROM users ${w}`, ...params)!.n;
  const rows = db().all<UserRow>(`SELECT * FROM users ${w} ORDER BY created_at DESC LIMIT ? OFFSET ?`, ...params, q.pageSize, (q.page - 1) * q.pageSize);
  res.json({ total, page: q.page, pageSize: q.pageSize, items: rows.map(summary) });
});

router.get('/:id', requireAdmin(['users.view', 'support.view']), (req, res) => {
  const a = currentAdmin(req);
  const u = db().one<UserRow>('SELECT * FROM users WHERE id = ?', String(req.params.id));
  if (!u) throw notFound('Utilisateur introuvable.');
  const profile = db().one<{ display_name: string; city: string | null; country_code: string | null; bio: string | null }>('SELECT * FROM user_profiles WHERE user_id = ?', u.id);
  const count = (sql: string) => db().one<{ n: number }>(sql, u.id)!.n;
  const kyc = db().one<{ id: string; status: string; country_code: string; document_type: string; fraud_flags: string; submitted_at: string; decided_at: string | null }>(
    "SELECT id, status, country_code, document_type, fraud_flags, submitted_at, decided_at FROM kyc_submissions WHERE user_id = ? AND status <> 'SUPERSEDED' ORDER BY submitted_at DESC LIMIT 1",
    u.id
  );
  const addresses = db().all<{ id: string; family: string; address: string; status: string; label: string | null; created_at: string; activates_at: string | null }>(
    'SELECT id, family, address, status, label, created_at, activates_at FROM wallet_addresses WHERE user_id = ? ORDER BY created_at DESC',
    u.id
  );
  const history = db().all<{ action: string; family: string; address: string; details: string | null; created_at: string }>(
    'SELECT h.action, w.family, w.address, h.details, h.created_at FROM wallet_address_history h JOIN wallet_addresses w ON w.id = h.wallet_address_id WHERE h.user_id = ? ORDER BY h.created_at DESC LIMIT 50',
    u.id
  );
  const connections = db().all<{ family: string; address: string; wallet_type: string | null; verified_at: string; revoked_at: string | null }>(
    'SELECT family, address, wallet_type, verified_at, revoked_at FROM wallet_connections WHERE user_id = ? ORDER BY verified_at DESC',
    u.id
  );
  const orders = db().all<{ id: string; reference: string; status: string; total_usd_cents: number; buyer_id: string; created_at: string }>(
    'SELECT id, reference, status, total_usd_cents, buyer_id, created_at FROM orders WHERE buyer_id = ? OR seller_id = ? ORDER BY created_at DESC LIMIT 20',
    u.id,
    u.id
  );
  logAdminAction(req, { adminId: a.id, email: a.row.email, action: 'USER_VIEWED', resource: `user:${u.id}`, success: true });
  res.json({
    user: { ...summary(u), statusReason: u.status_reason, mfaEnabled: u.mfa_enabled === 1, lockedUntil: u.locked_until, updatedAt: u.updated_at },
    profile: profile ? { displayName: profile.display_name, city: profile.city, countryCode: profile.country_code, bio: profile.bio } : null,
    kyc: kyc ? { id: kyc.id, status: kyc.status, countryCode: kyc.country_code, documentType: kyc.document_type, fraudFlags: JSON.parse(kyc.fraud_flags) as string[], submittedAt: kyc.submitted_at, decidedAt: kyc.decided_at } : null,
    stats: {
      listings: count('SELECT COUNT(*) AS n FROM listings WHERE seller_id = ?'),
      ordersAsBuyer: count('SELECT COUNT(*) AS n FROM orders WHERE buyer_id = ?'),
      ordersAsSeller: count('SELECT COUNT(*) AS n FROM orders WHERE seller_id = ?'),
      disputes: count('SELECT COUNT(*) AS n FROM disputes d JOIN orders o ON o.id = d.order_id WHERE o.buyer_id = ?1 OR o.seller_id = ?1'),
      reportsAgainst: count('SELECT COUNT(*) AS n FROM listing_reports r LEFT JOIN listings l ON l.id = r.listing_id WHERE r.reported_user_id = ?1 OR l.seller_id = ?1')
    },
    wallets: {
      notice: 'Une adresse prouvée par signature appartient au détenteur de la clé ; elle ne prouve pas à elle seule l\'identité de son propriétaire.',
      receivingAddresses: addresses.map((x) => ({ id: x.id, family: x.family, address: x.address, status: x.status, label: x.label, createdAt: x.created_at, activatesAt: x.activates_at })),
      connections: connections.map((c) => ({ family: c.family, address: c.address, walletType: c.wallet_type, verifiedAt: c.verified_at, revokedAt: c.revoked_at })),
      history: history.map((h) => ({ action: h.action, family: h.family, address: h.address, details: h.details, at: h.created_at }))
    },
    recentOrders: orders.map((o) => ({ id: o.id, reference: o.reference, status: o.status, totalUsdCents: o.total_usd_cents, role: o.buyer_id === u.id ? 'BUYER' : 'SELLER', createdAt: o.created_at }))
  });
});

const STATUS_LABEL: Record<string, string> = { ACTIVE: 'réactivé', RESTRICTED: 'restreint (achats et ventes bloqués)', SUSPENDED: 'suspendu' };

router.post('/:id/status', requireAdmin('users.manage'), (req, res) => {
  const a = currentAdmin(req);
  const u = db().one<UserRow>('SELECT * FROM users WHERE id = ?', String(req.params.id));
  if (!u) throw notFound('Utilisateur introuvable.');
  const input = validate(
    z.object({ status: z.enum(['ACTIVE', 'RESTRICTED', 'SUSPENDED']), reason: z.string().trim().min(10, 'Motif obligatoire (10 caractères minimum).').max(1000) }),
    req.body
  );
  if (u.account_status === input.status) throw conflict('NO_CHANGE', 'Le compte a déjà ce statut.');
  const now = nowIso();
  db().tx(() => {
    db().run('UPDATE users SET account_status = ?, status_reason = ?, updated_at = ? WHERE id = ?', input.status, input.status === 'ACTIVE' ? null : input.reason, now, u.id);
    let revoked = 0;
    if (input.status === 'SUSPENDED') revoked = db().run('UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', now, u.id).changes;
    audit({
      actorType: 'ADMIN',
      actorId: a.id,
      actorLabel: a.row.email,
      action: 'USER_STATUS_CHANGED',
      resourceType: 'USER',
      resourceId: u.id,
      oldValue: { accountStatus: u.account_status },
      newValue: { accountStatus: input.status, sessionsRevoked: revoked },
      justification: input.reason,
      ip: clientIp(req)
    });
    logAdminAction(req, { adminId: a.id, email: a.row.email, action: 'USER_STATUS_CHANGED', resource: `user:${u.id}`, success: true });
    emitEvent({ type: 'USER_STATUS_CHANGED', aggregateType: 'USER', aggregateId: u.id, payload: { from: u.account_status, to: input.status }, idempotencyKey: `user-status:${u.id}:${now}` });
    notify({ recipientType: 'USER', recipientId: u.id, type: 'ACCOUNT_STATUS', title: 'Statut de votre compte', body: `Votre compte a été ${STATUS_LABEL[input.status]}.${input.status === 'ACTIVE' ? '' : ` Motif : ${input.reason}`}`, link: '/app/settings' });
  });
  res.json({ ok: true, accountStatus: input.status });
});
