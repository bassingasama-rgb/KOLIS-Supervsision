/**
 * Machine à états des commandes — SEULE autorité sur les changements de statut.
 * Les frontends demandent une action ; le backend vérifie l'acteur, le statut
 * courant et la transition, puis journalise un événement immuable.
 *
 * Les transitions financières (fonds sécurisés, libération, remboursement, litige)
 * ne sont déclenchées QUE par des événements blockchain vérifiés (acteur CHAIN).
 */
import type { OrderStatus } from '@kolis/shared';
import { db, newId, nowIso } from '../../db/database.ts';
import { conflict } from '../../lib/errors.ts';
import { emitEvent } from '../../lib/events.ts';

export type Actor = 'BUYER' | 'SELLER' | 'ADMIN' | 'SYSTEM' | 'CHAIN';

const FUNDED_STAGES: OrderStatus[] = ['FUNDS_SECURED', 'PREPARING', 'SHIPPED', 'IN_DELIVERY', 'DELIVERED', 'AWAITING_CONFIRMATION'];

/** transitions[from][to] = acteurs autorisés */
const T: Partial<Record<OrderStatus, Partial<Record<OrderStatus, Actor[]>>>> = {
  CREATED: { AWAITING_PAYMENT: ['BUYER'], CANCELLED: ['BUYER', 'SELLER', 'ADMIN'], EXPIRED: ['SYSTEM'] },
  AWAITING_PAYMENT: {
    PAYMENT_DETECTED: ['CHAIN'],
    FUNDS_SECURED: ['CHAIN'],
    CANCELLED: ['BUYER', 'SELLER', 'ADMIN'],
    EXPIRED: ['SYSTEM'],
    FAILED: ['SYSTEM']
  },
  PAYMENT_DETECTED: { FUNDS_SECURED: ['CHAIN'], FAILED: ['CHAIN', 'SYSTEM'], AWAITING_PAYMENT: ['CHAIN'] },
  // Un dépôt valide arrivé après expiration/annulation est quand même SÉCURISÉ : les fonds sont dans le contrat.
  EXPIRED: { FUNDS_SECURED: ['CHAIN'] },
  CANCELLED: { FUNDS_SECURED: ['CHAIN'] },
  FUNDS_SECURED: { PREPARING: ['SELLER'], SHIPPED: ['SELLER'] },
  PREPARING: { SHIPPED: ['SELLER'] },
  SHIPPED: { IN_DELIVERY: ['SELLER'], AWAITING_CONFIRMATION: ['SELLER', 'BUYER'] },
  IN_DELIVERY: { AWAITING_CONFIRMATION: ['SELLER', 'BUYER'] },
  DISPUTED: { REFUND_IN_PROGRESS: ['ADMIN'] }
};
for (const s of FUNDED_STAGES) {
  T[s] = { ...(T[s] ?? {}), COMPLETED: ['CHAIN'], REFUNDED: ['CHAIN'], DISPUTED: ['CHAIN'] };
}
T.DISPUTED = { ...T.DISPUTED, COMPLETED: ['CHAIN'], REFUNDED: ['CHAIN'] };
T.REFUND_IN_PROGRESS = { REFUNDED: ['CHAIN'], COMPLETED: ['CHAIN'], DISPUTED: ['CHAIN', 'ADMIN'] };

export function canTransition(from: OrderStatus, to: OrderStatus, actor: Actor): boolean {
  return !!T[from]?.[to]?.includes(actor);
}

export function isFundedStage(s: OrderStatus): boolean {
  return FUNDED_STAGES.includes(s);
}

export interface TransitionInput {
  orderId: string;
  to: OrderStatus;
  actor: Actor;
  actorId?: string | null;
  message: string;
  data?: Record<string, unknown>;
  extra?: Record<string, string | number | null>;
}

/** Applique une transition (à appeler dans une transaction SQL). Lève 409 si interdite. */
export function transition(t: TransitionInput): OrderStatus {
  const o = db().one<{ status: OrderStatus }>('SELECT status FROM orders WHERE id = ?', t.orderId);
  if (!o) throw new Error(`Commande ${t.orderId} introuvable`);
  if (!canTransition(o.status, t.to, t.actor)) {
    throw conflict('INVALID_TRANSITION', `Action impossible : la commande est au statut « ${o.status} ».`);
  }
  const now = nowIso();
  db().update('orders', { status: t.to, updated_at: now, ...(t.to === 'COMPLETED' ? { completed_at: now } : {}), ...(t.extra ?? {}) }, 'id = ?', t.orderId);
  logOrderEvent({ orderId: t.orderId, type: `STATUS_${t.to}`, from: o.status, to: t.to, actor: t.actor, actorId: t.actorId, message: t.message, data: t.data });
  emitEvent({ type: 'ORDER_STATUS_CHANGED', aggregateType: 'ORDER', aggregateId: t.orderId, payload: { from: o.status, to: t.to, actor: t.actor }, idempotencyKey: `order:${t.orderId}:${o.status}->${t.to}:${now}` });
  return o.status;
}

export function logOrderEvent(e: { orderId: string; type: string; from?: string | null; to?: string | null; actor: Actor; actorId?: string | null; message: string; data?: Record<string, unknown> }): void {
  db().insert('transaction_events', {
    id: newId(),
    order_id: e.orderId,
    type: e.type,
    from_status: e.from ?? null,
    to_status: e.to ?? null,
    actor_type: e.actor,
    actor_id: e.actorId ?? null,
    message: e.message,
    data: JSON.stringify(e.data ?? {}, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)),
    created_at: nowIso()
  });
}
