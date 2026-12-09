/**
 * Notifications internes (utilisateurs et administrateurs partagent la même table,
 * distinguées par `recipient_type`). Chaque destinataire ne voit QUE les siennes.
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, nowIso } from '../../db/database.ts';
import { notFound } from '../../lib/errors.ts';
import { pageSchema, validate } from '../../http/core.ts';

type Recipient = { type: 'USER' | 'ADMIN'; id: string };

export function notificationsRouter(recipientOf: (req: Request) => Recipient): Router {
  const router = Router();

  router.get('/', (req, res) => {
    const r = recipientOf(req);
    const q = validate(pageSchema.extend({ unread: z.enum(['true', 'false']).optional() }), req.query);
    const unreadClause = q.unread === 'true' ? 'AND read_at IS NULL' : '';
    const total = db().one<{ n: number }>(
      `SELECT COUNT(*) n FROM notifications WHERE recipient_type = ? AND recipient_id = ? ${unreadClause}`,
      r.type,
      r.id
    )!.n;
    const unread = db().one<{ n: number }>('SELECT COUNT(*) n FROM notifications WHERE recipient_type = ? AND recipient_id = ? AND read_at IS NULL', r.type, r.id)!.n;
    const items = db().all<Record<string, unknown>>(
      `SELECT id, type, title, body, link, read_at, created_at FROM notifications
        WHERE recipient_type = ? AND recipient_id = ? ${unreadClause}
        ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      r.type,
      r.id,
      q.pageSize,
      (q.page - 1) * q.pageSize
    );
    res.json({
      items: items.map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, link: n.link, readAt: n.read_at, createdAt: n.created_at })),
      total,
      unread,
      page: q.page,
      pageSize: q.pageSize
    });
  });

  router.post('/:id/read', (req, res) => {
    const r = recipientOf(req);
    const result = db().run(
      'UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE id = ? AND recipient_type = ? AND recipient_id = ?',
      nowIso(),
      String(req.params.id),
      r.type,
      r.id
    );
    if (result.changes === 0) throw notFound('Notification introuvable.');
    res.json({ ok: true });
  });

  router.post('/read-all', (req, res) => {
    const r = recipientOf(req);
    const result = db().run('UPDATE notifications SET read_at = ? WHERE recipient_type = ? AND recipient_id = ? AND read_at IS NULL', nowIso(), r.type, r.id);
    res.json({ updated: result.changes });
  });

  return router;
}
