/**
 * Envoi des e-mails et SMS.
 *
 * Aucun fournisseur n'est configuré dans le dépôt. Tant que `SMTP_URL` (e-mail) ou un
 * fournisseur SMS n'est pas fourni, les messages sont écrits dans la table
 * `outbox_messages` avec le statut `LOCAL_ONLY` : ils ne quittent pas la machine, et
 * l'application ne prétend jamais les avoir envoyés. En développement, on les lit avec
 * `npm run outbox -w @kolis/api`.
 */
import { db, newId, nowIso } from '../db/database.ts';
import { config } from '../config.ts';

export interface OutgoingMessage {
  channel: 'EMAIL' | 'SMS';
  to: string;
  subject?: string;
  body: string;
}

export function sendMessage(msg: OutgoingMessage): { delivered: false; localOnly: true } {
  // L'intégration SMTP/SMS réelle est une dépendance externe non fournie
  // (cf. DEVELOPMENT_STATUS.md). On n'invente pas d'envoi.
  db().insert('outbox_messages', {
    id: newId(),
    channel: msg.channel,
    recipient: msg.to,
    subject: msg.subject ?? null,
    body: msg.body,
    provider: msg.channel === 'EMAIL' && config.smtpUrl ? 'smtp-pending' : 'local-outbox',
    status: 'LOCAL_ONLY',
    created_at: nowIso()
  });
  if (!config.isTest) {
    console.info(`[outbox] ${msg.channel} → ${msg.to} : ${msg.subject ?? ''} (non envoyé : aucun fournisseur configuré)`);
  }
  return { delivered: false, localOnly: true };
}
