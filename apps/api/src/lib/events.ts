/**
 * Synchronisation par événements (outbox transactionnelle).
 *
 * `emitEvent` s'appelle DANS la même transaction que la modification métier : soit
 * les deux sont écrites, soit aucune. Le worker (`workers/outbox.ts`) distribue
 * ensuite chaque événement (notifications, e-mails) avec reprise et compteur de
 * tentatives. `idempotencyKey` empêche qu'un même fait soit enregistré deux fois.
 */
import { db, newId, nowIso } from '../db/database.ts';

export interface DomainEventInput {
  type: string;
  aggregateType: string;
  aggregateId: string;
  payload?: Record<string, unknown>;
  idempotencyKey?: string;
}

export function emitEvent(e: DomainEventInput): boolean {
  const now = nowIso();
  const r = db().run(
    `INSERT INTO domain_events (id, type, aggregate_type, aggregate_id, payload, idempotency_key, next_attempt_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(idempotency_key) DO NOTHING`,
    newId(),
    e.type,
    e.aggregateType,
    e.aggregateId,
    JSON.stringify(e.payload ?? {}),
    e.idempotencyKey ?? null,
    now,
    now
  );
  return r.changes > 0;
}

export interface NotificationInput {
  recipientType: 'USER' | 'ADMIN';
  recipientId: string;
  type: string;
  title: string;
  body: string;
  link?: string | null;
}

export function notify(n: NotificationInput): void {
  db().insert('notifications', {
    id: newId(),
    recipient_type: n.recipientType,
    recipient_id: n.recipientId,
    type: n.type,
    title: n.title,
    body: n.body,
    link: n.link ?? null,
    created_at: nowIso()
  });
}

/** Notifie tous les administrateurs actifs disposant d'une permission donnée (ou le propriétaire). */
export function notifyAdminsWithPermission(permission: string, n: Omit<NotificationInput, 'recipientType' | 'recipientId'>, exceptAdminId?: string): void {
  const admins = db().all<{ id: string }>(
    `SELECT DISTINCT a.id FROM administrators a
       LEFT JOIN administrator_roles ar ON ar.admin_id = a.id
       LEFT JOIN admin_role_permissions rp ON rp.role_id = ar.role_id
      WHERE a.status = 'ACTIVE' AND (a.is_owner = 1 OR rp.permission_key = ?)`,
    permission
  );
  for (const a of admins) if (a.id !== exceptAdminId) notify({ ...n, recipientType: 'ADMIN', recipientId: a.id });
}
