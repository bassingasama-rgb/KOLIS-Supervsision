/**
 * Journal d'audit chaîné.
 *
 *   hash(n) = SHA-256( hash(n-1) | contenu canonique de l'entrée n )
 *
 * Les déclencheurs SQL interdisent UPDATE et DELETE ; la chaîne permet en plus de
 * DÉTECTER toute altération faite hors de l'application (édition directe du fichier,
 * suppression d'un déclencheur). `verifyAuditChain` recalcule toute la chaîne.
 */
import { db, newId, nowIso } from '../db/database.ts';
import { sha256Hex } from './crypto.ts';

export type ActorType = 'USER' | 'ADMIN' | 'SYSTEM' | 'CHAIN';
export type AuditResult = 'SUCCESS' | 'FAILURE' | 'DENIED';

export interface AuditEntry {
  actorType: ActorType;
  actorId?: string | null;
  actorLabel?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  justification?: string | null;
  result?: AuditResult;
  ip?: string | null;
}

const GENESIS = '0'.repeat(64);

function canonical(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function contentOf(row: {
  id: string;
  actor_type: string;
  actor_id: string | null;
  actor_label: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  old_value: string | null;
  new_value: string | null;
  justification: string | null;
  result: string;
  ip: string | null;
  created_at: string;
}): string {
  return JSON.stringify([
    row.id,
    row.actor_type,
    row.actor_id,
    row.actor_label,
    row.action,
    row.resource_type,
    row.resource_id,
    row.old_value,
    row.new_value,
    row.justification,
    row.result,
    row.ip,
    row.created_at
  ]);
}

export function audit(entry: AuditEntry): string {
  const d = db();
  return d.tx(() => {
    const last = d.one<{ hash: string }>('SELECT hash FROM audit_logs ORDER BY seq DESC LIMIT 1');
    const prevHash = last?.hash ?? GENESIS;
    const row = {
      id: newId(),
      actor_type: entry.actorType,
      actor_id: entry.actorId ?? null,
      actor_label: entry.actorLabel ?? null,
      action: entry.action,
      resource_type: entry.resourceType,
      resource_id: entry.resourceId ?? null,
      old_value: canonical(entry.oldValue),
      new_value: canonical(entry.newValue),
      justification: entry.justification ?? null,
      result: entry.result ?? 'SUCCESS',
      ip: entry.ip ?? null,
      created_at: nowIso()
    };
    const hash = sha256Hex(prevHash + contentOf(row));
    d.insert('audit_logs', { ...row, prev_hash: prevHash, hash });
    return row.id;
  });
}

export interface ChainVerification {
  ok: boolean;
  checked: number;
  brokenAtSeq: number | null;
  reason: string | null;
}

export function verifyAuditChain(): ChainVerification {
  const rows = db().all<Parameters<typeof contentOf>[0] & { seq: number; prev_hash: string; hash: string }>(
    'SELECT * FROM audit_logs ORDER BY seq ASC'
  );
  let prev = GENESIS;
  for (const row of rows) {
    if (row.prev_hash !== prev) return { ok: false, checked: rows.length, brokenAtSeq: row.seq, reason: 'Maillon précédent incohérent' };
    if (sha256Hex(prev + contentOf(row)) !== row.hash) return { ok: false, checked: rows.length, brokenAtSeq: row.seq, reason: 'Contenu altéré' };
    prev = row.hash;
  }
  return { ok: true, checked: rows.length, brokenAtSeq: null, reason: null };
}
