/**
 * Litiges — côté utilisateurs (KOLIS-BF).
 *
 * Ouvrir un litige ici crée le dossier (motif, description, preuves) ; le BLOCAGE
 * des fonds est réalisé par le contrat lorsque la partie signe `openDispute` depuis
 * son wallet. Les fonds restent dans le séquestre d'origine (jamais déplacés).
 * Les preuves sont horodatées, hachées (SHA-256) et non modifiables.
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { DISPUTE_REASONS, DISPUTE_REASON_LABEL } from '@kolis/shared';
import { db, newId, nowIso } from '../../db/database.ts';
import { sha256Hex } from '../../lib/crypto.ts';
import { badRequest, conflict, notFound } from '../../lib/errors.ts';
import { audit } from '../../lib/audit.ts';
import { hit } from '../../lib/rateLimit.ts';
import { emitEvent, notify, notifyAdminsWithPermission } from '../../lib/events.ts';
import { clientIp, validate } from '../../http/core.ts';
import { currentUser, requireUser } from '../auth/userSession.ts';
import { loadOrderFor, type OrderRow, type TransactionRow } from '../orders/routes.ts';
import { attachmentInput, attachmentMeta, saveAttachment, sendAttachment } from '../messages/attachments.ts';

export const RESPONSE_HOURS = 72;

export interface DisputeRow {
  id: string;
  order_id: string;
  opened_by_user_id: string;
  opened_by_role: 'BUYER' | 'SELLER';
  reason: string;
  description: string;
  delivery_reference: string | null;
  status: string;
  response_deadline: string;
  assigned_admin_id: string | null;
  info_request: string | null;
  onchain_opened: number;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
}

export function disputeEvent(disputeId: string, type: string, actorType: 'BUYER' | 'SELLER' | 'ADMIN' | 'SYSTEM', actorId: string | null, message: string) {
  db().insert('dispute_events', { id: newId(), dispute_id: disputeId, type, actor_type: actorType, actor_id: actorId, message, created_at: nowIso() });
}

export function addEvidence(d: DisputeRow, author: { type: 'BUYER' | 'SELLER' | 'ADMIN'; id: string }, text: string | null, attachment?: z.infer<typeof attachmentInput>) {
  const id = newId();
  let attachmentId: string | null = null;
  let fileHash = '';
  if (attachment) {
    const saved = saveAttachment(attachment, { type: 'EVIDENCE', id }, { type: author.type === 'ADMIN' ? 'ADMIN' : 'USER', id: author.id });
    attachmentId = saved.id;
    fileHash = saved.sha256;
  }
  db().insert('dispute_evidence', {
    id,
    dispute_id: d.id,
    author_type: author.type,
    author_id: author.id,
    text,
    attachment_id: attachmentId,
    content_sha256: sha256Hex(`${text ?? ''}|${fileHash}`),
    created_at: nowIso()
  });
  return id;
}

export function evidenceList(disputeId: string) {
  return db()
    .all<{ id: string; author_type: string; author_id: string; text: string | null; attachment_id: string | null; content_sha256: string; created_at: string }>(
      'SELECT * FROM dispute_evidence WHERE dispute_id = ? ORDER BY created_at, rowid',
      disputeId
    )
    .map((e) => ({ id: e.id, authorType: e.author_type, text: e.text, attachment: attachmentMeta(e.attachment_id), sha256: e.content_sha256, createdAt: e.created_at }));
}

/** Événements réservés à l'équipe KOLIS, jamais renvoyés aux parties. */
const INTERNAL_EVENT_TYPES = ['ADMIN_NOTE'] as const;

export function disputeTimeline(disputeId: string, audience: 'PARTIES' | 'ADMIN') {
  const internal = audience === 'PARTIES' ? `AND type NOT IN (${INTERNAL_EVENT_TYPES.map((t) => `'${t}'`).join(',')})` : '';
  return db()
    .all<{ type: string; actor_type: string; message: string; created_at: string }>(`SELECT type, actor_type, message, created_at FROM dispute_events WHERE dispute_id = ? ${internal} ORDER BY created_at, rowid`, disputeId)
    .map((e) => ({ type: e.type, actor: e.actor_type, message: e.message, createdAt: e.created_at }));
}

/** Empreinte bytes32 enregistrée en chaîne à l'ouverture (lien dossier ↔ contrat). */
export function evidenceHashOf(d: Pick<DisputeRow, 'id' | 'description' | 'reason'>): `0x${string}` {
  return `0x${sha256Hex(`${d.id}|${d.reason}|${d.description}`)}`;
}

/* --------------------------------------------------------------- Ouverture */

export const orderDisputeRouter = Router({ mergeParams: true });
orderDisputeRouter.use(requireUser);

orderDisputeRouter.post('/', (req, res) => {
  const u = currentUser(req);
  hit(`dispute-open:${u.id}`, 10, 86_400_000);
  const { o, role } = loadOrderFor(req);
  const input = validate(
    z.object({
      reason: z.enum(DISPUTE_REASONS),
      description: z.string().trim().min(20, 'Décrivez le problème (20 caractères minimum).').max(4000),
      deliveryReference: z.string().trim().max(120).optional(),
      attachment: attachmentInput.optional()
    }),
    req.body
  );
  const tx = db().one<TransactionRow>('SELECT * FROM transactions WHERE order_id = ?', o.id)!;
  if (!['FUNDED', 'DISPUTED'].includes(tx.escrow_status)) throw conflict('NOT_FUNDED', 'Un litige ne peut être ouvert que sur une commande dont les fonds sont sécurisés dans le séquestre.');
  if (role === 'BUYER' && tx.escrow_status === 'FUNDED' && tx.release_after && tx.release_after <= nowIso()) {
    throw conflict('PROTECTION_OVER', 'La période de protection est écoulée : un litige ne peut plus être ouvert par l\'acheteur.');
  }
  if (db().one("SELECT 1 FROM disputes WHERE order_id = ? AND status <> 'CLOSED'", o.id)) throw conflict('DISPUTE_EXISTS', 'Un litige est déjà ouvert pour cette commande.');
  const id = newId();
  const now = nowIso();
  const deadline = new Date(Date.now() + RESPONSE_HOURS * 3_600_000).toISOString();
  db().tx(() => {
    db().insert('disputes', {
      id,
      order_id: o.id,
      opened_by_user_id: u.id,
      opened_by_role: role,
      reason: input.reason,
      description: input.description,
      delivery_reference: input.deliveryReference ?? null,
      status: 'AWAITING_RESPONSE',
      response_deadline: deadline,
      onchain_opened: tx.escrow_status === 'DISPUTED' ? 1 : 0,
      created_at: now,
      updated_at: now
    });
    const d = db().one<DisputeRow>('SELECT * FROM disputes WHERE id = ?', id)!;
    addEvidence(d, { type: role, id: u.id }, input.description, input.attachment);
    disputeEvent(id, 'OPENED', role, u.id, `Litige ouvert par ${role === 'BUYER' ? 'l\'acheteur' : 'le vendeur'} — motif : ${DISPUTE_REASON_LABEL[input.reason].toLowerCase()}.`);
    audit({ actorType: 'USER', actorId: u.id, action: 'DISPUTE_OPENED', resourceType: 'DISPUTE', resourceId: id, newValue: { orderId: o.id, reason: input.reason }, ip: clientIp(req) });
    emitEvent({ type: 'DISPUTE_OPENED', aggregateType: 'DISPUTE', aggregateId: id, payload: { orderId: o.id }, idempotencyKey: `dispute-opened:${id}` });
    notify({ recipientType: 'USER', recipientId: role === 'BUYER' ? o.seller_id : o.buyer_id, type: 'DISPUTE_OPENED', title: 'Litige ouvert', body: `${o.reference} — répondez avant le ${deadline}.`, link: `/app/disputes/${id}` });
    notifyAdminsWithPermission('disputes.view', { type: 'DISPUTE_OPENED', title: 'Nouveau litige', body: `${o.reference} (${input.reason}).`, link: `/disputes/${id}` });
  });
  const d = db().one<DisputeRow>('SELECT * FROM disputes WHERE id = ?', id)!;
  res.status(201).json({
    dispute: userDisputeView(d, u.id),
    // Étape obligatoire : signer openDispute depuis le wallet pour BLOQUER la libération.
    chainAction: tx.escrow_status === 'FUNDED' ? { contract: tx.network_id, function: 'openDispute', args: [tx.onchain_ref, evidenceHashOf(d)] } : null,
    warning: tx.escrow_status === 'FUNDED' ? 'Tant que le litige n\'est pas enregistré par le contrat (signature depuis votre wallet), la libération automatique reste possible à la fin de la période de protection.' : null
  });
});

/* ------------------------------------------------------------- Consultation */

export const router = Router();
router.use(requireUser);

function loadForParty(req: Request): { d: DisputeRow; o: OrderRow; role: 'BUYER' | 'SELLER' } {
  const u = currentUser(req);
  const d = db().one<DisputeRow>('SELECT * FROM disputes WHERE id = ?', String(req.params.id));
  if (!d) throw notFound('Litige introuvable.');
  const o = db().one<OrderRow>('SELECT * FROM orders WHERE id = ?', d.order_id)!;
  if (o.buyer_id !== u.id && o.seller_id !== u.id) throw notFound('Litige introuvable.');
  return { d, o, role: o.buyer_id === u.id ? 'BUYER' : 'SELLER' };
}

function userDisputeView(d: DisputeRow, viewerId: string) {
  const o = db().one<OrderRow>('SELECT * FROM orders WHERE id = ?', d.order_id)!;
  const tx = db().one<TransactionRow>('SELECT * FROM transactions WHERE order_id = ?', o.id)!;
  const decisions = db().all<{ id: string; round: number; buyer_bps: number; justification: string; ruling_hash: string; status: string; approved_at: string | null; executed_at: string | null }>(
    "SELECT * FROM arbitration_decisions WHERE dispute_id = ? AND status IN ('APPROVED','EXECUTED','APPEALED') ORDER BY created_at",
    d.id
  );
  return {
    id: d.id,
    orderId: o.id,
    orderReference: o.reference,
    role: o.buyer_id === viewerId ? 'BUYER' : 'SELLER',
    openedByRole: d.opened_by_role,
    reason: d.reason,
    description: d.description,
    deliveryReference: d.delivery_reference,
    status: d.status,
    responseDeadline: d.response_deadline,
    infoRequest: d.info_request,
    onchainOpened: d.onchain_opened === 1,
    escrowStatus: tx.escrow_status,
    onchainRef: tx.onchain_ref,
    evidenceHash: evidenceHashOf(d),
    evidence: evidenceList(d.id),
    timeline: disputeTimeline(d.id, 'PARTIES'),
    decisions: decisions.map((x) => ({ id: x.id, round: x.round, buyerPercent: x.buyer_bps / 100, justification: x.justification, rulingHash: x.ruling_hash, status: x.status, approvedAt: x.approved_at, executedAt: x.executed_at })),
    notice: 'La décision repose sur l\'examen humain des preuves par au moins deux administrateurs, puis sur la validation en chaîne d\'un quorum d\'arbitres. Le contrat ne peut pas vérifier lui-même la réalité d\'une livraison.',
    createdAt: d.created_at,
    closedAt: d.closed_at
  };
}

router.get('/', (req, res) => {
  const u = currentUser(req);
  const rows = db().all<DisputeRow>(
    'SELECT d.* FROM disputes d JOIN orders o ON o.id = d.order_id WHERE o.buyer_id = ? OR o.seller_id = ? ORDER BY d.updated_at DESC LIMIT 100',
    u.id,
    u.id
  );
  res.json({ items: rows.map((d) => ({ id: d.id, orderId: d.order_id, reason: d.reason, status: d.status, openedByRole: d.opened_by_role, onchainOpened: d.onchain_opened === 1, createdAt: d.created_at, updatedAt: d.updated_at })) });
});

router.get('/:id', (req, res) => {
  const u = currentUser(req);
  const { d } = loadForParty(req);
  res.json({ dispute: userDisputeView(d, u.id) });
});

router.post('/:id/evidence', (req, res) => {
  const u = currentUser(req);
  hit(`evidence:${u.id}`, 30, 3_600_000);
  const { d, o, role } = loadForParty(req);
  if (d.status === 'CLOSED') throw conflict('DISPUTE_CLOSED', 'Ce litige est clos.');
  const input = validate(z.object({ text: z.string().trim().max(4000).optional(), attachment: attachmentInput.optional() }), req.body);
  if (!input.text && !input.attachment) throw badRequest('EMPTY_EVIDENCE', 'Ajoutez un texte ou un fichier.');
  const now = nowIso();
  db().tx(() => {
    addEvidence(d, { type: role, id: u.id }, input.text ?? null, input.attachment);
    let status = d.status;
    // Première réponse de la partie adverse, ou réponse à une demande d'information : le dossier passe en examen.
    if ((d.status === 'AWAITING_RESPONSE' && role !== d.opened_by_role) || d.status === 'INFO_REQUESTED' || d.status === 'OPEN') status = 'UNDER_REVIEW';
    db().run('UPDATE disputes SET status = ?, updated_at = ? WHERE id = ?', status, now, d.id);
    disputeEvent(d.id, 'EVIDENCE_ADDED', role, u.id, `Nouvelle pièce versée par ${role === 'BUYER' ? 'l\'acheteur' : 'le vendeur'}.`);
    notify({ recipientType: 'USER', recipientId: role === 'BUYER' ? o.seller_id : o.buyer_id, type: 'DISPUTE_EVIDENCE', title: 'Litige : nouvelle pièce', body: `${o.reference} — l'autre partie a ajouté un élément.`, link: `/app/disputes/${d.id}` });
    if (d.assigned_admin_id) notify({ recipientType: 'ADMIN', recipientId: d.assigned_admin_id, type: 'DISPUTE_EVIDENCE', title: 'Litige : nouvelle pièce', body: o.reference, link: `/disputes/${d.id}` });
  });
  res.status(201).json({ dispute: userDisputeView(db().one<DisputeRow>('SELECT * FROM disputes WHERE id = ?', d.id)!, u.id) });
});

router.get('/:id/evidence/:evidenceId/file', (req, res) => {
  const { d } = loadForParty(req);
  const e = db().one<{ id: string; attachment_id: string | null }>('SELECT id, attachment_id FROM dispute_evidence WHERE id = ? AND dispute_id = ?', String(req.params.evidenceId), d.id);
  if (!e?.attachment_id) throw notFound('Pièce introuvable.');
  sendAttachment(res, e.attachment_id, { type: 'EVIDENCE', id: e.id });
});
