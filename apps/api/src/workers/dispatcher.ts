/**
 * Distribution des événements métier (outbox transactionnelle `domain_events`).
 *
 * Les notifications in-app sont écrites dans la même transaction que le fait
 * métier ; ce dispatcher ajoute les e-mails (boîte d'envoi locale tant qu'aucun
 * fournisseur n'est configuré). Reprise : backoff exponentiel, 10 tentatives max,
 * erreur conservée pour la supervision. Un événement n'est traité qu'une fois
 * (processed_at) ; l'idempotency_key empêche les doublons à l'émission.
 */
import { db, nowIso } from '../db/database.ts';
import { sendMessage } from '../lib/mailer.ts';

const MAX_ATTEMPTS = 10;
const BATCH = 50;

const STATUS_MAIL: Record<string, string> = {
  FUNDS_SECURED: 'Les fonds sont sécurisés dans le contrat de séquestre.',
  SHIPPED: 'La commande a été expédiée.',
  AWAITING_CONFIRMATION: 'La commande est livrée : l\'acheteur doit confirmer la réception.',
  COMPLETED: 'La commande est terminée : les fonds ont été libérés au vendeur par le contrat.',
  REFUNDED: 'L\'acheteur a été remboursé par le contrat de séquestre.',
  DISPUTED: 'Un litige bloque la libération des fonds (ils restent dans le séquestre).',
  CANCELLED: 'La commande a été annulée.',
  EXPIRED: 'La commande a expiré faute de paiement.'
};

interface EventRow {
  id: string;
  type: string;
  aggregate_id: string;
  payload: string;
  attempts: number;
}

function mailUser(userId: string, subject: string, body: string) {
  const u = db().one<{ email: string; notify_email: number | null }>('SELECT u.email, p.notify_email FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id WHERE u.id = ?', userId);
  if (!u || u.notify_email === 0) return;
  sendMessage({ channel: 'EMAIL', to: u.email, subject: `KOLIS-BF — ${subject}`, body });
}

function orderParties(orderId: string) {
  return db().one<{ reference: string; buyer_id: string; seller_id: string }>('SELECT reference, buyer_id, seller_id FROM orders WHERE id = ?', orderId);
}

const handlers: Record<string, (e: EventRow, payload: Record<string, unknown>) => void> = {
  ORDER_STATUS_CHANGED(e, p) {
    const text = STATUS_MAIL[String(p.to)];
    const o = orderParties(e.aggregate_id);
    if (!text || !o) return;
    for (const uid of [o.buyer_id, o.seller_id]) mailUser(uid, `Commande ${o.reference}`, `${text}\n\nConsultez le détail dans votre espace KOLIS-BF.`);
  },
  DISPUTE_OPENED(e) {
    const d = db().one<{ order_id: string }>('SELECT order_id FROM disputes WHERE id = ?', e.aggregate_id);
    const o = d && orderParties(d.order_id);
    if (!o) return;
    for (const uid of [o.buyer_id, o.seller_id]) mailUser(uid, `Litige sur ${o.reference}`, 'Un litige a été ouvert. Versez vos éléments au dossier depuis votre espace : la décision repose sur l\'examen humain des preuves.');
  },
  ARBITRATION_APPROVED(e, p) {
    const d = db().one<{ order_id: string }>('SELECT order_id FROM disputes WHERE id = ?', e.aggregate_id);
    const o = d && orderParties(d.order_id);
    if (!o) return;
    const bps = Number(p.buyerBps);
    for (const uid of [o.buyer_id, o.seller_id]) {
      mailUser(uid, `Décision sur ${o.reference}`, `Répartition validée : acheteur ${bps / 100} %, vendeur ${(10_000 - bps) / 100} %. Elle sera exécutée par le contrat après signature du quorum d'arbitres et le délai d'appel.`);
    }
  },
  USER_STATUS_CHANGED(e, p) {
    mailUser(e.aggregate_id, 'Statut de votre compte', `Le statut de votre compte est désormais : ${String(p.to)}.`);
  }
};

/** Traite un lot d'événements dus. Retourne le nombre d'événements traités avec succès. */
export function dispatchDomainEvents(): number {
  const now = nowIso();
  const due = db().all<EventRow>(
    'SELECT id, type, aggregate_id, payload, attempts FROM domain_events WHERE processed_at IS NULL AND attempts < ? AND next_attempt_at <= ? ORDER BY created_at LIMIT ?',
    MAX_ATTEMPTS,
    now,
    BATCH
  );
  let ok = 0;
  for (const e of due) {
    try {
      db().tx(() => {
        handlers[e.type]?.(e, JSON.parse(e.payload) as Record<string, unknown>);
        db().run('UPDATE domain_events SET processed_at = ?, attempts = attempts + 1, last_error = NULL WHERE id = ?', nowIso(), e.id);
      });
      ok++;
    } catch (err) {
      const delayMs = Math.min(3_600_000, 2 ** e.attempts * 5_000);
      db().run('UPDATE domain_events SET attempts = attempts + 1, last_error = ?, next_attempt_at = ? WHERE id = ?', (err as Error).message.slice(0, 500), new Date(Date.now() + delayMs).toISOString(), e.id);
    }
  }
  return ok;
}
