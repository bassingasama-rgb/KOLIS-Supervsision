/**
 * KYC côté administration (KOLIS SUPERVISION ADMIN).
 *
 *  - `kyc.view` : liste et fiche (numéro de document masqué) ;
 *  - `kyc.documents` : ouverture des images et du numéro complet — chaque
 *    consultation est journalisée (journal d'accès + audit chaîné) ;
 *  - `kyc.decide` : approbation, rejet motivé, demande de complément.
 *
 * La décision met à jour `users.kyc_status` dans la MÊME transaction : elle est
 * visible immédiatement dans KOLIS-BF (base commune).
 */
import { Router } from 'express';
import { z } from 'zod';
import { db, nowIso } from '../../db/database.ts';
import { decrypt } from '../../lib/crypto.ts';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.ts';
import { audit } from '../../lib/audit.ts';
import { emitEvent, notify } from '../../lib/events.ts';
import { readPrivate } from '../../lib/storage.ts';
import { sendMessage } from '../../lib/mailer.ts';
import { clientIp, pageSchema, validate } from '../../http/core.ts';
import { currentAdmin, hasPermission, logAdminAction, requireAdmin } from '../admin/adminSession.ts';

export const router = Router();

interface SubmissionRow {
  id: string;
  user_id: string;
  status: string;
  first_name: string;
  last_name: string;
  birth_date: string;
  country_code: string;
  country_other: string | null;
  address: string;
  document_type: string;
  document_number_enc: string;
  document_number_last4: string;
  document_expiry: string | null;
  fraud_flags: string;
  reviewer_admin_id: string | null;
  review_started_at: string | null;
  decided_at: string | null;
  decision_reason: string | null;
  info_request: string | null;
  submitted_at: string;
  updated_at: string;
}

router.get('/', requireAdmin('kyc.view'), (req, res) => {
  const q = validate(pageSchema.extend({ status: z.string().optional(), search: z.string().trim().max(100).optional() }), req.query);
  const where: string[] = ["s.status <> 'SUPERSEDED'"];
  const params: string[] = [];
  if (q.status) {
    where.push('s.status = ?');
    params.push(q.status);
  }
  if (q.search) {
    where.push('(u.email LIKE ? OR s.first_name LIKE ? OR s.last_name LIKE ? OR u.phone LIKE ?)');
    const like = `%${q.search}%`;
    params.push(like, like, like, like);
  }
  const clause = where.join(' AND ');
  const total = db().one<{ n: number }>(`SELECT COUNT(*) n FROM kyc_submissions s JOIN users u ON u.id = s.user_id WHERE ${clause}`, ...params)!.n;
  const rows = db().all<SubmissionRow & { email: string; phone: string }>(
    `SELECT s.*, u.email, u.phone FROM kyc_submissions s JOIN users u ON u.id = s.user_id WHERE ${clause}
      ORDER BY CASE s.status WHEN 'PENDING' THEN 0 WHEN 'IN_REVIEW' THEN 1 WHEN 'INFO_REQUESTED' THEN 2 ELSE 3 END, s.submitted_at ASC
      LIMIT ? OFFSET ?`,
    ...params,
    q.pageSize,
    (q.page - 1) * q.pageSize
  );
  const counts = Object.fromEntries(
    db().all<{ status: string; n: number }>("SELECT status, COUNT(*) n FROM kyc_submissions WHERE status <> 'SUPERSEDED' GROUP BY status").map((r) => [r.status, r.n])
  );
  res.json({
    items: rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      email: r.email,
      phone: r.phone,
      fullName: `${r.first_name} ${r.last_name}`,
      status: r.status,
      documentType: r.document_type,
      countryCode: r.country_code,
      countryOther: r.country_other,
      flags: JSON.parse(r.fraud_flags) as string[],
      submittedAt: r.submitted_at
    })),
    total,
    page: q.page,
    pageSize: q.pageSize,
    counts
  });
});

function loadSubmission(id: string): SubmissionRow {
  const row = db().one<SubmissionRow>('SELECT * FROM kyc_submissions WHERE id = ?', id);
  if (!row) throw notFound('Demande KYC introuvable.');
  return row;
}

router.get('/:id', requireAdmin('kyc.view'), (req, res) => {
  const a = currentAdmin(req);
  const s = loadSubmission(String(req.params.id));
  const canSeeDocs = hasPermission(a, 'kyc.documents');
  const user = db().one<{ email: string; phone: string; first_name: string; last_name: string; created_at: string; kyc_status: string; account_status: string }>(
    'SELECT email, phone, first_name, last_name, created_at, kyc_status, account_status FROM users WHERE id = ?',
    s.user_id
  )!;
  const docs = db().all<{ kind: string; mime_type: string; size_bytes: number; sha256: string }>('SELECT kind, mime_type, size_bytes, sha256 FROM kyc_documents WHERE submission_id = ?', s.id);
  const history = db().all(
    'SELECT id, status, document_type, submitted_at, decided_at, decision_reason, info_request FROM kyc_submissions WHERE user_id = ? ORDER BY submitted_at DESC',
    s.user_id
  );
  const reviewer = s.reviewer_admin_id ? db().one<{ full_name: string }>('SELECT full_name FROM administrators WHERE id = ?', s.reviewer_admin_id) : null;
  if (canSeeDocs) {
    logAdminAction(req, { adminId: a.id, email: a.row.email, action: 'KYC_VIEWED', resource: `kyc:${s.id}`, success: true });
    audit({ actorType: 'ADMIN', actorId: a.id, actorLabel: a.row.email, action: 'KYC_VIEWED', resourceType: 'KYC_SUBMISSION', resourceId: s.id, ip: clientIp(req) });
  }
  res.json({
    submission: {
      id: s.id,
      userId: s.user_id,
      status: s.status,
      firstName: s.first_name,
      lastName: s.last_name,
      birthDate: s.birth_date,
      countryCode: s.country_code,
      countryOther: s.country_other,
      address: s.address,
      documentType: s.document_type,
      documentNumber: canSeeDocs ? decrypt(s.document_number_enc) : `••••${s.document_number_last4}`,
      documentExpiry: s.document_expiry,
      flags: JSON.parse(s.fraud_flags) as string[],
      reviewer: reviewer?.full_name ?? null,
      reviewStartedAt: s.review_started_at,
      decidedAt: s.decided_at,
      decisionReason: s.decision_reason,
      infoRequest: s.info_request,
      submittedAt: s.submitted_at
    },
    user: { email: user.email, phone: user.phone, accountName: `${user.first_name} ${user.last_name}`, createdAt: user.created_at, kycStatus: user.kyc_status, accountStatus: user.account_status },
    documents: docs.map((d) => ({ kind: d.kind, mimeType: d.mime_type, sizeBytes: d.size_bytes, sha256: d.sha256 })),
    canViewDocuments: canSeeDocs,
    history
  });
});

/** Document d'identité déchiffré : réservé à `kyc.documents`, journalisé, jamais mis en cache. */
router.get('/:id/documents/:kind', requireAdmin('kyc.documents'), (req, res) => {
  const a = currentAdmin(req);
  const kind = String(req.params.kind).toUpperCase();
  if (!['FRONT', 'BACK', 'SELFIE'].includes(kind)) throw notFound();
  const s = loadSubmission(String(req.params.id));
  const doc = db().one<{ storage_key: string; mime_type: string }>('SELECT storage_key, mime_type FROM kyc_documents WHERE submission_id = ? AND kind = ?', s.id, kind);
  if (!doc) throw notFound('Document introuvable.');
  logAdminAction(req, { adminId: a.id, email: a.row.email, action: 'KYC_DOCUMENT_OPENED', resource: `kyc:${s.id}:${kind}`, success: true });
  audit({ actorType: 'ADMIN', actorId: a.id, actorLabel: a.row.email, action: 'KYC_DOCUMENT_OPENED', resourceType: 'KYC_SUBMISSION', resourceId: s.id, newValue: { kind }, ip: clientIp(req) });
  res.set({ 'Content-Type': doc.mime_type, 'Cache-Control': 'no-store, private', 'Content-Disposition': 'inline', 'X-Content-Type-Options': 'nosniff' });
  res.send(readPrivate(doc.storage_key));
});

router.post('/:id/start-review', requireAdmin('kyc.decide'), (req, res) => {
  const a = currentAdmin(req);
  const s = loadSubmission(String(req.params.id));
  if (s.status !== 'PENDING') throw conflict('KYC_INVALID_STATE', 'Cette demande n\'est pas en attente.');
  const now = nowIso();
  db().tx(() => {
    db().run("UPDATE kyc_submissions SET status = 'IN_REVIEW', reviewer_admin_id = ?, review_started_at = ?, updated_at = ? WHERE id = ?", a.id, now, now, s.id);
    db().run("UPDATE users SET kyc_status = 'IN_REVIEW', updated_at = ? WHERE id = ?", now, s.user_id);
    audit({ actorType: 'ADMIN', actorId: a.id, actorLabel: a.row.email, action: 'KYC_REVIEW_STARTED', resourceType: 'KYC_SUBMISSION', resourceId: s.id, oldValue: { status: 'PENDING' }, newValue: { status: 'IN_REVIEW' }, ip: clientIp(req) });
    notify({ recipientType: 'USER', recipientId: s.user_id, type: 'KYC_IN_REVIEW', title: 'Vérification en cours', body: 'Votre demande de vérification d\'identité est en cours d\'examen.', link: '/app/kyc' });
  });
  res.json({ status: 'IN_REVIEW' });
});

const decisionSchema = z
  .object({ decision: z.enum(['APPROVE', 'REJECT', 'REQUEST_INFO']), reason: z.string().trim().max(1000).optional() })
  .refine((d) => d.decision === 'APPROVE' || (d.reason && d.reason.length >= 10), { path: ['reason'], message: 'Une justification d\'au moins 10 caractères est obligatoire.' });

router.post('/:id/decision', requireAdmin('kyc.decide'), (req, res) => {
  const a = currentAdmin(req);
  const input = validate(decisionSchema, req.body);
  const s = loadSubmission(String(req.params.id));
  if (!['PENDING', 'IN_REVIEW'].includes(s.status)) throw conflict('KYC_INVALID_STATE', 'Cette demande a déjà été traitée.');
  if (s.reviewer_admin_id && s.reviewer_admin_id !== a.id && !a.isOwner) {
    throw forbidden('Cette demande est en cours d\'examen par un autre administrateur.', 'KYC_ASSIGNED_TO_OTHER');
  }
  const status = input.decision === 'APPROVE' ? 'APPROVED' : input.decision === 'REJECT' ? 'REJECTED' : 'INFO_REQUESTED';
  if (status === 'APPROVED' && s.document_expiry && s.document_expiry <= nowIso().slice(0, 10)) throw badRequest('KYC_DOCUMENT_EXPIRED', 'Le document a expiré depuis la soumission : approbation impossible.');
  const now = nowIso();
  const user = db().one<{ email: string; first_name: string; kyc_status: string }>('SELECT email, first_name, kyc_status FROM users WHERE id = ?', s.user_id)!;
  db().tx(() => {
    db().update(
      'kyc_submissions',
      {
        status,
        reviewer_admin_id: a.id,
        review_started_at: s.review_started_at ?? now,
        decided_at: status === 'INFO_REQUESTED' ? null : now,
        decision_reason: status === 'REJECTED' ? input.reason! : status === 'APPROVED' ? input.reason ?? null : null,
        info_request: status === 'INFO_REQUESTED' ? input.reason! : null,
        updated_at: now
      },
      'id = ?',
      s.id
    );
    db().run('UPDATE users SET kyc_status = ?, updated_at = ? WHERE id = ?', status, now, s.user_id);
    audit({
      actorType: 'ADMIN',
      actorId: a.id,
      actorLabel: a.row.email,
      action: `KYC_${status}`,
      resourceType: 'KYC_SUBMISSION',
      resourceId: s.id,
      oldValue: { submissionStatus: s.status, userKycStatus: user.kyc_status },
      newValue: { submissionStatus: status, userKycStatus: status },
      justification: input.reason ?? null,
      ip: clientIp(req)
    });
    emitEvent({ type: `KYC_${status}`, aggregateType: 'KYC_SUBMISSION', aggregateId: s.id, payload: { userId: s.user_id }, idempotencyKey: `kyc-decision:${s.id}:${status}` });
    const titles: Record<string, [string, string]> = {
      APPROVED: ['Identité vérifiée', 'Votre vérification d\'identité est approuvée. Vous pouvez désormais acheter et vendre sur KOLIS-BF.'],
      REJECTED: ['Vérification refusée', `Votre demande a été refusée. Motif : ${input.reason}`],
      INFO_REQUESTED: ['Informations complémentaires demandées', `Merci de compléter votre demande : ${input.reason}`]
    };
    const [title, body] = titles[status]!;
    notify({ recipientType: 'USER', recipientId: s.user_id, type: `KYC_${status}`, title, body, link: '/app/kyc' });
  });
  sendMessage({ channel: 'EMAIL', to: user.email, subject: `KOLIS-BF — ${status === 'APPROVED' ? 'identité vérifiée' : 'vérification d\'identité'}`, body: `Bonjour ${user.first_name},\n\nLe statut de votre vérification d'identité est désormais : ${status}.` });
  res.json({ status });
});
