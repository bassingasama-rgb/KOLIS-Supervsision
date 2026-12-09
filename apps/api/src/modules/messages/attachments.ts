/**
 * Pièces jointes privées (messages, preuves de litige, preuves de livraison) :
 * chiffrées au repos, jamais servies statiquement, accessibles uniquement via des
 * routes qui vérifient l'autorisation du demandeur. Non modifiables (déclencheur SQL).
 */
import { z } from 'zod';
import type { Response } from 'express';
import { db, newId, nowIso } from '../../db/database.ts';
import { decodeUpload, readPrivate, storePrivate } from '../../lib/storage.ts';
import { notFound } from '../../lib/errors.ts';

export const attachmentInput = z.object({
  name: z.string().trim().min(1).max(120).regex(/^[^/\\<>:"|?*]+$/, 'Nom de fichier invalide.'),
  data: z.string().min(10)
});

export function saveAttachment(input: z.infer<typeof attachmentInput>, owner: { type: 'MESSAGE' | 'EVIDENCE' | 'DELIVERY'; id: string }, uploader: { type: 'USER' | 'ADMIN'; id: string }) {
  const file = decodeUpload(input.data, { maxBytes: 8 * 1024 * 1024, allowed: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'], field: input.name });
  const id = newId();
  db().insert('attachments', {
    id,
    owner_type: owner.type,
    owner_id: owner.id,
    uploader_type: uploader.type,
    uploader_id: uploader.id,
    original_name: input.name,
    storage_key: storePrivate(file.buffer),
    mime_type: file.mime,
    size_bytes: file.size,
    sha256: file.sha256,
    created_at: nowIso()
  });
  return { id, sha256: file.sha256, mimeType: file.mime, size: file.size, name: input.name };
}

export function attachmentMeta(id: string | null) {
  if (!id) return null;
  const a = db().one<{ id: string; original_name: string; mime_type: string; size_bytes: number; sha256: string }>('SELECT id, original_name, mime_type, size_bytes, sha256 FROM attachments WHERE id = ?', id);
  return a ? { id: a.id, name: a.original_name, mimeType: a.mime_type, size: a.size_bytes, sha256: a.sha256 } : null;
}

export function sendAttachment(res: Response, id: string, owner: { type: string; id: string }): void {
  const a = db().one<{ storage_key: string; mime_type: string; original_name: string; owner_type: string; owner_id: string }>('SELECT * FROM attachments WHERE id = ?', id);
  if (!a || a.owner_type !== owner.type || a.owner_id !== owner.id) throw notFound('Pièce jointe introuvable.');
  res.set({
    'Content-Type': a.mime_type,
    'Cache-Control': 'no-store, private',
    'Content-Disposition': `inline; filename="${encodeURIComponent(a.original_name)}"`,
    'X-Content-Type-Options': 'nosniff'
  });
  res.send(readPrivate(a.storage_key));
}
