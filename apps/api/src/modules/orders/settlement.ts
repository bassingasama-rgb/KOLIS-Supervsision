/**
 * Règlement : application des événements du contrat de séquestre à la base commune.
 *
 * Source de vérité financière = le contrat. Le backend ne fait que REFLÉTER des
 * événements vérifiés (bloc confirmé, adresse du séquestre configurée, référence
 * de commande connue, montants identiques à l'autorisation signée).
 *
 * Idempotence : chaque journal est enregistré une seule fois
 * (UNIQUE network_id, tx_hash, log_index) et traité une seule fois (processed_at).
 * Le même événement peut donc arriver par l'indexeur ET par la vérification
 * immédiate d'un hash soumis par le frontend sans effet double.
 */
import { ESCROW_STATUS_LABEL, PAYMENT_ASSET_INFO, formatBaseUnits, formatServerDateTime, type EscrowStatus, type NetworkFamily, type OrderStatus, type PaymentAsset } from '@kolis/shared';
import { db, newId, nowIso } from '../../db/database.ts';
import { audit } from '../../lib/audit.ts';
import { emitEvent, notify, notifyAdminsWithPermission } from '../../lib/events.ts';
import { type NetworkRuntime, sameAddress } from '../../chains/registry.ts';
import { canTransition, logOrderEvent, transition } from './stateMachine.ts';

export interface EscrowLog {
  txHash: string;
  logIndex: number;
  blockNumber: bigint | number;
  eventName: string;
  /** Arguments décodés ; adresses déjà au format de la famille (BSC 0x…, TRON T…). */
  args: Record<string, unknown>;
}

interface TxRow {
  id: string;
  order_id: string;
  network_id: string;
  asset: string;
  onchain_ref: string;
  amount_base_units: string;
  fee_base_units: string;
  total_base_units: string;
  buyer_address: string;
  seller_address: string;
  escrow_status: string;
  payment_status: string;
  decimals: number;
}

const json = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x));

/** Enregistre des journaux (sans doublon) puis les traite. Retourne le nombre de NOUVEAUX journaux. */
export function ingestEscrowLogs(n: NetworkRuntime, logs: EscrowLog[]): number {
  const escrow = db().one<{ id: string }>('SELECT id FROM escrow_contracts WHERE network_id = ? AND address = ?', n.id, n.escrowAddress);
  if (!escrow) throw new Error(`Séquestre non enregistré pour ${n.id}`);
  let inserted = 0;
  for (const l of logs) {
    const ref = typeof l.args.orderRef === 'string' ? (l.args.orderRef as string).toLowerCase() : null;
    const r = db().run(
      `INSERT INTO escrow_events (id, escrow_contract_id, network_id, tx_hash, log_index, block_number, event_name, onchain_ref, data, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(network_id, tx_hash, log_index) DO NOTHING`,
      newId(),
      escrow.id,
      n.id,
      l.txHash.toLowerCase(),
      l.logIndex,
      Number(l.blockNumber),
      l.eventName,
      ref,
      json(l.args),
      nowIso()
    );
    inserted += r.changes;
  }
  processPendingEscrowEvents(n);
  return inserted;
}

/** Traite, dans l'ordre de la chaîne, les événements non encore appliqués. */
export function processPendingEscrowEvents(n: NetworkRuntime): void {
  const pending = db().all<{ id: string; tx_hash: string; log_index: number; block_number: number; event_name: string; onchain_ref: string | null; data: string }>(
    'SELECT * FROM escrow_events WHERE network_id = ? AND processed_at IS NULL ORDER BY block_number, log_index',
    n.id
  );
  for (const e of pending) {
    try {
      db().tx(() => {
        applyEvent(n, { txHash: e.tx_hash, logIndex: e.log_index, blockNumber: e.block_number, eventName: e.event_name, args: JSON.parse(e.data) }, e.onchain_ref);
        db().run('UPDATE escrow_events SET processed_at = ?, process_error = NULL WHERE id = ?', nowIso(), e.id);
      });
    } catch (err) {
      const msg = (err as Error).message.slice(0, 500);
      db().run('UPDATE escrow_events SET process_error = ? WHERE id = ?', msg, e.id);
      console.error(`[règlement] ${n.id} ${e.event_name} ${e.tx_hash}#${e.log_index} : ${msg}`);
    }
  }
}

function loadTx(n: NetworkRuntime, ref: string | null): TxRow | null {
  if (!ref) return null;
  return db().one<TxRow>('SELECT * FROM transactions WHERE onchain_ref = ? AND network_id = ?', ref, n.id) ?? null;
}

function orderOf(orderId: string) {
  return db().one<{ id: string; status: OrderStatus; buyer_id: string; seller_id: string; reference: string; listing_id: string; quantity: number }>(
    'SELECT id, status, buyer_id, seller_id, reference, listing_id, quantity FROM orders WHERE id = ?',
    orderId
  )!;
}

function openDispute(orderId: string) {
  return db().one<{ id: string; status: string }>("SELECT id, status FROM disputes WHERE order_id = ? AND status <> 'CLOSED'", orderId) ?? null;
}

function disputeEvent(disputeId: string, type: string, message: string) {
  db().insert('dispute_events', { id: newId(), dispute_id: disputeId, type, actor_type: 'CHAIN', actor_id: null, message, created_at: nowIso() });
}

function closeDispute(orderId: string, status: 'FUNDS_RELEASED' | 'CLOSED', message: string) {
  const d = openDispute(orderId);
  if (!d) return;
  const now = nowIso();
  db().run("UPDATE disputes SET status = 'CLOSED', updated_at = ?, closed_at = ? WHERE id = ?", now, now, d.id);
  disputeEvent(d.id, status === 'FUNDS_RELEASED' ? 'FUNDS_RELEASED' : 'CLOSED', message);
}

function both(o: { buyer_id: string; seller_id: string; reference: string; id: string }, type: string, title: string, body: string) {
  for (const uid of [o.buyer_id, o.seller_id]) notify({ recipientType: 'USER', recipientId: uid, type, title, body: `${o.reference} — ${body}`, link: `/app/orders/${o.id}` });
}

function moveTo(orderId: string, to: OrderStatus, message: string, data: Record<string, unknown>) {
  const o = orderOf(orderId);
  if (o.status === to) return;
  if (!canTransition(o.status, to, 'CHAIN')) {
    // La chaîne fait foi : l'incohérence est journalisée et signalée, jamais ignorée silencieusement.
    logOrderEvent({ orderId, type: 'CHAIN_STATE_MISMATCH', from: o.status, to, actor: 'CHAIN', message: `Événement blockchain inattendu au statut ${o.status} : ${message}`, data });
    notifyAdminsWithPermission('transactions.view', { type: 'CHAIN_STATE_MISMATCH', title: 'Incohérence de statut', body: `${o.reference} : ${message} (statut ${o.status}).`, link: `/transactions/${orderId}` });
    db().update('orders', { status: to, updated_at: nowIso(), ...(to === 'COMPLETED' ? { completed_at: nowIso() } : {}) }, 'id = ?', orderId);
    return;
  }
  transition({ orderId, to, actor: 'CHAIN', message, data });
}

function applyEvent(n: NetworkRuntime, ev: EscrowLog, ref: string | null): void {
  const t = loadTx(n, ref);
  const family: NetworkFamily = n.family;
  if (!t) {
    if (['Deposited', 'Released', 'Refunded', 'DisputeOpened', 'RulingExecuted', 'RulingProposed', 'Appealed', 'DisputeTimedOut', 'RulingApproved'].includes(ev.eventName)) {
      notifyAdminsWithPermission('transactions.view', { type: 'UNKNOWN_ESCROW_REF', title: 'Séquestre inconnu', body: `Événement ${ev.eventName} pour une référence inconnue sur ${n.id} (${ev.txHash}).` });
    }
    return; // événements de gouvernance ou référence inconnue : conservés dans escrow_events
  }
  const o = orderOf(t.order_id);
  const now = nowIso();
  const a = ev.args;
  const data = { txHash: ev.txHash, logIndex: ev.logIndex, block: Number(ev.blockNumber), event: ev.eventName };

  switch (ev.eventName) {
    case 'Deposited': {
      const mismatches: string[] = [];
      if (String(a.amount) !== t.amount_base_units) mismatches.push('montant');
      if (String(a.fee) !== t.fee_base_units) mismatches.push('frais');
      if (!sameAddress(family, String(a.seller), t.seller_address)) mismatches.push('vendeur');
      if (!sameAddress(family, String(a.buyer), t.buyer_address)) mismatches.push('acheteur');
      const token = db().one<{ address: string }>('SELECT address FROM token_contracts WHERE network_id = ? AND asset = ?', n.id, t.asset);
      if (!token || !sameAddress(family, String(a.token), token.address)) mismatches.push('jeton');
      const paymentId = newId();
      db().insert('blockchain_payments', {
        id: paymentId,
        transaction_id: t.id,
        network_id: n.id,
        tx_hash: ev.txHash,
        log_index: ev.logIndex,
        block_number: Number(ev.blockNumber),
        from_address: String(a.buyer),
        token_address: String(a.token),
        amount_base_units: (BigInt(String(a.amount)) + BigInt(String(a.fee))).toString(),
        status: mismatches.length ? 'INVALID' : 'CONFIRMED',
        confirmations: n.confirmations,
        invalid_reason: mismatches.length ? `Écart : ${mismatches.join(', ')}` : null,
        detected_at: now,
        confirmed_at: mismatches.length ? null : now
      });
      // Les fonds SONT dans le contrat quoi qu'il arrive : statut séquestre FUNDED.
      db().update(
        'transactions',
        { payment_status: mismatches.length ? 'FAILED' : 'CONFIRMED', escrow_status: 'FUNDED', funding_tx_hash: ev.txHash, release_after: new Date(Number(a.releaseAfter) * 1000).toISOString(), updated_at: now },
        'id = ?',
        t.id
      );
      if (mismatches.length) {
        logOrderEvent({ orderId: o.id, type: 'PAYMENT_INVALID', actor: 'CHAIN', message: `Dépôt non conforme à l'autorisation (${mismatches.join(', ')}).`, data });
        notifyAdminsWithPermission('transactions.view', { type: 'PAYMENT_INVALID', title: 'Dépôt non conforme', body: `${o.reference} : ${mismatches.join(', ')}.`, link: `/transactions/${o.id}` });
        audit({ actorType: 'CHAIN', actorLabel: n.id, action: 'PAYMENT_INVALID', resourceType: 'ORDER', resourceId: o.id, newValue: { mismatches, txHash: ev.txHash } });
        return;
      }
      db().run("UPDATE fees SET status = 'HELD', amount_base_units = ?, updated_at = ? WHERE order_id = ?", t.fee_base_units, now, o.id);
      logOrderEvent({ orderId: o.id, type: 'PAYMENT_CONFIRMED', actor: 'CHAIN', message: `Paiement confirmé sur ${n.label} (${n.confirmations} confirmation(s)).`, data });
      if (o.status === 'EXPIRED' || o.status === 'CANCELLED') {
        notifyAdminsWithPermission('transactions.view', { type: 'LATE_PAYMENT', title: 'Paiement après annulation/expiration', body: `${o.reference} : fonds reçus au statut ${o.status}. Le vendeur doit expédier ou rembourser.`, link: `/transactions/${o.id}` });
      }
      moveTo(o.id, 'FUNDS_SECURED', 'Fonds sécurisés dans le contrat de séquestre.', data);
      audit({ actorType: 'CHAIN', actorLabel: n.id, action: 'ESCROW_FUNDED', resourceType: 'ORDER', resourceId: o.id, newValue: { txHash: ev.txHash, amount: t.amount_base_units, fee: t.fee_base_units } });
      both(o, 'FUNDS_SECURED', 'Fonds sécurisés', 'le paiement est bloqué dans le contrat de séquestre. Le vendeur peut préparer la commande.');
      return;
    }
    case 'Released': {
      db().update('transactions', { escrow_status: 'RELEASED', settlement_tx_hash: ev.txHash, seller_amount_base_units: String(a.amount), updated_at: now }, 'id = ?', t.id);
      db().run("UPDATE fees SET status = 'COLLECTED', updated_at = ? WHERE order_id = ?", now, o.id);
      closeDispute(o.id, 'FUNDS_RELEASED', 'Fonds libérés au vendeur par le contrat.');
      moveTo(o.id, 'COMPLETED', a.byBuyer ? 'Réception confirmée par l\'acheteur : fonds libérés au vendeur.' : 'Période de protection écoulée sans litige : fonds libérés au vendeur.', data);
      audit({ actorType: 'CHAIN', actorLabel: n.id, action: 'ESCROW_RELEASED', resourceType: 'ORDER', resourceId: o.id, newValue: { txHash: ev.txHash, byBuyer: !!a.byBuyer } });
      both(o, 'ESCROW_RELEASED', 'Transaction terminée', 'les fonds ont été libérés au vendeur.');
      return;
    }
    case 'DisputeTimedOut':
      return; // suivi par un événement Refunded dans la même transaction
    case 'Refunded': {
      db().update('transactions', { escrow_status: 'REFUNDED', settlement_tx_hash: ev.txHash, updated_at: now }, 'id = ?', t.id);
      db().run("UPDATE fees SET status = 'REFUNDED', updated_at = ? WHERE order_id = ?", now, o.id);
      db().insert('refunds', { id: newId(), order_id: o.id, amount_base_units: String(a.total), asset: t.asset, reason: a.bySeller ? 'Remboursement volontaire du vendeur' : 'Délai d\'arbitrage expiré', status: 'COMPLETED', tx_hash: ev.txHash, created_at: now, completed_at: now });
      closeDispute(o.id, 'CLOSED', 'Acheteur remboursé par le contrat.');
      moveTo(o.id, 'REFUNDED', a.bySeller ? 'Remboursement effectué par le vendeur.' : 'Aucune décision dans le délai d\'arbitrage : acheteur remboursé.', data);
      restoreStock(o.id);
      audit({ actorType: 'CHAIN', actorLabel: n.id, action: 'ESCROW_REFUNDED', resourceType: 'ORDER', resourceId: o.id, newValue: { txHash: ev.txHash, total: String(a.total) } });
      both(o, 'ESCROW_REFUNDED', 'Remboursement effectué', 'l\'acheteur a été remboursé par le contrat de séquestre.');
      return;
    }
    case 'DisputeOpened': {
      db().update('transactions', { escrow_status: 'DISPUTED', updated_at: now }, 'id = ?', t.id);
      let d = openDispute(o.id);
      if (!d) {
        // Litige ouvert directement sur la blockchain (hors application) : on le reflète.
        const byBuyer = sameAddress(family, String(a.by), t.buyer_address);
        const id = newId();
        db().insert('disputes', {
          id,
          order_id: o.id,
          opened_by_user_id: byBuyer ? o.buyer_id : o.seller_id,
          opened_by_role: byBuyer ? 'BUYER' : 'SELLER',
          reason: 'OTHER',
          description: 'Litige ouvert directement sur la blockchain. Les parties sont invitées à déposer leurs explications et preuves.',
          status: 'OPEN',
          response_deadline: new Date(Date.now() + 72 * 3_600_000).toISOString(),
          onchain_opened: 1,
          created_at: now,
          updated_at: now
        });
        d = { id, status: 'OPEN' };
      } else {
        db().run('UPDATE disputes SET onchain_opened = 1, updated_at = ? WHERE id = ?', now, d.id);
      }
      disputeEvent(d.id, 'ONCHAIN_OPENED', `Litige enregistré par le contrat : fonds bloqués. Échéance d'arbitrage : ${formatServerDateTime(Number(a.deadline) * 1000)}.`);
      moveTo(o.id, 'DISPUTED', 'Litige ouvert : la libération des fonds est bloquée dans le contrat.', data);
      emitEvent({ type: 'DISPUTE_ONCHAIN', aggregateType: 'DISPUTE', aggregateId: d.id, payload: { orderId: o.id }, idempotencyKey: `dispute-onchain:${d.id}` });
      notifyAdminsWithPermission('disputes.view', { type: 'DISPUTE_OPENED', title: 'Nouveau litige', body: `${o.reference} : fonds bloqués dans le séquestre.`, link: `/disputes/${d.id}` });
      both(o, 'DISPUTE_OPENED', 'Litige ouvert', 'les fonds restent bloqués dans le contrat jusqu\'à la décision.');
      return;
    }
    case 'RulingApproved': {
      const d = openDispute(o.id);
      if (d) disputeEvent(d.id, 'ONCHAIN_APPROVAL', `Approbation en chaîne d'un arbitre (${String(a.approvals)} au total, répartition acheteur ${Number(a.buyerBps) / 100} %).`);
      return;
    }
    case 'RulingProposed': {
      const d = openDispute(o.id);
      if (!d) return;
      db().run("UPDATE disputes SET status = 'DECISION_RENDERED', updated_at = ? WHERE id = ?", now, d.id);
      disputeEvent(d.id, 'RULING_ONCHAIN', `Décision validée en chaîne par le quorum d'arbitres. Délai d'appel jusqu'au ${formatServerDateTime(Number(a.finalAt) * 1000)}.`);
      both(o, 'RULING_PROPOSED', 'Décision d\'arbitrage', `décision rendue (acheteur ${Number(a.buyerBps) / 100} %). Elle peut être contestée pendant le délai d'appel.`);
      return;
    }
    case 'Appealed': {
      const d = openDispute(o.id);
      if (!d) return;
      db().run("UPDATE disputes SET status = 'UNDER_REVIEW', updated_at = ? WHERE id = ?", now, d.id);
      db().run("UPDATE arbitration_decisions SET status = 'APPEALED' WHERE dispute_id = ? AND status = 'APPROVED'", d.id);
      disputeEvent(d.id, 'APPEALED', `Décision contestée : nouvel examen (tour ${String(a.newRound)}) avec un quorum renforcé.`);
      notifyAdminsWithPermission('disputes.view', { type: 'DISPUTE_APPEALED', title: 'Appel d\'une décision', body: `${o.reference} : décision contestée.`, link: `/disputes/${d.id}` });
      both(o, 'DISPUTE_APPEALED', 'Décision contestée', 'un nouvel examen est engagé.');
      return;
    }
    case 'RulingExecuted': {
      const toBuyer = BigInt(String(a.toBuyer));
      const toSeller = BigInt(String(a.toSeller));
      const escrowStatus = toSeller === 0n ? 'REFUNDED' : toBuyer === 0n ? 'RELEASED' : 'SPLIT';
      db().update('transactions', { escrow_status: escrowStatus, settlement_tx_hash: ev.txHash, seller_amount_base_units: toSeller.toString(), updated_at: now }, 'id = ?', t.id);
      db().run('UPDATE fees SET status = ?, updated_at = ? WHERE order_id = ?', BigInt(String(a.feePaid)) > 0n ? 'COLLECTED' : 'REFUNDED', now, o.id);
      if (toBuyer > 0n) {
        db().insert('refunds', { id: newId(), order_id: o.id, amount_base_units: toBuyer.toString(), asset: t.asset, reason: 'Décision d\'arbitrage', status: 'COMPLETED', tx_hash: ev.txHash, created_at: now, completed_at: now });
      }
      const d = openDispute(o.id);
      if (d) {
        db().run("UPDATE arbitration_decisions SET status = 'EXECUTED', executed_at = ?, execution_tx_hash = ? WHERE dispute_id = ? AND ruling_hash = ?", now, ev.txHash, d.id, String(a.rulingHash).toLowerCase());
        // Jamais présenté comme un vrai stablecoin sur un réseau de test.
        const unit = `${PAYMENT_ASSET_INFO[t.asset as PaymentAsset]?.symbol ?? ''}${n.isTestnet ? ' de test' : ''}`;
        const amount = (v: bigint) => `${formatBaseUnits(v, t.decimals, 6)} ${unit}`.trim();
        closeDispute(o.id, toSeller > 0n ? 'FUNDS_RELEASED' : 'CLOSED', `Décision exécutée par le contrat : ${amount(toBuyer)} à l'acheteur, ${amount(toSeller)} au vendeur.`);
      }
      moveTo(o.id, toSeller === 0n ? 'REFUNDED' : 'COMPLETED', `Décision d'arbitrage exécutée par le contrat (${ESCROW_STATUS_LABEL[escrowStatus as EscrowStatus].toLowerCase()}).`, { ...data, toBuyer: toBuyer.toString(), toSeller: toSeller.toString() });
      if (toSeller === 0n) restoreStock(o.id);
      audit({ actorType: 'CHAIN', actorLabel: n.id, action: 'RULING_EXECUTED', resourceType: 'ORDER', resourceId: o.id, newValue: { txHash: ev.txHash, toBuyer: toBuyer.toString(), toSeller: toSeller.toString() } });
      both(o, 'RULING_EXECUTED', 'Litige réglé', 'la décision d\'arbitrage a été exécutée par le contrat.');
      return;
    }
    default:
      return;
  }
}

/** Remet en stock la quantité d'une commande non aboutie (produits uniquement). */
export function restoreStock(orderId: string): void {
  const o = db().one<{ listing_id: string; quantity: number; stock_restored: number }>(
    "SELECT o.listing_id, o.quantity, (SELECT COUNT(*) FROM transaction_events e WHERE e.order_id = o.id AND e.type = 'STOCK_RESTORED') AS stock_restored FROM orders o WHERE o.id = ?",
    orderId
  );
  if (!o || o.stock_restored > 0) return;
  db().run("UPDATE listings SET quantity = quantity + ?, updated_at = ? WHERE id = ? AND kind = 'PRODUCT'", o.quantity, nowIso(), o.listing_id);
  logOrderEvent({ orderId, type: 'STOCK_RESTORED', actor: 'SYSTEM', message: `Stock restitué (${o.quantity}).` });
}
