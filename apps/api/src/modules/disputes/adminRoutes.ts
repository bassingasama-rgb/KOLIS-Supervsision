/**
 * Litiges — côté KOLIS SUPERVISION ADMIN.
 *
 * Pouvoirs strictement limités :
 *  - un administrateur PROPOSE une répartition motivée (disputes.decide + double auth) ;
 *  - un SECOND administrateur, différent, la VALIDE (contrainte SQL + contrôle applicatif) ;
 *  - l'exécution financière n'est jamais faite par le serveur : un quorum d'arbitres
 *    signe `approveRuling` depuis ses propres wallets, puis `executeRuling` applique
 *    la décision après le délai d'appel. Les fonds restent dans le séquestre d'origine.
 *
 * Toute consultation des preuves et de la conversation exige `disputes.evidence`
 * et une justification écrite ; chaque accès est journalisé.
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { keccak256, toHex } from 'viem';
import { db, newId, nowIso } from '../../db/database.ts';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.ts';
import { audit } from '../../lib/audit.ts';
import { emitEvent, notify, notifyAdminsWithPermission } from '../../lib/events.ts';
import { clientIp, pageSchema, validate } from '../../http/core.ts';
import { assertStepUp, currentAdmin, hasPermission, logAdminAction, requireAdmin, type AuthedAdmin } from '../admin/adminSession.ts';
import { getNetwork, explorerTxLink } from '../../chains/registry.ts';
import { syncOrderTx, type OrderRow, type TransactionRow } from '../orders/routes.ts';
import { transition } from '../orders/stateMachine.ts';
import { conversationMessages } from '../messages/routes.ts';
import { sendAttachment } from '../messages/attachments.ts';
import { disputeEvent, disputeTimeline, evidenceHashOf, evidenceList, type DisputeRow } from './routes.ts';

export const router = Router();

interface DecisionRow {
  id: string;
  dispute_id: string;
  round: number;
  buyer_bps: number;
  justification: string;
  ruling_hash: string;
  status: string;
  proposed_by_admin_id: string;
  approved_by_admin_id: string | null;
  rejected_reason: string | null;
  created_at: string;
  approved_at: string | null;
  executed_at: string | null;
  execution_tx_hash: string | null;
}

function load(id: string) {
  const d = db().one<DisputeRow>('SELECT * FROM disputes WHERE id = ?', id);
  if (!d) throw notFound('Litige introuvable.');
  const o = db().one<OrderRow>('SELECT * FROM orders WHERE id = ?', d.order_id)!;
  const tx = db().one<TransactionRow>('SELECT * FROM transactions WHERE order_id = ?', o.id)!;
  return { d, o, tx };
}

function party(userId: string) {
  const u = db().one<{ id: string; email: string; kyc_status: string; account_status: string }>('SELECT id, email, kyc_status, account_status FROM users WHERE id = ?', userId)!;
  const p = db().one<{ display_name: string }>('SELECT display_name FROM user_profiles WHERE user_id = ?', userId);
  return { id: u.id, displayName: p?.display_name ?? 'Utilisateur', email: u.email, kycStatus: u.kyc_status, accountStatus: u.account_status };
}

function adminLabel(id: string | null) {
  if (!id) return null;
  const a = db().one<{ id: string; full_name: string; email: string }>('SELECT id, full_name, email FROM administrators WHERE id = ?', id);
  return a ? { id: a.id, name: a.full_name, email: a.email } : null;
}

function decisionView(x: DecisionRow) {
  return {
    id: x.id,
    round: x.round,
    buyerBps: x.buyer_bps,
    buyerPercent: x.buyer_bps / 100,
    justification: x.justification,
    rulingHash: x.ruling_hash,
    status: x.status,
    proposedBy: adminLabel(x.proposed_by_admin_id),
    approvedBy: adminLabel(x.approved_by_admin_id),
    rejectedReason: x.rejected_reason,
    createdAt: x.created_at,
    approvedAt: x.approved_at,
    executedAt: x.executed_at,
    executionTx: x.execution_tx_hash ? { hash: x.execution_tx_hash, url: null as string | null } : null
  };
}

/** Informations nécessaires aux arbitres pour signer depuis LEUR wallet (le serveur ne signe jamais). */
function chainInfo(tx: TransactionRow, decision: DecisionRow | undefined) {
  const n = tx.network_id ? getNetwork(tx.network_id) : undefined;
  return {
    network: tx.network_id,
    family: n?.family ?? null,
    chainId: n ? n.chainId.toString() : null,
    networkLabel: n?.label ?? null,
    isTestnet: n?.isTestnet ?? true,
    escrowAddress: n?.escrowAddress ?? null,
    onchainRef: tx.onchain_ref,
    escrowStatus: tx.escrow_status,
    fundingTx: tx.funding_tx_hash ? { hash: tx.funding_tx_hash, url: explorerTxLink(tx.network_id, tx.funding_tx_hash) } : null,
    steps: decision && decision.status === 'APPROVED'
      ? [
          { function: 'approveRuling', args: [tx.onchain_ref, decision.buyer_bps, decision.ruling_hash], by: 'Chaque arbitre habilité, depuis son propre wallet (quorum du contrat).' },
          { function: 'executeRuling', args: [tx.onchain_ref], by: 'N\'importe quel compte, après le délai d\'appel fixé par le contrat.' }
        ]
      : [],
    notice: 'Le serveur ne détient aucune clé d\'arbitre et ne peut pas déplacer les fonds. Les arbitres signent eux-mêmes ; le contrat vérifie le quorum, le délai d\'appel et la répartition.'
  };
}

function rulingHashOf(d: DisputeRow, decisionId: string, round: number, buyerBps: number, justification: string): string {
  return keccak256(toHex(JSON.stringify({ kolis: 'ruling', disputeId: d.id, decisionId, round, buyerBps, justification }))).toLowerCase();
}

function currentRound(disputeId: string): number {
  const appealed = db().one<{ n: number }>("SELECT COUNT(*) AS n FROM arbitration_decisions WHERE dispute_id = ? AND status = 'APPEALED'", disputeId)!.n;
  return appealed + 1;
}

function audited(req: Request, a: AuthedAdmin, action: string, d: DisputeRow, extra: { oldValue?: unknown; newValue?: unknown; justification?: string } = {}) {
  audit({ actorType: 'ADMIN', actorId: a.id, actorLabel: a.row.email, action, resourceType: 'DISPUTE', resourceId: d.id, ip: clientIp(req), ...extra });
  logAdminAction(req, { adminId: a.id, email: a.row.email, action, resource: `dispute:${d.id}`, success: true });
}

/* ------------------------------------------------------------------- Liste */

router.get('/', requireAdmin('disputes.view'), (req, res) => {
  const q = validate(pageSchema.extend({ status: z.string().max(40).optional(), mine: z.enum(['1', 'true']).optional() }), req.query);
  const a = currentAdmin(req);
  const where: string[] = [];
  const params: string[] = [];
  if (q.status === 'ACTIVE') where.push("d.status <> 'CLOSED'");
  else if (q.status) {
    where.push('d.status = ?');
    params.push(q.status);
  }
  if (q.mine) {
    where.push('d.assigned_admin_id = ?');
    params.push(a.id);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db().one<{ n: number }>(`SELECT COUNT(*) AS n FROM disputes d ${w}`, ...params)!.n;
  const rows = db().all<DisputeRow & { reference: string; total_usd_cents: number; escrow_status: string; asset: string | null }>(
    `SELECT d.*, o.reference, o.total_usd_cents, t.escrow_status, t.asset FROM disputes d JOIN orders o ON o.id = d.order_id JOIN transactions t ON t.order_id = o.id ${w}
     ORDER BY CASE WHEN d.status = 'CLOSED' THEN 1 ELSE 0 END, d.response_deadline LIMIT ? OFFSET ?`,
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
      orderId: r.order_id,
      orderReference: r.reference,
      totalUsdCents: r.total_usd_cents,
      asset: r.asset,
      reason: r.reason,
      status: r.status,
      escrowStatus: r.escrow_status,
      onchainOpened: r.onchain_opened === 1,
      openedByRole: r.opened_by_role,
      responseDeadline: r.response_deadline,
      assignedAdmin: adminLabel(r.assigned_admin_id),
      createdAt: r.created_at,
      updatedAt: r.updated_at
    }))
  });
});

/* ------------------------------------------------------------------ Fiche */

router.get('/:id', requireAdmin('disputes.view'), (req, res) => {
  const a = currentAdmin(req);
  const { d, o, tx } = load(String(req.params.id));
  const decisions = db().all<DecisionRow>('SELECT * FROM arbitration_decisions WHERE dispute_id = ? ORDER BY created_at', d.id);
  const approved = decisions.find((x) => x.status === 'APPROVED');
  const evidenceCount = db().one<{ n: number }>('SELECT COUNT(*) AS n FROM dispute_evidence WHERE dispute_id = ?', d.id)!.n;
  logAdminAction(req, { adminId: a.id, email: a.row.email, action: 'DISPUTE_VIEWED', resource: `dispute:${d.id}`, success: true });
  res.json({
    dispute: {
      id: d.id,
      reason: d.reason,
      description: d.description,
      deliveryReference: d.delivery_reference,
      status: d.status,
      openedByRole: d.opened_by_role,
      responseDeadline: d.response_deadline,
      infoRequest: d.info_request,
      onchainOpened: d.onchain_opened === 1,
      evidenceHash: evidenceHashOf(d),
      assignedAdmin: adminLabel(d.assigned_admin_id),
      evidenceCount,
      timeline: disputeTimeline(d.id, 'ADMIN'),
      createdAt: d.created_at,
      closedAt: d.closed_at
    },
    order: {
      id: o.id,
      reference: o.reference,
      status: o.status,
      deliveryStatus: o.delivery_status,
      listing: JSON.parse(o.listing_snapshot) as unknown,
      quantity: o.quantity,
      totalUsdCents: o.total_usd_cents,
      createdAt: o.created_at
    },
    buyer: party(o.buyer_id),
    seller: party(o.seller_id),
    transaction: {
      reference: tx.reference,
      asset: tx.asset,
      totalBaseUnits: tx.total_base_units,
      decimals: tx.decimals,
      paymentStatus: tx.payment_status,
      escrowStatus: tx.escrow_status
    },
    decisions: decisions.map((x) => ({ ...decisionView(x), executionTx: x.execution_tx_hash ? { hash: x.execution_tx_hash, url: explorerTxLink(tx.network_id, x.execution_tx_hash) } : null })),
    chain: chainInfo(tx, approved),
    canViewEvidence: hasPermission(a, 'disputes.evidence'),
    canDecide: hasPermission(a, 'disputes.decide')
  });
});

/* ------------------------------------------- Consultation encadrée des preuves */

const justificationSchema = z.object({ justification: z.string().trim().min(10, 'Indiquez le motif de la consultation (10 caractères minimum).').max(500) });

router.post('/:id/consult', requireAdmin('disputes.evidence'), (req, res) => {
  const a = currentAdmin(req);
  const { d, o } = load(String(req.params.id));
  const { justification } = validate(justificationSchema, req.body);
  const conv = db().one<{ id: string }>('SELECT id FROM conversations WHERE order_id = ?', o.id);
  audited(req, a, 'DISPUTE_EVIDENCE_CONSULTED', d, { justification });
  res.json({ evidence: evidenceList(d.id), messages: conv ? conversationMessages(conv.id) : [] });
});

router.get('/:id/evidence/:evidenceId/file', requireAdmin('disputes.evidence'), (req, res) => {
  const a = currentAdmin(req);
  const { d } = load(String(req.params.id));
  const e = db().one<{ id: string; attachment_id: string | null }>('SELECT id, attachment_id FROM dispute_evidence WHERE id = ? AND dispute_id = ?', String(req.params.evidenceId), d.id);
  if (!e?.attachment_id) throw notFound('Pièce introuvable.');
  logAdminAction(req, { adminId: a.id, email: a.row.email, action: 'DISPUTE_EVIDENCE_FILE_OPENED', resource: `evidence:${e.id}`, success: true });
  sendAttachment(res, e.attachment_id, { type: 'EVIDENCE', id: e.id });
});

router.get('/:id/messages/:messageId/file', requireAdmin('disputes.evidence'), (req, res) => {
  const a = currentAdmin(req);
  const { o } = load(String(req.params.id));
  const m = db().one<{ id: string }>(
    'SELECT m.id FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.id = ? AND c.order_id = ?',
    String(req.params.messageId),
    o.id
  );
  const att = m && db().one<{ id: string }>("SELECT id FROM attachments WHERE owner_type = 'MESSAGE' AND owner_id = ?", m.id);
  if (!m || !att) throw notFound('Pièce jointe introuvable.');
  logAdminAction(req, { adminId: a.id, email: a.row.email, action: 'DISPUTE_MESSAGE_FILE_OPENED', resource: `message:${m.id}`, success: true });
  sendAttachment(res, att.id, { type: 'MESSAGE', id: m.id });
});

/* ------------------------------------------------------------- Instruction */

router.post('/:id/assign', requireAdmin('disputes.manage'), (req, res) => {
  const a = currentAdmin(req);
  const { d } = load(String(req.params.id));
  if (d.status === 'CLOSED') throw conflict('DISPUTE_CLOSED', 'Ce litige est clos.');
  const input = validate(z.object({ adminId: z.string().min(1).optional() }), req.body);
  const target = input.adminId ?? a.id;
  if (target !== a.id) {
    const t = db().one<{ id: string; status: string; is_owner: number }>('SELECT id, status, is_owner FROM administrators WHERE id = ?', target);
    if (!t || t.status !== 'ACTIVE') throw badRequest('ADMIN_NOT_FOUND', 'Administrateur introuvable ou inactif.');
  }
  const now = nowIso();
  db().tx(() => {
    db().run("UPDATE disputes SET assigned_admin_id = ?, status = CASE WHEN status = 'OPEN' THEN 'UNDER_REVIEW' ELSE status END, updated_at = ? WHERE id = ?", target, now, d.id);
    disputeEvent(d.id, 'ASSIGNED', 'ADMIN', a.id, 'Dossier attribué à un administrateur.');
    audited(req, a, 'DISPUTE_ASSIGNED', d, { oldValue: { assignedAdminId: d.assigned_admin_id }, newValue: { assignedAdminId: target } });
    if (target !== a.id) notify({ recipientType: 'ADMIN', recipientId: target, type: 'DISPUTE_ASSIGNED', title: 'Litige attribué', body: 'Un litige vous a été attribué.', link: `/disputes/${d.id}` });
  });
  res.json({ ok: true, assignedAdminId: target });
});

router.post('/:id/request-info', requireAdmin('disputes.manage'), (req, res) => {
  const a = currentAdmin(req);
  const { d, o } = load(String(req.params.id));
  if (d.status === 'CLOSED') throw conflict('DISPUTE_CLOSED', 'Ce litige est clos.');
  const input = validate(z.object({ message: z.string().trim().min(10).max(1000), to: z.enum(['BUYER', 'SELLER', 'BOTH']) }), req.body);
  const now = nowIso();
  db().tx(() => {
    db().run("UPDATE disputes SET status = 'INFO_REQUESTED', info_request = ?, updated_at = ? WHERE id = ?", input.message, now, d.id);
    disputeEvent(d.id, 'INFO_REQUESTED', 'ADMIN', a.id, `Informations demandées (${input.to === 'BOTH' ? 'aux deux parties' : input.to === 'BUYER' ? 'à l\'acheteur' : 'au vendeur'}) : ${input.message}`);
    audited(req, a, 'DISPUTE_INFO_REQUESTED', d, { newValue: { to: input.to } });
    const targets = input.to === 'BOTH' ? [o.buyer_id, o.seller_id] : [input.to === 'BUYER' ? o.buyer_id : o.seller_id];
    for (const t of targets) notify({ recipientType: 'USER', recipientId: t, type: 'DISPUTE_INFO_REQUESTED', title: 'Litige : informations demandées', body: `${o.reference} — ${input.message.slice(0, 140)}`, link: `/app/disputes/${d.id}` });
  });
  res.json({ ok: true });
});

router.post('/:id/notes', requireAdmin('disputes.manage'), (req, res) => {
  const a = currentAdmin(req);
  const { d } = load(String(req.params.id));
  const input = validate(z.object({ note: z.string().trim().min(3).max(2000) }), req.body);
  db().tx(() => {
    disputeEvent(d.id, 'ADMIN_NOTE', 'ADMIN', a.id, input.note);
    audited(req, a, 'DISPUTE_NOTE_ADDED', d);
  });
  res.status(201).json({ ok: true });
});

/* --------------------------------------------- Décision à double validation */

const proposeSchema = z.object({
  buyerBps: z.number().int().min(0).max(10_000),
  justification: z.string().trim().min(30, 'La décision doit être motivée (30 caractères minimum).').max(4000),
  stepUpCode: z.string().regex(/^\d{6}$/).optional()
});

router.post('/:id/decisions', requireAdmin('disputes.decide'), (req, res) => {
  const a = currentAdmin(req);
  const { d, o, tx } = load(String(req.params.id));
  const input = validate(proposeSchema, req.body);
  if (d.status === 'CLOSED') throw conflict('DISPUTE_CLOSED', 'Ce litige est clos.');
  if (tx.escrow_status !== 'DISPUTED') {
    throw conflict('NOT_DISPUTED_ONCHAIN', 'Le litige n\'est pas encore enregistré par le contrat : aucune décision exécutable ne peut être proposée tant que les fonds ne sont pas bloqués en chaîne.');
  }
  if (db().one("SELECT 1 FROM arbitration_decisions WHERE dispute_id = ? AND status IN ('PROPOSED','APPROVED')", d.id)) {
    throw conflict('DECISION_PENDING', 'Une décision est déjà proposée ou validée pour ce litige.');
  }
  assertStepUp(a, input.stepUpCode);
  const id = newId();
  const round = currentRound(d.id);
  const rulingHash = rulingHashOf(d, id, round, input.buyerBps, input.justification);
  db().tx(() => {
    db().insert('arbitration_decisions', {
      id,
      dispute_id: d.id,
      round,
      buyer_bps: input.buyerBps,
      justification: input.justification,
      ruling_hash: rulingHash,
      status: 'PROPOSED',
      proposed_by_admin_id: a.id,
      created_at: nowIso()
    });
    db().run("UPDATE disputes SET status = 'UNDER_REVIEW', updated_at = ? WHERE id = ? AND status <> 'UNDER_REVIEW'", nowIso(), d.id);
    disputeEvent(d.id, 'DECISION_PROPOSED', 'ADMIN', a.id, `Décision proposée (acheteur ${input.buyerBps / 100} %, vendeur ${(10_000 - input.buyerBps) / 100} %) — en attente de validation par un second administrateur.`);
    audited(req, a, 'DISPUTE_DECISION_PROPOSED', d, { newValue: { decisionId: id, round, buyerBps: input.buyerBps, rulingHash }, justification: input.justification });
    // Les autres administrateurs habilités sont prévenus (la validation doit venir d'un autre compte).
    notifyAdminsWithPermission('disputes.decide', { type: 'DECISION_TO_APPROVE', title: 'Décision à valider', body: `${o.reference} : une décision attend une seconde validation.`, link: `/disputes/${d.id}` }, a.id);
  });
  res.status(201).json({ decision: decisionView(db().one<DecisionRow>('SELECT * FROM arbitration_decisions WHERE id = ?', id)!) });
});

function loadDecision(d: DisputeRow, decisionId: string): DecisionRow {
  const x = db().one<DecisionRow>('SELECT * FROM arbitration_decisions WHERE id = ? AND dispute_id = ?', decisionId, d.id);
  if (!x) throw notFound('Décision introuvable.');
  return x;
}

router.post('/:id/decisions/:decisionId/approve', requireAdmin('disputes.decide'), (req, res) => {
  const a = currentAdmin(req);
  const { d, o, tx } = load(String(req.params.id));
  const x = loadDecision(d, String(req.params.decisionId));
  const input = validate(z.object({ stepUpCode: z.string().regex(/^\d{6}$/).optional() }), req.body);
  if (x.status !== 'PROPOSED') throw conflict('DECISION_NOT_PENDING', 'Cette décision n\'est plus en attente de validation.');
  if (x.proposed_by_admin_id === a.id) throw forbidden('La validation doit être faite par un administrateur différent de celui qui a proposé la décision.', 'SAME_ADMIN');
  if (tx.escrow_status !== 'DISPUTED') throw conflict('NOT_DISPUTED_ONCHAIN', 'Le séquestre n\'est plus en litige : la décision ne peut plus être validée.');
  assertStepUp(a, input.stepUpCode);
  const now = nowIso();
  db().tx(() => {
    db().run("UPDATE arbitration_decisions SET status = 'APPROVED', approved_by_admin_id = ?, approved_at = ? WHERE id = ? AND status = 'PROPOSED'", a.id, now, x.id);
    if (x.buyer_bps === 10_000 && o.status === 'DISPUTED') {
      transition({ orderId: o.id, to: 'REFUND_IN_PROGRESS', actor: 'ADMIN', actorId: a.id, message: 'Remboursement intégral validé ; exécution par le contrat après signature du quorum d\'arbitres.' });
    }
    disputeEvent(d.id, 'DECISION_APPROVED', 'ADMIN', a.id, `Décision validée par un second administrateur (acheteur ${x.buyer_bps / 100} %). Exécution en attente du quorum d'arbitres en chaîne.`);
    audited(req, a, 'DISPUTE_DECISION_APPROVED', d, { newValue: { decisionId: x.id, buyerBps: x.buyer_bps, rulingHash: x.ruling_hash } });
    emitEvent({ type: 'ARBITRATION_APPROVED', aggregateType: 'DISPUTE', aggregateId: d.id, payload: { decisionId: x.id, buyerBps: x.buyer_bps, rulingHash: x.ruling_hash }, idempotencyKey: `ruling-approved:${x.id}` });
    for (const uid of [o.buyer_id, o.seller_id]) {
      notify({ recipientType: 'USER', recipientId: uid, type: 'DISPUTE_DECISION', title: 'Décision de litige', body: `${o.reference} : acheteur ${x.buyer_bps / 100} %, vendeur ${(10_000 - x.buyer_bps) / 100} %. Exécution par le contrat après le délai d'appel.`, link: `/app/disputes/${d.id}` });
    }
  });
  const updated = db().one<DecisionRow>('SELECT * FROM arbitration_decisions WHERE id = ?', x.id)!;
  res.json({ decision: decisionView(updated), chain: chainInfo(tx, updated) });
});

router.post('/:id/decisions/:decisionId/reject', requireAdmin('disputes.decide'), (req, res) => {
  const a = currentAdmin(req);
  const { d } = load(String(req.params.id));
  const x = loadDecision(d, String(req.params.decisionId));
  const input = validate(z.object({ reason: z.string().trim().min(10).max(1000) }), req.body);
  if (x.status !== 'PROPOSED') throw conflict('DECISION_NOT_PENDING', 'Seule une décision en attente de validation peut être rejetée ou retirée.');
  db().tx(() => {
    db().run("UPDATE arbitration_decisions SET status = 'REJECTED', rejected_reason = ? WHERE id = ?", input.reason, x.id);
    disputeEvent(d.id, x.proposed_by_admin_id === a.id ? 'DECISION_WITHDRAWN' : 'DECISION_REJECTED', 'ADMIN', a.id, `Décision ${x.proposed_by_admin_id === a.id ? 'retirée' : 'rejetée'} : ${input.reason}`);
    audited(req, a, 'DISPUTE_DECISION_REJECTED', d, { newValue: { decisionId: x.id }, justification: input.reason });
  });
  res.json({ ok: true });
});

/* ------------------------------------------------ Synchronisation en chaîne */

/**
 * Enregistre une transaction d'arbitre (approveRuling, executeRuling…) signée hors
 * du serveur. Le backend se contente de lire et vérifier les événements du contrat.
 */
router.post('/:id/sync-tx', requireAdmin('disputes.manage'), async (req, res) => {
  const a = currentAdmin(req);
  const { d, o } = load(String(req.params.id));
  const { txHash } = validate(z.object({ txHash: z.string().trim().min(64).max(80) }), req.body);
  const r = await syncOrderTx(o, txHash);
  logAdminAction(req, { adminId: a.id, email: a.row.email, action: 'DISPUTE_TX_SYNCED', resource: `dispute:${d.id}`, success: true });
  res.json(r);
});
