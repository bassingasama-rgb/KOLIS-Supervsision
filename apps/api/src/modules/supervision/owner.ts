/**
 * Espace PROPRIÉTAIRE (Super Admin) : paramètres de la plateforme et supervision
 * technique. Réservé au propriétaire (requireOwner) ; toute modification exige la
 * double authentification (mode élevé) et est inscrite au journal d'audit chaîné.
 *
 * La grille de frais est affichée mais NON modifiable ici : la changer modifie le
 * modèle économique (règle CLAUDE.md) et passe par une décision explicite suivie
 * d'une migration contrôlée.
 */
import { Router } from 'express';
import { z } from 'zod';
import { db, nowIso } from '../../db/database.ts';
import { DEFAULT_SETTINGS, getSetting } from '../../db/seed.ts';
import { badRequest, notFound } from '../../lib/errors.ts';
import { audit } from '../../lib/audit.ts';
import { clientIp, validate } from '../../http/core.ts';
import { config } from '../../config.ts';
import { assertStepUp, currentAdmin, logAdminAction, requireOwner } from '../admin/adminSession.ts';
import { allNetworks } from '../../chains/registry.ts';
import { mobileMoneyStatus } from '../../integrations/mobileMoney.ts';
import { feeForSubtotal } from '../orders/pricing.ts';
import { workerStatus } from '../../workers/index.ts';

export const router = Router();
router.use(requireOwner);

/** Limite du contrat : frais ≤ 10 % du montant (MAX_FEE_BPS = 1000). */
const MAX_FEE_BPS = 1000;

interface EditableSetting {
  label: string;
  help: string;
  schema: z.ZodType<unknown>;
}

const EDITABLE: Record<string, EditableSetting> = {
  'pricing.xofPerUsd': { label: 'Taux indicatif XOF pour 1 USD', help: 'Sert à convertir les prix affichés en FCFA vers le montant en stablecoin. N\'affecte pas les commandes déjà créées.', schema: z.number().int().min(100).max(5000) },
  'pricing.minOrderXof': { label: 'Prix minimum d\'une annonce (FCFA)', help: 'Montant minimal d\'une commande.', schema: z.number().int().min(100).max(10_000_000) },
  'marketplace.maxImagesPerListing': { label: 'Images par annonce (maximum)', help: '', schema: z.number().int().min(1).max(12) },
  'kyc.maxSubmissionsPerDay': { label: 'Soumissions KYC par jour et par utilisateur', help: '', schema: z.number().int().min(1).max(10) }
};

const READ_ONLY: Record<string, string> = {
  'pricing.stablecoinFeeGrid': 'Grille de frais acheteur (modèle économique) — modification par décision explicite et migration contrôlée uniquement.'
};

router.get('/settings', (_req, res) => {
  const rows = db().all<{ key: string; value: string; updated_by: string | null; updated_at: string }>('SELECT * FROM platform_settings ORDER BY key');
  const meta = new Map(rows.map((r) => [r.key, r]));
  const keys = [...new Set([...Object.keys(DEFAULT_SETTINGS), ...rows.map((r) => r.key)])].sort();
  res.json({
    items: keys.map((key) => {
      const r = meta.get(key);
      const editable = EDITABLE[key];
      return {
        key,
        value: getSetting<unknown>(key),
        label: editable?.label ?? key,
        help: editable?.help ?? READ_ONLY[key] ?? '',
        editable: !!editable,
        updatedAt: r?.updated_at ?? null,
        updatedBy: r?.updated_by ?? null
      };
    })
  });
});

router.patch('/settings/:key', (req, res) => {
  const a = currentAdmin(req);
  const key = String(req.params.key);
  const def = EDITABLE[key];
  if (!def) throw READ_ONLY[key] ? badRequest('SETTING_READ_ONLY', READ_ONLY[key]) : notFound('Paramètre inconnu.');
  const input = validate(z.object({ value: def.schema, reason: z.string().trim().min(10, 'Motif obligatoire (10 caractères minimum).').max(500), stepUpCode: z.string().regex(/^\d{6}$/).optional() }), req.body);
  // Invariant avec le contrat : au prix minimum, les frais ne doivent pas dépasser 10 %.
  const nextValue = (k: string) => (k === key ? input.value : getSetting<unknown>(k)) as number;
  const minCents = Math.max(1, Math.ceil((nextValue('pricing.minOrderXof') * 100) / nextValue('pricing.xofPerUsd')));
  if (feeForSubtotal(minCents) * 10_000 > MAX_FEE_BPS * minCents) {
    throw badRequest('FEE_LIMIT', `Avec ces valeurs, les frais dépasseraient 10 % d'une commande minimale (${minCents} cents) : le contrat refuserait le dépôt.`);
  }
  assertStepUp(a, input.stepUpCode);
  const old = getSetting<unknown>(key);
  db().tx(() => {
    db().run(
      'INSERT INTO platform_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at',
      key,
      JSON.stringify(input.value),
      a.id,
      nowIso()
    );
    audit({ actorType: 'ADMIN', actorId: a.id, actorLabel: a.row.email, action: 'SETTING_CHANGED', resourceType: 'SETTING', resourceId: key, oldValue: { value: old }, newValue: { value: input.value }, justification: input.reason, ip: clientIp(req) });
    logAdminAction(req, { adminId: a.id, email: a.row.email, action: 'SETTING_CHANGED', resource: `setting:${key}`, success: true });
  });
  res.json({ key, value: input.value });
});

/* ----------------------------------------------------- Supervision technique */

router.get('/system', (_req, res) => {
  const networks = allNetworks().map((n) => {
    const cursor = db().one<{ last_block: number; updated_at: string; last_error: string | null }>('SELECT * FROM indexer_cursors WHERE network_id = ?', n.id);
    return {
      id: n.id,
      family: n.family,
      label: n.label,
      chainId: n.chainId.toString(),
      isTestnet: n.isTestnet,
      confirmations: n.confirmations,
      escrowAddress: n.escrowAddress,
      tokens: Object.entries(n.tokens).map(([asset, t]) => ({ asset, address: t.address, decimals: t.decimals, isTestToken: t.isTestToken, decimalsCheck: t.decimalsCheck ?? { status: 'NOT_CHECKED', onchain: null, detail: null } })),
      orderSignerConfigured: !!n.signerKey,
      indexer: cursor ? { lastBlock: cursor.last_block, updatedAt: cursor.updated_at, lastError: cursor.last_error } : null
    };
  });
  const count = (sql: string) => db().one<{ n: number }>(sql)!.n;
  res.json({
    environment: config.env,
    mainnetEnabled: false,
    networks,
    networksNotice: networks.length ? null : 'Aucun réseau chargé (variable KOLIS_NETWORKS vide) : les paiements en stablecoin sont indisponibles.',
    events: {
      pending: count('SELECT COUNT(*) AS n FROM domain_events WHERE processed_at IS NULL'),
      failing: count('SELECT COUNT(*) AS n FROM domain_events WHERE processed_at IS NULL AND attempts > 0'),
      chainUnprocessed: count('SELECT COUNT(*) AS n FROM escrow_events WHERE processed_at IS NULL'),
      chainErrors: count('SELECT COUNT(*) AS n FROM escrow_events WHERE process_error IS NOT NULL')
    },
    messaging: {
      provider: config.smtpUrl ? 'SMTP configuré (connecteur d\'envoi non implémenté)' : 'Boîte d\'envoi locale (aucun envoi réel)',
      localOnly: count("SELECT COUNT(*) AS n FROM outbox_messages WHERE status = 'LOCAL_ONLY'")
    },
    mobileMoney: mobileMoneyStatus(),
    workers: workerStatus()
  });
});
