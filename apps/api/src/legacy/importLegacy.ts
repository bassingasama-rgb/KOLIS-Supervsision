/**
 * Reprise des données de l'ancienne version de KOLIS BF (`kolis_web.db`).
 *
 * Principes (CLAUDE.md §5, §15, §16) :
 *  - La base source est ouverte en LECTURE SEULE et n'est jamais modifiée.
 *  - Rien n'est supprimé ni écrasé : chaque ligne source est archivée dans
 *    `legacy_records` (secrets masqués), avec le résultat de sa reprise.
 *  - Idempotent : une ligne déjà reprise est ignorée lors d'une nouvelle exécution.
 *  - Mode simulation par défaut : l'import complet s'exécute dans une transaction
 *    annulée à la fin ; le rapport décrit exactement ce qui serait fait.
 *  - Les données de l'ancienne base sont des données de DÉMONSTRATION : tout ce qui
 *    est créé est marqué `is_demo = 1`.
 *
 * Règles de reprise :
 *  - Comptes acheteur/vendeur → utilisateurs de démonstration SANS mot de passe
 *    (connexion impossible), statut RESTRICTED, KYC « Non commencé » : une
 *    approbation de l'ancienne version, sans document, n'est pas transférable.
 *  - Comptes ADMIN/OWNER → jamais recréés (aucun administrateur créé par import ;
 *    le propriétaire est créé par `admin:create-owner`). Archivés seulement.
 *  - Adresses de wallet → archivées seulement : une adresse de réception exige une
 *    preuve de propriété par signature.
 *  - Produits → annonces de démonstration en BROUILLON (jamais publiées
 *    automatiquement), prix en FCFA entier ; le prix USD flottant de la source est
 *    ignoré et recalculé ; images externes non reprises.
 *  - Commandes escrow, journaux, files d'envoi, autres tables → archivées
 *    seulement : aucune transaction ni historique blockchain n'est fabriqué.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { db, newId, nowIso } from '../db/database.ts';
import { audit } from '../lib/audit.ts';
import { xofToUsdCents } from '../modules/orders/pricing.ts';

export const LEGACY_SOURCE = 'kolis_web.db';

type Outcome = 'IMPORTED' | 'ARCHIVED_ONLY' | 'SKIPPED';
type SourceRow = Record<string, unknown>;

export interface LegacyReportLine {
  table: string;
  sourceId: string;
  outcome: Outcome | 'ALREADY_DONE';
  target?: { type: string; id: string };
  note: string;
}

export interface LegacyReport {
  applied: boolean;
  source: string;
  tables: Record<string, number>;
  lines: LegacyReportLine[];
  summary: Record<LegacyReportLine['outcome'], number>;
}

const SECRET_KEY = /(secret|password|recovery|token|private|seed|mnemonic|otp)/i;

/** Copie de la ligne source, champs secrets masqués (même s'ils sont vides). */
export function redact(row: SourceRow): SourceRow {
  const out: SourceRow = {};
  for (const [k, v] of Object.entries(row)) out[k] = SECRET_KEY.test(k) && v !== null && v !== '' ? '[MASQUÉ]' : v;
  return out;
}

class DryRun extends Error {}

function msToIso(v: unknown): string {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? new Date(n).toISOString() : nowIso();
}

/** Retire les mentions entre parenthèses (« Vendeur Vérifié », « Admin Certifié »…) : ce sont des affirmations, pas des noms. */
function cleanName(full: string): { first: string; last: string; display: string } {
  const display = full.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim() || 'Utilisateur';
  const parts = display.split(' ');
  const first = parts.length > 1 ? parts.slice(0, -1).join(' ') : display;
  const last = parts.length > 1 ? parts.at(-1)! : '(démo)';
  return { first, last, display };
}

function normalizePhone(p: unknown): string | null {
  const s = String(p ?? '').replace(/[\s.\-()]/g, '');
  return /^\+\d{8,15}$/.test(s) ? s : null;
}

export function importLegacy(sourcePath: string, opts: { apply: boolean }): LegacyReport {
  if (!existsSync(sourcePath)) throw new Error(`Base source introuvable : ${sourcePath}`);
  const src = new DatabaseSync(sourcePath, { readOnly: true });
  try {
    const tableNames = (src.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string }>).map((t) => t.name);
    if (!tableNames.includes('users')) throw new Error('Ce fichier ne ressemble pas à une base kolis_web.db (table users absente).');
    const rowsOf = (t: string): SourceRow[] => src.prepare(`SELECT rowid AS __rowid, * FROM "${t.replace(/"/g, '""')}"`).all() as SourceRow[];
    const tables: Record<string, number> = {};
    for (const t of tableNames) tables[t] = (src.prepare(`SELECT COUNT(*) AS n FROM "${t.replace(/"/g, '""')}"`).get() as { n: number }).n;

    const lines: LegacyReportLine[] = [];
    const now = nowIso();

    const done = (table: string, sourceId: string) =>
      db().one<{ outcome: Outcome; target_type: string | null; target_id: string | null }>('SELECT outcome, target_type, target_id FROM legacy_records WHERE source = ? AND source_table = ? AND source_id = ?', LEGACY_SOURCE, table, sourceId);

    const record = (table: string, sourceId: string, row: SourceRow, outcome: Outcome, note: string, target?: { type: string; id: string }) => {
      const payload = JSON.stringify(redact(row));
      db().insert('legacy_records', {
        id: newId(),
        source: LEGACY_SOURCE,
        source_table: table,
        source_id: sourceId,
        payload,
        payload_sha256: createHash('sha256').update(payload).digest('hex'),
        outcome,
        target_type: target?.type ?? null,
        target_id: target?.id ?? null,
        note,
        imported_at: now
      });
      lines.push({ table, sourceId, outcome, target, note });
    };

    const run = () => {
      /* ---------------------------------------------------------- Utilisateurs */
      const userMap = new Map<string, string>();
      for (const raw of rowsOf('users')) {
        const { __rowid, ...u } = raw;
        const sid = String(u.id ?? __rowid);
        const prev = done('users', sid);
        if (prev) {
          if (prev.target_type === 'USER' && prev.target_id) userMap.set(sid, prev.target_id);
          lines.push({ table: 'users', sourceId: sid, outcome: 'ALREADY_DONE', note: 'Déjà traité lors d\'un import précédent.' });
          continue;
        }
        const role = String(u.role ?? '');
        if (role === 'ADMIN' || role === 'OWNER') {
          record('users', sid, u, 'ARCHIVED_ONLY', `Compte ${role} de l'ancienne version : aucun administrateur n'est créé par import (procédure contrôlée uniquement).`);
          continue;
        }
        const email = String(u.email ?? '').trim().toLowerCase();
        const phone = normalizePhone(u.phone);
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !phone) {
          record('users', sid, u, 'SKIPPED', 'E-mail ou téléphone invalide : compte non repris.');
          continue;
        }
        if (db().one('SELECT 1 FROM users WHERE email = ? OR phone = ?', email, phone)) {
          record('users', sid, u, 'SKIPPED', 'E-mail ou téléphone déjà utilisé par un compte existant : rien n\'est écrasé.');
          continue;
        }
        const id = newId();
        const name = cleanName(String(u.fullName ?? ''));
        const created = msToIso(u.createdAt);
        db().insert('users', {
          id,
          email,
          phone,
          first_name: name.first,
          last_name: name.last,
          password_hash: null,
          account_status: 'RESTRICTED',
          status_reason: 'Compte de démonstration importé de l\'ancienne version : connexion impossible.',
          kyc_status: 'NOT_STARTED',
          terms_accepted_at: created,
          is_demo: 1,
          created_at: created,
          updated_at: now
        });
        db().insert('user_profiles', { user_id: id, display_name: name.display, country_code: 'BF', updated_at: now });
        userMap.set(sid, id);
        const notes = ['Utilisateur de démonstration, sans mot de passe ni KYC (approbation de l\'ancienne version non transférable).'];
        if (u.walletAddress) notes.push('Adresse de wallet archivée seulement : une adresse de réception exige une preuve de propriété.');
        record('users', sid, u, 'IMPORTED', notes.join(' '), { type: 'USER', id });
      }

      /* -------------------------------------------------------------- Produits */
      if (tableNames.includes('products')) {
        const cats = db().all<{ id: string; slug: string; name: string }>('SELECT id, slug, name FROM categories');
        const fallback = cats.find((c) => c.slug === 'autres');
        for (const raw of rowsOf('products')) {
          const { __rowid, ...p } = raw;
          const sid = String(p.id ?? __rowid);
          if (done('products', sid)) {
            lines.push({ table: 'products', sourceId: sid, outcome: 'ALREADY_DONE', note: 'Déjà traité lors d\'un import précédent.' });
            continue;
          }
          const sellerId = userMap.get(String(p.sellerId));
          const priceXof = Number(p.priceFcfa);
          const quantity = Number(p.quantity);
          const title = String(p.title ?? '').trim().slice(0, 120);
          const description = String(p.description ?? '').trim().slice(0, 5000);
          if (!sellerId) {
            record('products', sid, p, 'SKIPPED', 'Vendeur non repris : annonce non créée.');
            continue;
          }
          if (!Number.isSafeInteger(priceXof) || priceXof < 1000 || !Number.isSafeInteger(quantity) || quantity < 0 || title.length < 3 || description.length < 10) {
            record('products', sid, p, 'SKIPPED', 'Prix, quantité, titre ou description invalide : annonce non créée.');
            continue;
          }
          const cat = cats.find((c) => c.name.toLowerCase() === String(p.category ?? '').trim().toLowerCase()) ?? fallback;
          if (!cat) {
            record('products', sid, p, 'SKIPPED', 'Aucune catégorie correspondante.');
            continue;
          }
          const id = newId();
          db().insert('listings', {
            id,
            seller_id: sellerId,
            category_id: cat.id,
            kind: 'PRODUCT',
            title,
            description,
            price_xof: priceXof,
            price_usd_cents: xofToUsdCents(priceXof),
            quantity,
            city: String(p.locationCity ?? '').trim() || 'Ouagadougou',
            country_code: 'BF',
            status: 'DRAFT',
            is_demo: 1,
            created_at: now,
            updated_at: now
          });
          const notes = ['Annonce de démonstration en brouillon (non publiée). Prix USD recalculé depuis le prix FCFA (le flottant source est ignoré).'];
          if (p.imageUrl) notes.push('Image externe non reprise.');
          record('products', sid, p, 'IMPORTED', notes.join(' '), { type: 'LISTING', id });
        }
      }

      /* ------------------------------------------------ Tout le reste : archive */
      const ARCHIVE_NOTE: Record<string, string> = {
        escrow_orders: 'Commande sans dépôt blockchain vérifiable : archivée, aucune transaction n\'est fabriquée.',
        audit_logs: 'Journal de l\'ancienne version : archivé (le nouveau journal chaîné n\'est pas réécrit).',
        pg8_queue: 'File d\'envoi de l\'ancienne version : archivée, aucun message n\'est renvoyé.'
      };
      for (const t of tableNames) {
        if (t === 'users' || t === 'products') continue;
        for (const raw of rowsOf(t)) {
          const { __rowid, ...r } = raw;
          const sid = String(r.id ?? `rowid:${__rowid}`);
          if (done(t, sid)) {
            lines.push({ table: t, sourceId: sid, outcome: 'ALREADY_DONE', note: 'Déjà archivé.' });
            continue;
          }
          record(t, sid, r, 'ARCHIVED_ONLY', ARCHIVE_NOTE[t] ?? 'Archivée sans reprise automatique.');
        }
      }

      const summary = { IMPORTED: 0, ARCHIVED_ONLY: 0, SKIPPED: 0, ALREADY_DONE: 0 };
      for (const l of lines) summary[l.outcome]++;
      const newLines = summary.IMPORTED + summary.ARCHIVED_ONLY + summary.SKIPPED;
      if (newLines > 0) {
        audit({ actorType: 'SYSTEM', actorLabel: 'cli:import-legacy', action: 'LEGACY_IMPORT', resourceType: 'DATABASE', resourceId: LEGACY_SOURCE, newValue: summary });
      }
      if (!opts.apply) throw new DryRun();
      return summary;
    };

    let summary: LegacyReport['summary'];
    try {
      summary = db().tx(run);
    } catch (e) {
      if (!(e instanceof DryRun)) throw e;
      summary = { IMPORTED: 0, ARCHIVED_ONLY: 0, SKIPPED: 0, ALREADY_DONE: 0 };
      for (const l of lines) summary[l.outcome]++;
    }
    return { applied: opts.apply, source: sourcePath, tables, lines, summary };
  } finally {
    src.close();
  }
}
