/**
 * Supervision des transactions et des séquestres (lecture seule).
 *
 * Volontairement AUCUNE route d'action financière : l'administration observe,
 * rapproche et alerte ; les fonds ne bougent que par les règles du contrat.
 * Montants : chaînes d'unités de base (BigInt), jamais de flottants.
 */
import { Router } from 'express';
import { z } from 'zod';
import { PAYMENT_ASSETS } from '@kolis/shared';
import { db } from '../../db/database.ts';
import { notFound } from '../../lib/errors.ts';
import { pageSchema, validate } from '../../http/core.ts';
import { currentAdmin, logAdminAction, requireAdmin } from '../admin/adminSession.ts';
import { explorerTxLink, getNetwork } from '../../chains/registry.ts';
import type { OrderRow, TransactionRow } from '../orders/routes.ts';

export const router = Router();

router.get('/', requireAdmin(['transactions.view', 'support.view']), (req, res) => {
  const q = validate(
    pageSchema.extend({
      search: z.string().trim().max(100).optional(),
      orderStatus: z.string().max(40).optional(),
      escrowStatus: z.string().max(40).optional(),
      paymentStatus: z.string().max(40).optional(),
      asset: z.enum(PAYMENT_ASSETS).optional(),
      network: z.string().max(40).optional()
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
  eq('o.status', q.orderStatus);
  eq('t.escrow_status', q.escrowStatus);
  eq('t.payment_status', q.paymentStatus);
  eq('t.asset', q.asset);
  eq('t.network_id', q.network);
  if (q.search) {
    where.push('(o.reference = ? OR t.reference = ? OR t.funding_tx_hash = ? OR t.settlement_tx_hash = ? OR t.onchain_ref = ? OR t.buyer_address = ? OR t.seller_address = ?)');
    const s = q.search.trim();
    params.push(s, s, s.toLowerCase(), s.toLowerCase(), s.toLowerCase(), s, s);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const from = 'FROM transactions t JOIN orders o ON o.id = t.order_id';
  const total = db().one<{ n: number }>(`SELECT COUNT(*) AS n ${from} ${w}`, ...params)!.n;
  const rows = db().all<TransactionRow & { order_reference: string; order_status: string; total_usd_cents: number; buyer_id: string; seller_id: string; is_demo: number }>(
    `SELECT t.*, o.reference AS order_reference, o.status AS order_status, o.total_usd_cents, o.buyer_id, o.seller_id, o.is_demo ${from} ${w} ORDER BY t.updated_at DESC LIMIT ? OFFSET ?`,
    ...params,
    q.pageSize,
    (q.page - 1) * q.pageSize
  );
  res.json({
    total,
    page: q.page,
    pageSize: q.pageSize,
    items: rows.map((t) => ({
      orderId: t.order_id,
      orderReference: t.order_reference,
      transactionReference: t.reference,
      orderStatus: t.order_status,
      paymentStatus: t.payment_status,
      escrowStatus: t.escrow_status,
      asset: t.asset,
      network: t.network_id,
      totalUsdCents: t.total_usd_cents,
      totalBaseUnits: t.total_base_units,
      decimals: t.decimals,
      fundingTx: t.funding_tx_hash ? { hash: t.funding_tx_hash, url: explorerTxLink(t.network_id, t.funding_tx_hash) } : null,
      isDemo: t.is_demo === 1,
      updatedAt: t.updated_at
    }))
  });
});

/** Totaux bloqués par actif et réseau (FUNDED + DISPUTED), additionnés en BigInt. */
router.get('/escrows/summary', requireAdmin('transactions.view'), (_req, res) => {
  const rows = db().all<{ network_id: string; asset: string; escrow_status: string; total_base_units: string; decimals: number }>(
    "SELECT network_id, asset, escrow_status, total_base_units, decimals FROM transactions WHERE escrow_status IN ('FUNDED','DISPUTED') AND total_base_units IS NOT NULL"
  );
  const acc = new Map<string, { network: string; asset: string; decimals: number; funded: bigint; disputed: bigint; count: number }>();
  for (const r of rows) {
    const k = `${r.network_id}|${r.asset}`;
    const e = acc.get(k) ?? { network: r.network_id, asset: r.asset, decimals: r.decimals, funded: 0n, disputed: 0n, count: 0 };
    if (r.escrow_status === 'FUNDED') e.funded += BigInt(r.total_base_units);
    else e.disputed += BigInt(r.total_base_units);
    e.count++;
    acc.set(k, e);
  }
  const anomalies = db().one<{ n: number }>("SELECT COUNT(*) AS n FROM transaction_events WHERE type IN ('CHAIN_STATE_MISMATCH','PAYMENT_INVALID','LATE_PAYMENT')")!.n;
  const unprocessed = db().one<{ n: number }>('SELECT COUNT(*) AS n FROM escrow_events WHERE processed_at IS NULL')!.n;
  res.json({
    items: [...acc.values()].map((e) => ({
      network: e.network,
      networkLabel: getNetwork(e.network)?.label ?? e.network,
      isTestnet: getNetwork(e.network)?.isTestnet ?? true,
      asset: e.asset,
      decimals: e.decimals,
      escrowCount: e.count,
      fundedBaseUnits: e.funded.toString(),
      disputedBaseUnits: e.disputed.toString()
    })),
    anomalies,
    unprocessedChainEvents: unprocessed,
    notice: 'Montants lus depuis les événements vérifiés du contrat. Les fonds sont détenus par les contrats de séquestre, jamais par KOLIS.'
  });
});

router.get('/:orderId', requireAdmin(['transactions.view', 'support.view']), (req, res) => {
  const a = currentAdmin(req);
  const id = String(req.params.orderId);
  const o = db().one<OrderRow>('SELECT * FROM orders WHERE id = ? OR reference = ?', id, id);
  if (!o) throw notFound('Commande introuvable.');
  const t = db().one<TransactionRow>('SELECT * FROM transactions WHERE order_id = ?', o.id)!;
  const link = (h: string | null) => (h ? { hash: h, url: explorerTxLink(t.network_id, h) } : null);
  const name = (uid: string) => db().one<{ display_name: string }>('SELECT display_name FROM user_profiles WHERE user_id = ?', uid)?.display_name ?? 'Utilisateur';
  const events = db().all<{ type: string; from_status: string | null; to_status: string | null; actor_type: string; message: string; data: string; created_at: string }>(
    'SELECT type, from_status, to_status, actor_type, message, data, created_at FROM transaction_events WHERE order_id = ? ORDER BY created_at, rowid',
    o.id
  );
  const chainEvents = t.onchain_ref
    ? db().all<{ event_name: string; tx_hash: string; log_index: number; block_number: number; processed_at: string | null; process_error: string | null; data: string }>(
        'SELECT event_name, tx_hash, log_index, block_number, processed_at, process_error, data FROM escrow_events WHERE onchain_ref = ? ORDER BY block_number, log_index',
        t.onchain_ref
      )
    : [];
  const payments = db().all<{ tx_hash: string; from_address: string; token_address: string; amount_base_units: string; status: string; invalid_reason: string | null; confirmed_at: string | null }>(
    'SELECT tx_hash, from_address, token_address, amount_base_units, status, invalid_reason, confirmed_at FROM blockchain_payments WHERE transaction_id = ?',
    t.id
  );
  const fee = db().one<{ amount_usd_cents: number; amount_base_units: string | null; status: string }>('SELECT amount_usd_cents, amount_base_units, status FROM fees WHERE order_id = ?', o.id);
  const refunds = db().all<{ amount_base_units: string; asset: string; reason: string; status: string; tx_hash: string | null; created_at: string }>('SELECT * FROM refunds WHERE order_id = ?', o.id);
  const delivery = db().one<{ carrier: string | null; tracking_number: string | null; shipped_at: string | null; delivered_at: string | null }>('SELECT * FROM deliveries WHERE order_id = ?', o.id);
  const dispute = db().one<{ id: string; status: string }>('SELECT id, status FROM disputes WHERE order_id = ? ORDER BY created_at DESC LIMIT 1', o.id);
  const n = t.network_id ? getNetwork(t.network_id) : undefined;
  logAdminAction(req, { adminId: a.id, email: a.row.email, action: 'TRANSACTION_VIEWED', resource: `order:${o.id}`, success: true });
  res.json({
    order: {
      id: o.id,
      reference: o.reference,
      status: o.status,
      deliveryStatus: o.delivery_status,
      listing: JSON.parse(o.listing_snapshot) as unknown,
      quantity: o.quantity,
      unitPriceXof: o.unit_price_xof,
      subtotalUsdCents: o.subtotal_usd_cents,
      feeUsdCents: o.fee_usd_cents,
      totalUsdCents: o.total_usd_cents,
      buyer: { id: o.buyer_id, displayName: name(o.buyer_id) },
      seller: { id: o.seller_id, displayName: name(o.seller_id) },
      isDemo: o.is_demo === 1,
      createdAt: o.created_at,
      completedAt: o.completed_at
    },
    transaction: {
      reference: t.reference,
      asset: t.asset,
      network: t.network_id,
      networkLabel: n?.label ?? null,
      isTestnet: n?.isTestnet ?? true,
      escrowAddress: n?.escrowAddress ?? null,
      onchainRef: t.onchain_ref,
      decimals: t.decimals,
      amountBaseUnits: t.amount_base_units,
      feeBaseUnits: t.fee_base_units,
      totalBaseUnits: t.total_base_units,
      buyerAddress: t.buyer_address,
      sellerAddress: t.seller_address,
      authorizationExpiresAt: t.authorization_expires_at,
      releaseAfter: t.release_after,
      paymentStatus: t.payment_status,
      escrowStatus: t.escrow_status,
      fundingTx: link(t.funding_tx_hash),
      settlementTx: link(t.settlement_tx_hash)
    },
    events: events.map((e) => ({ type: e.type, from: e.from_status, to: e.to_status, actor: e.actor_type, message: e.message, data: JSON.parse(e.data) as unknown, createdAt: e.created_at })),
    chainEvents: chainEvents.map((e) => ({ event: e.event_name, tx: link(e.tx_hash), logIndex: e.log_index, block: e.block_number, processedAt: e.processed_at, error: e.process_error, args: JSON.parse(e.data) as unknown })),
    payments: payments.map((p) => ({ tx: link(p.tx_hash), from: p.from_address, token: p.token_address, amountBaseUnits: p.amount_base_units, status: p.status, invalidReason: p.invalid_reason, confirmedAt: p.confirmed_at })),
    fee: fee ? { amountUsdCents: fee.amount_usd_cents, amountBaseUnits: fee.amount_base_units, status: fee.status } : null,
    refunds: refunds.map((r) => ({ amountBaseUnits: r.amount_base_units, asset: r.asset, reason: r.reason, status: r.status, tx: link(r.tx_hash), createdAt: r.created_at })),
    delivery: delivery ? { carrier: delivery.carrier, trackingNumber: delivery.tracking_number, shippedAt: delivery.shipped_at, deliveredAt: delivery.delivered_at } : null,
    dispute: dispute ? { id: dispute.id, status: dispute.status } : null
  });
});
