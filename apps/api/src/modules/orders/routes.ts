/**
 * Commandes et transactions (KOLIS-BF).
 *
 * Toute décision est prise ICI, côté serveur : prix et frais recalculés depuis
 * l'annonce, acteur vérifié à chaque action, transitions validées par la machine
 * à états, statuts financiers modifiés UNIQUEMENT par des événements blockchain
 * vérifiés (settlement.ts). Le frontend ne fait que demander et afficher.
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { keccak256, toHex } from 'viem';
import {
  HISTORY_FILTERS,
  PAYMENT_ASSETS,
  PAYMENT_ASSET_INFO,
  type HistoryFilter,
  type OrderStatus,
  type PaymentAsset
} from '@kolis/shared';
import { addHours, db, newId, nowIso, type Param } from '../../db/database.ts';
import { getSetting } from '../../db/seed.ts';
import { randomToken } from '../../lib/crypto.ts';
import { badRequest, conflict, forbidden, notFound, unavailable } from '../../lib/errors.ts';
import { audit } from '../../lib/audit.ts';
import { hit } from '../../lib/rateLimit.ts';
import { notify } from '../../lib/events.ts';
import { clientIp, pageSchema, validate } from '../../http/core.ts';
import { config } from '../../config.ts';
import { assetAvailability, explorerTxLink, getNetwork, networkForAsset, normalizeAddress, sameAddress } from '../../chains/registry.ts';
import { abiAddress, signOrderAuthorization } from '../../chains/authorization.ts';
import { checkEscrowTx } from '../../chains/escrowGateway.ts';
import { assertKycApproved, assertNotRestricted, currentUser, requireUser } from '../auth/userSession.ts';
import { activeReceivingAddress } from '../wallets/routes.ts';
import { centsToBaseUnits, feeForSubtotal } from './pricing.ts';
import { logOrderEvent, transition } from './stateMachine.ts';
import { ingestEscrowLogs, restoreStock } from './settlement.ts';

export const router = Router();
router.use(requireUser);

export interface OrderRow {
  id: string;
  reference: string;
  buyer_id: string;
  seller_id: string;
  listing_id: string;
  listing_snapshot: string;
  quantity: number;
  unit_price_xof: number;
  unit_price_usd_cents: number;
  subtotal_usd_cents: number;
  fee_usd_cents: number;
  total_usd_cents: number;
  status: OrderStatus;
  delivery_status: string;
  shipping_address: string | null;
  buyer_note: string | null;
  cancel_reason: string | null;
  is_demo: number;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface TransactionRow {
  id: string;
  order_id: string;
  reference: string;
  asset: PaymentAsset | null;
  network_id: string | null;
  onchain_ref: string | null;
  decimals: number | null;
  amount_base_units: string | null;
  fee_base_units: string | null;
  total_base_units: string | null;
  seller_amount_base_units: string | null;
  buyer_address: string | null;
  seller_address: string | null;
  authorization_signature: string | null;
  authorization_expires_at: string | null;
  release_after: string | null;
  payment_status: string;
  escrow_status: string;
  funding_tx_hash: string | null;
  settlement_tx_hash: string | null;
  created_at: string;
  updated_at: string;
}

function generateReference(): string {
  const year = new Date().getUTCFullYear();
  for (;;) {
    const ref = `KB-${year}-${randomToken(6).replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase()}`;
    if (ref.length === 14 && !db().one('SELECT 1 FROM orders WHERE reference = ?', ref)) return ref;
  }
}

function roleOf(o: OrderRow, userId: string): 'BUYER' | 'SELLER' {
  if (o.buyer_id === userId) return 'BUYER';
  if (o.seller_id === userId) return 'SELLER';
  throw notFound('Commande introuvable.');
}

export function loadOrderFor(req: Request, id = String(req.params.id)): { o: OrderRow; role: 'BUYER' | 'SELLER' } {
  const u = currentUser(req);
  const o = db().one<OrderRow>('SELECT * FROM orders WHERE id = ? OR reference = ?', id, id);
  if (!o) throw notFound('Commande introuvable.');
  return { o, role: roleOf(o, u.id) };
}

function displayName(userId: string): string {
  return db().one<{ display_name: string }>('SELECT display_name FROM user_profiles WHERE user_id = ?', userId)?.display_name ?? 'Utilisateur';
}

/* ------------------------------------------------------------------ Création */

const createSchema = z.object({
  listingId: z.string().min(1),
  quantity: z.number().int().min(1).max(1000).default(1),
  shippingAddress: z.string().trim().min(5).max(500).optional(),
  buyerNote: z.string().trim().max(1000).optional()
});

router.post('/', (req, res) => {
  const u = currentUser(req);
  hit(`order-create:${u.id}`, 30, 3_600_000);
  assertNotRestricted(u);
  assertKycApproved(u);
  const input = validate(createSchema, req.body);
  const l = db().one<{ id: string; seller_id: string; title: string; description: string; kind: string; price_xof: number; price_usd_cents: number; quantity: number; status: string; city: string; country_code: string; category_id: string }>(
    'SELECT * FROM listings WHERE id = ?',
    input.listingId
  );
  if (!l || l.status !== 'ACTIVE') throw notFound('Annonce introuvable ou indisponible.');
  if (l.seller_id === u.id) throw badRequest('OWN_LISTING', 'Vous ne pouvez pas acheter votre propre annonce.');
  const seller = db().one<{ kyc_status: string; account_status: string }>('SELECT kyc_status, account_status FROM users WHERE id = ?', l.seller_id)!;
  if (seller.kyc_status !== 'APPROVED' || seller.account_status !== 'ACTIVE') throw conflict('SELLER_UNAVAILABLE', 'Ce vendeur ne peut pas recevoir de commande actuellement.');
  if (l.kind === 'PRODUCT' && l.quantity < input.quantity) throw conflict('OUT_OF_STOCK', `Stock insuffisant (disponible : ${l.quantity}).`);
  if (l.kind === 'PRODUCT' && !input.shippingAddress) throw badRequest('SHIPPING_REQUIRED', 'Indiquez une adresse ou un point de livraison.');
  const subtotalXof = l.price_xof * input.quantity;
  const minXof = getSetting<number>('pricing.minOrderXof');
  if (subtotalXof < minXof) throw badRequest('ORDER_TOO_SMALL', `Le montant minimum d'une commande est de ${minXof} FCFA.`);
  const subtotal = l.price_usd_cents * input.quantity;
  const fee = feeForSubtotal(subtotal);
  const id = newId();
  const now = nowIso();
  const reference = generateReference();
  const snapshot = { title: l.title, description: l.description.slice(0, 2000), kind: l.kind, priceXof: l.price_xof, priceUsdCents: l.price_usd_cents, city: l.city, countryCode: l.country_code, categoryId: l.category_id, capturedAt: now };
  db().tx(() => {
    if (l.kind === 'PRODUCT') {
      const r = db().run('UPDATE listings SET quantity = quantity - ?, updated_at = ? WHERE id = ? AND quantity >= ?', input.quantity, now, l.id, input.quantity);
      if (!r.changes) throw conflict('OUT_OF_STOCK', 'Stock insuffisant.');
    }
    db().insert('orders', {
      id,
      reference,
      buyer_id: u.id,
      seller_id: l.seller_id,
      listing_id: l.id,
      listing_snapshot: JSON.stringify(snapshot),
      quantity: input.quantity,
      unit_price_xof: l.price_xof,
      unit_price_usd_cents: l.price_usd_cents,
      subtotal_usd_cents: subtotal,
      fee_usd_cents: fee,
      total_usd_cents: subtotal + fee,
      status: 'CREATED',
      shipping_address: input.shippingAddress ?? null,
      buyer_note: input.buyerNote ?? null,
      created_at: now,
      updated_at: now
    });
    db().insert('transactions', { id: newId(), order_id: id, reference: `TX-${reference}`, payment_method: 'CRYPTO_ESCROW', created_at: now, updated_at: now });
    db().insert('fees', { id: newId(), order_id: id, amount_usd_cents: fee, status: 'PENDING', updated_at: now });
    db().insert('deliveries', { id: newId(), order_id: id, updated_at: now });
    db().insert('conversations', { id: newId(), order_id: id, created_at: now });
    logOrderEvent({ orderId: id, type: 'ORDER_CREATED', to: 'CREATED', actor: 'BUYER', actorId: u.id, message: `Commande créée (${input.quantity} × ${l.title}).`, data: { subtotalUsdCents: subtotal, feeUsdCents: fee } });
    audit({ actorType: 'USER', actorId: u.id, action: 'ORDER_CREATED', resourceType: 'ORDER', resourceId: id, newValue: { reference, listingId: l.id, quantity: input.quantity, totalUsdCents: subtotal + fee }, ip: clientIp(req) });
    notify({ recipientType: 'USER', recipientId: l.seller_id, type: 'ORDER_CREATED', title: 'Nouvelle commande', body: `${reference} — ${l.title} (${input.quantity}). En attente du paiement de l'acheteur.`, link: `/app/orders/${id}` });
  });
  res.status(201).json({ order: orderDetail(id, u.id) });
});

/* ------------------------------------------------------------------ Paiement */

router.get('/payment-assets/available', (_req, res) => {
  res.json({
    assets: assetAvailability().map((a) => ({ ...a, label: PAYMENT_ASSET_INFO[a.asset].label, warning: PAYMENT_ASSET_INFO[a.asset].warning, family: PAYMENT_ASSET_INFO[a.asset].family }))
  });
});

const paymentSchema = z.object({ asset: z.enum(PAYMENT_ASSETS), buyerAddress: z.string().trim().min(20).max(64) });

/**
 * Prépare le paiement : vérifie le wallet de l'acheteur (connexion prouvée par
 * signature), l'adresse de réception ACTIVE du vendeur, calcule les montants en
 * unités de base et signe l'autorisation de dépôt. Rien n'est débité ici : seul
 * l'acheteur peut signer, depuis son wallet, l'approbation EXACTE puis le dépôt.
 */
router.post('/:id/payment', async (req, res) => {
  const u = currentUser(req);
  assertNotRestricted(u);
  const { o, role } = loadOrderFor(req);
  if (role !== 'BUYER') throw forbidden('Seul l\'acheteur peut payer cette commande.');
  if (!['CREATED', 'AWAITING_PAYMENT'].includes(o.status)) throw conflict('INVALID_TRANSITION', 'Cette commande ne peut plus être payée.');
  const input = validate(paymentSchema, req.body);
  const info = PAYMENT_ASSET_INFO[input.asset];
  const n = networkForAsset(input.asset);
  if (!n) throw unavailable('ASSET_UNAVAILABLE', `${info.label} n'est pas disponible sur ce serveur (contrat de séquestre de test non configuré).`);
  let buyerAddress: string;
  try {
    buyerAddress = normalizeAddress(n.family, input.buyerAddress);
  } catch {
    throw badRequest('INVALID_ADDRESS', `Adresse ${info.networkLabel} invalide.`);
  }
  const conn = db().one('SELECT 1 FROM wallet_connections WHERE user_id = ? AND family = ? AND address = ? AND revoked_at IS NULL', u.id, n.family, buyerAddress);
  if (!conn) throw forbidden(`Connectez et vérifiez d'abord ce wallet ${info.networkLabel}.`, 'WALLET_NOT_VERIFIED');
  const receiving = activeReceivingAddress(o.seller_id, n.family);
  if (!receiving) throw conflict('SELLER_NO_ADDRESS', `Le vendeur n'a pas encore d'adresse de réception ${info.networkLabel} active. Choisissez un autre réseau ou contactez-le.`);
  if (sameAddress(n.family, receiving.address, buyerAddress)) throw badRequest('SAME_ADDRESS', 'L\'adresse de paiement ne peut pas être celle du vendeur.');

  const tx = db().one<TransactionRow>('SELECT * FROM transactions WHERE order_id = ?', o.id)!;
  const now = nowIso();
  if (tx.authorization_expires_at && tx.authorization_expires_at > now && tx.payment_status !== 'FAILED') {
    // Une autorisation valide existe déjà : elle est renvoyée telle quelle (une seule à la fois).
    if (tx.asset !== input.asset || !sameAddress(n.family, tx.buyer_address, buyerAddress)) {
      throw conflict('AUTHORIZATION_ACTIVE', `Un paiement en ${PAYMENT_ASSET_INFO[tx.asset!].label} est déjà préparé jusqu'au ${tx.authorization_expires_at}.`);
    }
    res.json({ payment: paymentPayload(o, tx) });
    return;
  }
  const token = n.tokens[input.asset]!;
  const amount = centsToBaseUnits(o.subtotal_usd_cents, token.decimals);
  const fee = centsToBaseUnits(o.fee_usd_cents, token.decimals);
  const expiresAt = addHours(config.paymentWindowHours);
  const expirySeconds = BigInt(Math.floor(Date.parse(expiresAt) / 1000));
  // Référence en chaîne UNIQUE et définitive pour la commande : un seul dépôt possible.
  const onchainRef = tx.onchain_ref ?? keccak256(toHex(`kolis:${o.id}`)).toLowerCase();
  const protectionSeconds = BigInt(config.protectionWindowHours * 3600);
  const signature = await signOrderAuthorization(n, {
    orderRef: onchainRef as `0x${string}`,
    buyer: buyerAddress,
    seller: receiving.address,
    token: token.address,
    amount,
    fee,
    protectionSeconds,
    expiry: expirySeconds
  });
  const tokenRow = db().one<{ id: string }>('SELECT id FROM token_contracts WHERE network_id = ? AND asset = ?', n.id, input.asset)!;
  const escrowRow = db().one<{ id: string }>('SELECT id FROM escrow_contracts WHERE network_id = ? AND address = ?', n.id, n.escrowAddress)!;
  db().tx(() => {
    db().update(
      'transactions',
      {
        asset: input.asset,
        network_id: n.id,
        token_contract_id: tokenRow.id,
        escrow_contract_id: escrowRow.id,
        onchain_ref: onchainRef,
        decimals: token.decimals,
        amount_base_units: amount.toString(),
        fee_base_units: fee.toString(),
        total_base_units: (amount + fee).toString(),
        buyer_address: buyerAddress,
        seller_address: receiving.address,
        seller_wallet_address_id: receiving.id,
        authorization_signature: signature,
        authorization_expires_at: expiresAt,
        payment_status: 'PENDING',
        updated_at: now
      },
      'id = ?',
      tx.id
    );
    db().run('UPDATE fees SET asset = ?, amount_base_units = ?, updated_at = ? WHERE order_id = ?', input.asset, fee.toString(), now, o.id);
    if (o.status === 'CREATED') transition({ orderId: o.id, to: 'AWAITING_PAYMENT', actor: 'BUYER', actorId: u.id, message: `Paiement préparé en ${info.label}.`, data: { asset: input.asset, network: n.id } });
    else logOrderEvent({ orderId: o.id, type: 'PAYMENT_REISSUED', actor: 'BUYER', actorId: u.id, message: `Nouvelle autorisation de paiement en ${info.label}.` });
    audit({ actorType: 'USER', actorId: u.id, action: 'PAYMENT_AUTHORIZED', resourceType: 'ORDER', resourceId: o.id, newValue: { asset: input.asset, network: n.id, buyerAddress, sellerAddress: receiving.address, amount: amount.toString(), fee: fee.toString() }, ip: clientIp(req) });
  });
  const updated = db().one<TransactionRow>('SELECT * FROM transactions WHERE id = ?', tx.id)!;
  res.status(201).json({ payment: paymentPayload(o, updated) });
});

function paymentPayload(o: OrderRow, tx: TransactionRow) {
  const n = getNetwork(tx.network_id!)!;
  const info = PAYMENT_ASSET_INFO[tx.asset!];
  const token = n.tokens[tx.asset!]!;
  return {
    orderId: o.id,
    asset: tx.asset,
    label: info.label,
    warning: info.warning,
    family: n.family,
    networkId: n.id,
    networkLabel: n.label,
    chainId: n.chainId.toString(),
    isTestnet: true,
    isTestToken: token.isTestToken,
    escrowAddress: n.escrowAddress,
    tokenAddress: token.address,
    decimals: token.decimals,
    amount: tx.amount_base_units,
    fee: tx.fee_base_units,
    /** Montant EXACT à approuver (jamais d'approbation illimitée). */
    approveAmount: tx.total_base_units,
    totalUsdCents: o.total_usd_cents,
    orderRef: tx.onchain_ref,
    buyerAddress: tx.buyer_address,
    sellerAddress: tx.seller_address,
    protectionSeconds: String(config.protectionWindowHours * 3600),
    expiry: String(Math.floor(Date.parse(tx.authorization_expires_at!) / 1000)),
    expiresAt: tx.authorization_expires_at,
    signature: tx.authorization_signature,
    /** Arguments du dépôt, adresses au format ABI (20 octets) pour les deux familles. */
    depositArgs: {
      orderRef: tx.onchain_ref,
      buyer: abiAddress(n, tx.buyer_address!),
      seller: abiAddress(n, tx.seller_address!),
      token: abiAddress(n, token.address),
      amount: tx.amount_base_units,
      fee: tx.fee_base_units,
      protectionSeconds: String(config.protectionWindowHours * 3600),
      expiry: String(Math.floor(Date.parse(tx.authorization_expires_at!) / 1000))
    }
  };
}

router.get('/:id/payment', (req, res) => {
  const { o, role } = loadOrderFor(req);
  if (role !== 'BUYER') throw forbidden('Réservé à l\'acheteur.');
  const tx = db().one<TransactionRow>('SELECT * FROM transactions WHERE order_id = ?', o.id)!;
  if (!tx.network_id || !tx.authorization_signature) throw notFound('Aucun paiement préparé.');
  res.json({ payment: paymentPayload(o, tx) });
});

/**
 * Le frontend signale une transaction envoyée (dépôt, confirmation, litige,
 * remboursement, appel). Le backend la VÉRIFIE lui-même sur la chaîne ; rien
 * n'est cru sur parole. Sans confirmation suffisante, l'indexeur prendra le relais.
 */
export type TxSyncResult =
  | { status: 'REVERTED' }
  | { status: 'PENDING'; confirmations: number; required: number }
  | { status: 'CONFIRMED'; newEvents: number };

/**
 * Vérifie en chaîne une transaction concernant le séquestre d'une commande et
 * applique ses événements (idempotent). Utilisé par les parties (KOLIS-BF) et par
 * l'administration (synchronisation des signatures d'arbitres). Le hash fourni
 * n'est qu'un indice : seuls les journaux du contrat, confirmés, font foi.
 */
export async function syncOrderTx(o: OrderRow, txHash: string): Promise<TxSyncResult> {
  const tx = db().one<TransactionRow>('SELECT * FROM transactions WHERE order_id = ?', o.id)!;
  if (!tx.network_id) throw conflict('NO_PAYMENT', 'Aucun paiement préparé pour cette commande.');
  const n = getNetwork(tx.network_id);
  if (!n) throw unavailable('NETWORK_UNAVAILABLE', 'Réseau indisponible sur ce serveur.');
  let check;
  try {
    check = await checkEscrowTx(n, txHash);
  } catch (e) {
    throw badRequest('INVALID_TX', (e as Error).message);
  }
  if (check.status === 'reverted') {
    logOrderEvent({ orderId: o.id, type: 'TX_REVERTED', actor: 'SYSTEM', message: 'Transaction annulée par le réseau (aucun fonds déplacé).', data: { txHash } });
    return { status: 'REVERTED' };
  }
  const relevant = check.logs.filter((l) => String(l.args.orderRef ?? '').toLowerCase() === tx.onchain_ref);
  if (check.status === 'pending' || check.confirmations < n.confirmations) {
    if (relevant.some((l) => l.eventName === 'Deposited') && o.status === 'AWAITING_PAYMENT') {
      db().tx(() => {
        db().run("UPDATE transactions SET payment_status = 'DETECTED', funding_tx_hash = ?, updated_at = ? WHERE id = ?", txHash, nowIso(), tx.id);
        transition({ orderId: o.id, to: 'PAYMENT_DETECTED', actor: 'CHAIN', message: `Paiement détecté, en attente de ${n.confirmations} confirmation(s).`, data: { txHash } });
      });
    }
    return { status: 'PENDING', confirmations: check.confirmations, required: n.confirmations };
  }
  if (!relevant.length) throw badRequest('TX_NOT_RELATED', 'Cette transaction ne concerne pas le séquestre de cette commande.');
  return { status: 'CONFIRMED', newEvents: ingestEscrowLogs(n, relevant) };
}

router.post('/:id/tx', async (req, res) => {
  const u = currentUser(req);
  hit(`order-tx:${u.id}`, 60, 3_600_000);
  const { o } = loadOrderFor(req);
  const { txHash } = validate(z.object({ txHash: z.string().trim().min(64).max(80) }), req.body);
  const r = await syncOrderTx(o, txHash);
  res.json({ ...r, order: orderDetail(o.id, u.id) });
});

/* --------------------------------------------------------- Actions métier */

router.post('/:id/cancel', (req, res) => {
  const u = currentUser(req);
  const { o, role } = loadOrderFor(req);
  const { reason } = validate(z.object({ reason: z.string().trim().min(3).max(500) }), req.body);
  const tx = db().one<TransactionRow>('SELECT * FROM transactions WHERE order_id = ?', o.id)!;
  if (tx.escrow_status !== 'NONE' || tx.payment_status === 'DETECTED') throw conflict('ALREADY_PAID', 'Paiement déjà effectué : utilisez le remboursement ou le litige.');
  db().tx(() => {
    transition({ orderId: o.id, to: 'CANCELLED', actor: role, actorId: u.id, message: `Commande annulée par ${role === 'BUYER' ? 'l\'acheteur' : 'le vendeur'} : ${reason}`, extra: { cancel_reason: reason } });
    restoreStock(o.id);
    audit({ actorType: 'USER', actorId: u.id, action: 'ORDER_CANCELLED', resourceType: 'ORDER', resourceId: o.id, justification: reason, ip: clientIp(req) });
    notify({ recipientType: 'USER', recipientId: role === 'BUYER' ? o.seller_id : o.buyer_id, type: 'ORDER_CANCELLED', title: 'Commande annulée', body: `${o.reference} — ${reason}`, link: `/app/orders/${o.id}` });
  });
  res.json({ order: orderDetail(o.id, u.id) });
});

const deliverySchema = z.object({
  status: z.enum(['PREPARING', 'SHIPPED', 'IN_DELIVERY', 'DELIVERED']),
  carrier: z.string().trim().max(80).optional(),
  trackingNumber: z.string().trim().max(80).optional(),
  note: z.string().trim().max(500).optional()
});

const DELIVERY_MAP: Record<string, { order: OrderStatus; delivery: string; column: string | null; label: string }> = {
  PREPARING: { order: 'PREPARING', delivery: 'PREPARING', column: null, label: 'Commande en préparation.' },
  SHIPPED: { order: 'SHIPPED', delivery: 'SHIPPED', column: 'shipped_at', label: 'Commande expédiée.' },
  IN_DELIVERY: { order: 'IN_DELIVERY', delivery: 'IN_TRANSIT', column: 'in_transit_at', label: 'Commande en cours de livraison.' },
  DELIVERED: { order: 'AWAITING_CONFIRMATION', delivery: 'DELIVERED', column: 'delivered_at', label: 'Livraison déclarée : en attente de la confirmation de l\'acheteur.' }
};

router.post('/:id/delivery', (req, res) => {
  const u = currentUser(req);
  const { o, role } = loadOrderFor(req);
  const input = validate(deliverySchema, req.body);
  const step = DELIVERY_MAP[input.status]!;
  // L'acheteur peut seulement déclarer la réception physique (pas les étapes du vendeur).
  if (role === 'BUYER' && input.status !== 'DELIVERED') throw forbidden('Seul le vendeur met à jour l\'expédition.');
  if (input.status === 'SHIPPED' && o.status === 'FUNDS_SECURED' && !input.trackingNumber && !input.note) {
    throw badRequest('TRACKING_REQUIRED', 'Indiquez un numéro de suivi ou les modalités de remise.');
  }
  const now = nowIso();
  db().tx(() => {
    transition({ orderId: o.id, to: step.order, actor: role, actorId: u.id, message: step.label, extra: { delivery_status: step.delivery }, data: { carrier: input.carrier, trackingNumber: input.trackingNumber } });
    const patch: Record<string, Param> = { updated_at: now };
    if (step.column) patch[step.column] = now;
    if (input.carrier) patch.carrier = input.carrier;
    if (input.trackingNumber) patch.tracking_number = input.trackingNumber;
    if (input.note) patch.delivery_note = input.note;
    db().update('deliveries', patch, 'order_id = ?', o.id);
    notify({ recipientType: 'USER', recipientId: role === 'BUYER' ? o.seller_id : o.buyer_id, type: `DELIVERY_${input.status}`, title: 'Suivi de livraison', body: `${o.reference} — ${step.label}`, link: `/app/orders/${o.id}` });
  });
  res.json({ order: orderDetail(o.id, u.id) });
});

/* ------------------------------------------------------------------ Lecture */

function chainActions(o: OrderRow, tx: TransactionRow, role: 'BUYER' | 'SELLER', hasDispute: boolean) {
  const actions: string[] = [];
  const funded = tx.escrow_status === 'FUNDED';
  const disputed = tx.escrow_status === 'DISPUTED';
  const protectionOver = tx.release_after ? tx.release_after <= nowIso() : false;
  if (role === 'BUYER') {
    if (['CREATED', 'AWAITING_PAYMENT'].includes(o.status)) actions.push('PAY', 'CANCEL');
    if (funded) actions.push('CONFIRM_RECEIPT');
    if (funded && !protectionOver) actions.push('OPEN_DISPUTE');
    if (o.status === 'SHIPPED' || o.status === 'IN_DELIVERY') actions.push('DECLARE_DELIVERED');
  } else {
    if (['CREATED', 'AWAITING_PAYMENT'].includes(o.status)) actions.push('CANCEL');
    if (o.status === 'FUNDS_SECURED') actions.push('MARK_PREPARING', 'MARK_SHIPPED');
    if (o.status === 'PREPARING') actions.push('MARK_SHIPPED');
    if (o.status === 'SHIPPED') actions.push('MARK_IN_DELIVERY', 'MARK_DELIVERED');
    if (o.status === 'IN_DELIVERY') actions.push('MARK_DELIVERED');
    if (funded || disputed) actions.push('REFUND');
    if (funded) actions.push('OPEN_DISPUTE');
  }
  if (funded && protectionOver) actions.push('RELEASE_AFTER_TIMEOUT');
  if (disputed || hasDispute) actions.push('ADD_EVIDENCE');
  return actions;
}

export function orderDetail(orderId: string, viewerId: string) {
  const o = db().one<OrderRow>('SELECT * FROM orders WHERE id = ?', orderId)!;
  const role = roleOf(o, viewerId);
  const tx = db().one<TransactionRow>('SELECT * FROM transactions WHERE order_id = ?', o.id)!;
  const delivery = db().one<Record<string, unknown>>('SELECT carrier, tracking_number, shipped_at, in_transit_at, delivered_at, delivery_note FROM deliveries WHERE order_id = ?', o.id);
  const events = db().all<Record<string, unknown>>('SELECT type, from_status, to_status, actor_type, message, data, created_at FROM transaction_events WHERE order_id = ? ORDER BY created_at, rowid', o.id);
  const dispute = db().one<{ id: string; status: string; reason: string; onchain_opened: number }>('SELECT id, status, reason, onchain_opened FROM disputes WHERE order_id = ? ORDER BY created_at DESC LIMIT 1', o.id);
  const conv = db().one<{ id: string }>('SELECT id FROM conversations WHERE order_id = ?', o.id);
  const unread = conv
    ? db().one<{ n: number }>(
        `SELECT COUNT(*) n FROM messages m WHERE m.conversation_id = ? AND (m.sender_id IS NULL OR m.sender_id <> ?)
           AND m.created_at > COALESCE((SELECT last_read_at FROM message_reads WHERE conversation_id = ? AND user_id = ?), '')`,
        conv.id,
        viewerId,
        conv.id,
        viewerId
      )!.n
    : 0;
  return {
    id: o.id,
    reference: o.reference,
    role,
    listingId: o.listing_id,
    listing: JSON.parse(o.listing_snapshot),
    quantity: o.quantity,
    unitPriceXof: o.unit_price_xof,
    unitPriceUsdCents: o.unit_price_usd_cents,
    subtotalUsdCents: o.subtotal_usd_cents,
    feeUsdCents: o.fee_usd_cents,
    totalUsdCents: o.total_usd_cents,
    status: o.status,
    deliveryStatus: o.delivery_status,
    shippingAddress: o.shipping_address,
    buyerNote: o.buyer_note,
    cancelReason: o.cancel_reason,
    buyer: { id: o.buyer_id, displayName: displayName(o.buyer_id) },
    seller: { id: o.seller_id, displayName: displayName(o.seller_id) },
    transaction: {
      reference: tx.reference,
      asset: tx.asset,
      assetLabel: tx.asset ? PAYMENT_ASSET_INFO[tx.asset].label : null,
      networkId: tx.network_id,
      onchainRef: tx.onchain_ref,
      decimals: tx.decimals,
      amount: tx.amount_base_units,
      fee: tx.fee_base_units,
      total: tx.total_base_units,
      sellerAmount: tx.seller_amount_base_units,
      buyerAddress: tx.buyer_address,
      sellerAddress: tx.seller_address,
      paymentStatus: tx.payment_status,
      escrowStatus: tx.escrow_status,
      authorizationExpiresAt: tx.authorization_expires_at,
      releaseAfter: tx.release_after,
      fundingTxHash: tx.funding_tx_hash,
      fundingTxUrl: explorerTxLink(tx.network_id, tx.funding_tx_hash),
      settlementTxHash: tx.settlement_tx_hash,
      settlementTxUrl: explorerTxLink(tx.network_id, tx.settlement_tx_hash),
      /** Contexte nécessaire aux parties pour signer elles-mêmes les actions du séquestre. */
      chain: (() => {
        const n = tx.network_id ? getNetwork(tx.network_id) : undefined;
        return n ? { family: n.family, networkId: n.id, networkLabel: n.label, chainId: n.chainId.toString(), escrowAddress: n.escrowAddress, isTestnet: n.isTestnet } : null;
      })()
    },
    delivery: delivery
      ? { carrier: delivery.carrier, trackingNumber: delivery.tracking_number, shippedAt: delivery.shipped_at, inTransitAt: delivery.in_transit_at, deliveredAt: delivery.delivered_at, note: delivery.delivery_note }
      : null,
    dispute: dispute ? { id: dispute.id, status: dispute.status, reason: dispute.reason, onchainOpened: dispute.onchain_opened === 1 } : null,
    conversationId: conv?.id ?? null,
    unreadMessages: unread,
    actions: chainActions(o, tx, role, !!dispute && dispute.status !== 'CLOSED'),
    events: events.map((e) => ({ type: e.type, from: e.from_status, to: e.to_status, actor: e.actor_type, message: e.message, data: JSON.parse(String(e.data)), createdAt: e.created_at })),
    createdAt: o.created_at,
    updatedAt: o.updated_at,
    completedAt: o.completed_at,
    isDemo: o.is_demo === 1
  };
}

router.get('/:id', (req, res) => {
  const u = currentUser(req);
  const { o } = loadOrderFor(req);
  res.json({ order: orderDetail(o.id, u.id) });
});

const listSchema = pageSchema.extend({
  role: z.enum(['ALL', 'BUYER', 'SELLER']).default('ALL'),
  filter: z.enum(Object.keys(HISTORY_FILTERS) as [HistoryFilter, ...HistoryFilter[]]).default('ALL'),
  q: z.string().trim().max(60).optional()
});

router.get('/', (req, res) => {
  const u = currentUser(req);
  const q = validate(listSchema, req.query);
  const where: string[] = [];
  const params: Param[] = [];
  if (q.role === 'BUYER') {
    where.push('o.buyer_id = ?');
    params.push(u.id);
  } else if (q.role === 'SELLER') {
    where.push('o.seller_id = ?');
    params.push(u.id);
  } else {
    where.push('(o.buyer_id = ? OR o.seller_id = ?)');
    params.push(u.id, u.id);
  }
  const statuses = HISTORY_FILTERS[q.filter];
  if (statuses) {
    where.push(`o.status IN (${statuses.map(() => '?').join(',')})`);
    params.push(...statuses);
  }
  if (q.q) {
    where.push("(o.reference LIKE ? OR json_extract(o.listing_snapshot, '$.title') LIKE ?)");
    params.push(`%${q.q}%`, `%${q.q}%`);
  }
  const clause = where.join(' AND ');
  const total = db().one<{ n: number }>(`SELECT COUNT(*) n FROM orders o WHERE ${clause}`, ...params)!.n;
  const rows = db().all<OrderRow & { asset: PaymentAsset | null; payment_status: string; escrow_status: string; dispute_status: string | null }>(
    `SELECT o.*, t.asset, t.payment_status, t.escrow_status,
        (SELECT status FROM disputes d WHERE d.order_id = o.id ORDER BY created_at DESC LIMIT 1) AS dispute_status
       FROM orders o JOIN transactions t ON t.order_id = o.id WHERE ${clause}
      ORDER BY o.updated_at DESC LIMIT ? OFFSET ?`,
    ...params,
    q.pageSize,
    (q.page - 1) * q.pageSize
  );
  res.json({
    items: rows.map((r) => {
      const role = r.buyer_id === u.id ? 'BUYER' : 'SELLER';
      const other = role === 'BUYER' ? r.seller_id : r.buyer_id;
      return {
        id: r.id,
        reference: r.reference,
        role,
        title: JSON.parse(r.listing_snapshot).title as string,
        status: r.status,
        paymentStatus: r.payment_status,
        escrowStatus: r.escrow_status,
        deliveryStatus: r.delivery_status,
        asset: r.asset,
        family: r.asset ? PAYMENT_ASSET_INFO[r.asset].family : null,
        totalUsdCents: r.total_usd_cents,
        counterparty: { id: other, displayName: displayName(other) },
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        hasDispute: !!r.dispute_status,
        disputeStatus: r.dispute_status,
        isDemo: r.is_demo === 1
      };
    }),
    total,
    page: q.page,
    pageSize: q.pageSize
  });
});

/** Expire les commandes non payées dans le délai (appelé par le worker). */
export function expireUnpaidOrders(): number {
  const now = nowIso();
  const due = db().all<{ id: string; reference: string; buyer_id: string; seller_id: string }>(
    `SELECT o.id, o.reference, o.buyer_id, o.seller_id FROM orders o JOIN transactions t ON t.order_id = o.id
      WHERE (o.status = 'AWAITING_PAYMENT' AND t.authorization_expires_at <= ?)
         OR (o.status = 'CREATED' AND o.created_at <= ?)`,
    now,
    addHours(-config.paymentWindowHours)
  );
  for (const o of due) {
    db().tx(() => {
      transition({ orderId: o.id, to: 'EXPIRED', actor: 'SYSTEM', message: 'Délai de paiement écoulé : commande expirée.' });
      db().run("UPDATE transactions SET payment_status = CASE WHEN payment_status = 'PENDING' THEN 'NONE' ELSE payment_status END, updated_at = ? WHERE order_id = ?", now, o.id);
      restoreStock(o.id);
      for (const uid of [o.buyer_id, o.seller_id]) notify({ recipientType: 'USER', recipientId: uid, type: 'ORDER_EXPIRED', title: 'Commande expirée', body: `${o.reference} — aucun paiement reçu dans le délai.`, link: `/app/orders/${o.id}` });
    });
  }
  return due.length;
}
