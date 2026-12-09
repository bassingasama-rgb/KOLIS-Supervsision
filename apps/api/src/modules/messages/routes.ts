/**
 * Messagerie liée à chaque commande (acheteur ↔ vendeur).
 *
 * Chiffrement AU REPOS par le serveur (AES-256-GCM) : ce n'est PAS un chiffrement
 * de bout en bout — le serveur peut déchiffrer, ce qui permet l'examen encadré
 * (permission + justification + journalisation) en cas de litige. Les messages
 * sont immuables (horodatage, empreinte SHA-256) et constituent des preuves.
 */
import { Router } from 'express';
import { z } from 'zod';
import { db, newId, nowIso } from '../../db/database.ts';
import { decrypt, encrypt, sha256Hex } from '../../lib/crypto.ts';
import { badRequest, notFound } from '../../lib/errors.ts';
import { hit } from '../../lib/rateLimit.ts';
import { notify } from '../../lib/events.ts';
import { validate } from '../../http/core.ts';
import { assertNotRestricted, currentUser, requireUser } from '../auth/userSession.ts';
import { loadOrderFor } from '../orders/routes.ts';
import { attachmentInput, attachmentMeta, saveAttachment, sendAttachment } from './attachments.ts';

export const router = Router({ mergeParams: true });
router.use(requireUser);

export function conversationMessages(conversationId: string) {
  const rows = db().all<{ id: string; sender_type: string; sender_id: string | null; body_enc: string; body_sha256: string; created_at: string }>(
    'SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at, rowid',
    conversationId
  );
  return rows.map((m) => {
    const att = db().one<{ id: string }>("SELECT id FROM attachments WHERE owner_type = 'MESSAGE' AND owner_id = ?", m.id);
    return { id: m.id, senderType: m.sender_type, senderId: m.sender_id, body: decrypt(m.body_enc), sha256: m.body_sha256, attachment: attachmentMeta(att?.id ?? null), createdAt: m.created_at };
  });
}

/** Dernière lecture de la conversation par l'autre partie (accusé de lecture). */
function counterpartReadAt(conversationId: string, viewerId: string): string | null {
  return (
    db().one<{ last_read_at: string }>('SELECT MAX(last_read_at) AS last_read_at FROM message_reads WHERE conversation_id = ? AND user_id <> ?', conversationId, viewerId)?.last_read_at ?? null
  );
}

router.get('/', (req, res) => {
  const u = currentUser(req);
  const { o } = loadOrderFor(req);
  const conv = db().one<{ id: string }>('SELECT id FROM conversations WHERE order_id = ?', o.id);
  if (!conv) throw notFound('Conversation introuvable.');
  const messages = conversationMessages(conv.id);
  db().run(
    'INSERT INTO message_reads (conversation_id, user_id, last_read_at) VALUES (?, ?, ?) ON CONFLICT(conversation_id, user_id) DO UPDATE SET last_read_at = excluded.last_read_at',
    conv.id,
    u.id,
    nowIso()
  );
  res.json({
    conversationId: conv.id,
    encryption: 'Messages chiffrés au repos par le serveur (pas de chiffrement de bout en bout). Ils peuvent être examinés par l\'équipe KOLIS en cas de litige.',
    messages,
    counterpartReadAt: counterpartReadAt(conv.id, u.id)
  });
});

router.post('/', (req, res) => {
  const u = currentUser(req);
  assertNotRestricted(u);
  hit(`msg:${u.id}`, 60, 600_000);
  const { o, role } = loadOrderFor(req);
  const input = validate(z.object({ body: z.string().trim().max(2000).default(''), attachment: attachmentInput.optional() }), req.body);
  if (!input.body && !input.attachment) throw badRequest('EMPTY_MESSAGE', 'Message vide.');
  const conv = db().one<{ id: string }>('SELECT id FROM conversations WHERE order_id = ?', o.id)!;
  const id = newId();
  const now = nowIso();
  db().tx(() => {
    db().insert('messages', { id, conversation_id: conv.id, sender_type: 'USER', sender_id: u.id, body_enc: encrypt(input.body), body_sha256: sha256Hex(input.body), created_at: now });
    if (input.attachment) saveAttachment(input.attachment, { type: 'MESSAGE', id }, { type: 'USER', id: u.id });
    db().run(
      'INSERT INTO message_reads (conversation_id, user_id, last_read_at) VALUES (?, ?, ?) ON CONFLICT(conversation_id, user_id) DO UPDATE SET last_read_at = excluded.last_read_at',
      conv.id,
      u.id,
      now
    );
    notify({
      recipientType: 'USER',
      recipientId: role === 'BUYER' ? o.seller_id : o.buyer_id,
      type: 'MESSAGE_RECEIVED',
      title: 'Nouveau message',
      body: `${o.reference} — ${input.body ? input.body.slice(0, 80) : 'Pièce jointe'}`,
      link: `/app/orders/${o.id}?tab=messages`
    });
  });
  res.status(201).json({ messages: conversationMessages(conv.id), counterpartReadAt: counterpartReadAt(conv.id, u.id) });
});

router.get('/attachments/:attachmentId', (req, res) => {
  const { o } = loadOrderFor(req);
  const conv = db().one<{ id: string }>('SELECT id FROM conversations WHERE order_id = ?', o.id)!;
  const att = db().one<{ owner_id: string }>(
    "SELECT a.owner_id FROM attachments a JOIN messages m ON m.id = a.owner_id WHERE a.id = ? AND a.owner_type = 'MESSAGE' AND m.conversation_id = ?",
    String(req.params.attachmentId),
    conv.id
  );
  if (!att) throw notFound('Pièce jointe introuvable.');
  sendAttachment(res, String(req.params.attachmentId), { type: 'MESSAGE', id: att.owner_id });
});
