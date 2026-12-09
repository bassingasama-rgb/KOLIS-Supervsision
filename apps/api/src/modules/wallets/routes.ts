/**
 * Wallets NON-CUSTODIAL.
 *
 * KOLIS ne demande ni ne stocke JAMAIS de phrase de récupération, de clé privée ou
 * de mot de passe de wallet. La propriété d'une adresse est prouvée par la
 * signature d'un message lisible (défi à usage unique, 10 minutes) : cette
 * signature n'autorise aucune dépense.
 *
 * Adresse de réception vendeur (par réseau) :
 *  - première adresse : active immédiatement après preuve de propriété ;
 *  - remplacement : mot de passe du compte + preuve de propriété, puis délai de
 *    sécurité (RECEIVING_ADDRESS_COOLDOWN_HOURS) pendant lequel l'ancienne adresse
 *    reste active et le vendeur est prévenu (protection contre la substitution) ;
 *  - historique complet et immuable des changements.
 * La correspondance identité KYC ↔ adresse est TRAÇABLE (qui a déclaré quelle
 * adresse, quand, avec quelle preuve) ; elle ne prouve pas à elle seule l'identité
 * du détenteur du wallet.
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { type Hex, concat, isAddress, keccak256, recoverAddress, stringToBytes, toBytes, verifyMessage } from 'viem';
import { NETWORK_FAMILIES, type NetworkFamily } from '@kolis/shared';
import { addHours, addMinutes, db, newId, nowIso } from '../../db/database.ts';
import { randomToken, verifyPassword } from '../../lib/crypto.ts';
import { badRequest, conflict, forbidden, notFound, unauthorized } from '../../lib/errors.ts';
import { audit } from '../../lib/audit.ts';
import { hit } from '../../lib/rateLimit.ts';
import { notify } from '../../lib/events.ts';
import { sendMessage } from '../../lib/mailer.ts';
import { clientIp, validate } from '../../http/core.ts';
import { config } from '../../config.ts';
import { normalizeAddress, sameAddress } from '../../chains/registry.ts';
import { evmHexToTron, isTronAddress } from '../../chains/tron/address.ts';
import { assertContactVerified, assertKycApproved, assertNotRestricted, currentUser, requireUser } from '../auth/userSession.ts';

export const router = Router();
router.use(requireUser);

const FAMILY_LABEL: Record<NetworkFamily, string> = { BSC: 'BNB Smart Chain', TRON: 'TRON' };

function addressSchema() {
  return z
    .object({ family: z.enum(NETWORK_FAMILIES), address: z.string().trim().min(20).max(64) })
    .refine((d) => (d.family === 'BSC' ? isAddress(d.address) : isTronAddress(d.address)), { path: ['address'], message: 'Adresse invalide pour ce réseau.' });
}

/** Message TRON (TronLink signMessageV2) : préfixe propre à TRON, jamais confondu avec EVM. */
export function tronMessageHash(message: string): Hex {
  const bytes = stringToBytes(message);
  return keccak256(concat([toBytes(`\x19TRON Signed Message:\n${bytes.length}`), bytes]));
}

export async function verifyOwnership(family: NetworkFamily, address: string, message: string, signature: Hex): Promise<boolean> {
  try {
    if (family === 'BSC') return await verifyMessage({ address: normalizeAddress('BSC', address) as Hex, message, signature });
    const recovered = await recoverAddress({ hash: tronMessageHash(message), signature });
    return evmHexToTron(recovered) === address;
  } catch {
    return false;
  }
}


/* -------------------------------------------------------------------- Défis */

router.post('/challenge', (req, res) => {
  const u = currentUser(req);
  hit(`wallet-challenge:${u.id}`, 30, 3_600_000);
  const input = validate(addressSchema().and(z.object({ purpose: z.enum(['CONNECT', 'RECEIVING_ADDRESS']) })), req.body);
  const address = normalizeAddress(input.family, input.address);
  const nonce = randomToken(12);
  const expires = addMinutes(10);
  const objet = input.purpose === 'CONNECT' ? 'connexion de wallet' : 'enregistrement de l\'adresse de réception des paiements';
  const message = [
    'KOLIS-BF — preuve de propriété d\'adresse',
    `Objet : ${objet}`,
    `Réseau : ${FAMILY_LABEL[input.family]}`,
    `Adresse : ${address}`,
    `Compte : ${u.row.email}`,
    `Code : ${nonce}`,
    `Expire : ${expires}`,
    'Cette signature ne donne accès à aucun fonds et n\'autorise aucune dépense.'
  ].join('\n');
  const id = newId();
  db().insert('wallet_challenges', { id, user_id: u.id, family: input.family, address, purpose: input.purpose, message, expires_at: expires, created_at: nowIso() });
  res.status(201).json({ challengeId: id, message, expiresAt: expires });
});

async function consumeChallenge(req: Request, challengeId: string, signature: Hex, purpose: 'CONNECT' | 'RECEIVING_ADDRESS') {
  const u = currentUser(req);
  const c = db().one<{ id: string; family: NetworkFamily; address: string; message: string; expires_at: string; used_at: string | null; purpose: string }>(
    'SELECT * FROM wallet_challenges WHERE id = ? AND user_id = ?',
    challengeId,
    u.id
  );
  if (!c || c.purpose !== purpose) throw notFound('Défi de signature introuvable.');
  if (c.used_at) throw conflict('CHALLENGE_USED', 'Ce défi a déjà été utilisé : recommencez.');
  if (c.expires_at <= nowIso()) throw badRequest('CHALLENGE_EXPIRED', 'Défi expiré : recommencez.');
  // Usage unique, même si la signature est invalide (anti-rejeu, anti-force brute).
  db().run('UPDATE wallet_challenges SET used_at = ? WHERE id = ?', nowIso(), c.id);
  if (!(await verifyOwnership(c.family, c.address, c.message, signature))) {
    audit({ actorType: 'USER', actorId: u.id, action: 'WALLET_PROOF_FAILED', resourceType: 'WALLET', resourceId: c.address, result: 'FAILURE', ip: clientIp(req) });
    throw unauthorized('Signature invalide : elle ne correspond pas à cette adresse.');
  }
  return c;
}

const sigSchema = z.string().regex(/^0x[0-9a-fA-F]{130}$/, 'Signature invalide.');

/* -------------------------------------------------------------- Connexions */

router.post('/connect', async (req, res) => {
  const u = currentUser(req);
  const input = validate(z.object({ challengeId: z.string(), signature: sigSchema, walletType: z.string().trim().min(2).max(40) }), req.body);
  const c = await consumeChallenge(req, input.challengeId, input.signature as Hex, 'CONNECT');
  const now = nowIso();
  const existing = db().one<{ id: string }>('SELECT id FROM wallet_connections WHERE user_id = ? AND family = ? AND address = ? AND revoked_at IS NULL', u.id, c.family, c.address);
  let id = existing?.id;
  if (existing) {
    db().run('UPDATE wallet_connections SET last_used_at = ?, wallet_type = ? WHERE id = ?', now, input.walletType, existing.id);
  } else {
    id = newId();
    db().insert('wallet_connections', { id, user_id: u.id, family: c.family, address: c.address, wallet_type: input.walletType, verified_at: now, last_used_at: now, created_at: now });
  }
  audit({ actorType: 'USER', actorId: u.id, action: 'WALLET_CONNECTED', resourceType: 'WALLET', resourceId: id!, newValue: { family: c.family, address: c.address, walletType: input.walletType }, ip: clientIp(req) });
  res.status(existing ? 200 : 201).json({ connection: { id, family: c.family, address: c.address, walletType: input.walletType } });
});

router.delete('/connections/:id', (req, res) => {
  const u = currentUser(req);
  const r = db().run('UPDATE wallet_connections SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL', nowIso(), String(req.params.id), u.id);
  if (!r.changes) throw notFound('Connexion introuvable.');
  audit({ actorType: 'USER', actorId: u.id, action: 'WALLET_DISCONNECTED', resourceType: 'WALLET', resourceId: String(req.params.id), ip: clientIp(req) });
  res.json({ ok: true });
});

/* ---------------------------------------------------- Adresses de réception */

function history(addressId: string, userId: string, action: string, details: string | null, ip: string | null) {
  db().insert('wallet_address_history', { id: newId(), wallet_address_id: addressId, user_id: userId, action, details, ip, created_at: nowIso() });
}

/** Active les adresses dont le délai de sécurité est écoulé (idempotent). */
export function activateDueAddresses(userId?: string): number {
  const now = nowIso();
  const due = db().all<{ id: string; user_id: string; family: NetworkFamily; address: string }>(
    `SELECT id, user_id, family, address FROM wallet_addresses WHERE status = 'PENDING' AND activates_at <= ? ${userId ? 'AND user_id = ?' : ''}`,
    ...(userId ? [now, userId] : [now])
  );
  for (const a of due) {
    db().tx(() => {
      const prev = db().one<{ id: string }>("SELECT id FROM wallet_addresses WHERE user_id = ? AND family = ? AND status = 'ACTIVE'", a.user_id, a.family);
      if (prev) {
        db().run("UPDATE wallet_addresses SET status = 'REVOKED', revoked_at = ? WHERE id = ?", now, prev.id);
        history(prev.id, a.user_id, 'REPLACED', `Remplacée par ${a.address}`, null);
      }
      db().run("UPDATE wallet_addresses SET status = 'ACTIVE' WHERE id = ?", a.id);
      history(a.id, a.user_id, 'ACTIVATED', null, null);
      audit({ actorType: 'SYSTEM', action: 'RECEIVING_ADDRESS_ACTIVATED', resourceType: 'WALLET_ADDRESS', resourceId: a.id, newValue: { family: a.family, address: a.address } });
      notify({ recipientType: 'USER', recipientId: a.user_id, type: 'RECEIVING_ADDRESS_ACTIVATED', title: 'Adresse de réception active', body: `Votre adresse ${FAMILY_LABEL[a.family]} ${a.address} reçoit désormais vos paiements.`, link: '/app/wallets' });
    });
  }
  return due.length;
}

export function activeReceivingAddress(userId: string, family: NetworkFamily): { id: string; address: string } | null {
  activateDueAddresses(userId);
  return db().one<{ id: string; address: string }>("SELECT id, address FROM wallet_addresses WHERE user_id = ? AND family = ? AND status = 'ACTIVE'", userId, family) ?? null;
}

router.post('/receiving', async (req, res) => {
  const u = currentUser(req);
  assertContactVerified(u);
  assertKycApproved(u);
  assertNotRestricted(u);
  hit(`receiving:${u.id}`, 10, 86_400_000);
  const input = validate(z.object({ challengeId: z.string(), signature: sigSchema, label: z.string().trim().max(60).optional(), password: z.string().max(200).optional() }), req.body);
  const c = await consumeChallenge(req, input.challengeId, input.signature as Hex, 'RECEIVING_ADDRESS');
  activateDueAddresses(u.id);
  const active = db().one<{ id: string; address: string }>("SELECT id, address FROM wallet_addresses WHERE user_id = ? AND family = ? AND status = 'ACTIVE'", u.id, c.family);
  if (active && sameAddress(c.family, active.address, c.address)) throw conflict('ALREADY_ACTIVE', 'Cette adresse est déjà votre adresse de réception active.');
  // Ailleurs : la même adresse déclarée par un AUTRE compte est signalée (pas bloquée).
  const sharedWith = db().one<{ n: number }>("SELECT COUNT(DISTINCT user_id) n FROM wallet_addresses WHERE family = ? AND address = ? AND user_id <> ? AND status <> 'REVOKED'", c.family, c.address, u.id)!.n;
  const isReplacement = !!active;
  if (isReplacement) {
    const row = db().one<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', u.id)!;
    if (!input.password || !verifyPassword(input.password, row.password_hash)) throw forbidden('Confirmez le remplacement avec le mot de passe de votre compte.', 'PASSWORD_REQUIRED');
  }
  const now = nowIso();
  const id = newId();
  const activatesAt = isReplacement ? addHours(config.receivingAddressCooldownHours) : now;
  db().tx(() => {
    // Une seule demande en attente par réseau : la précédente est annulée.
    for (const p of db().all<{ id: string }>("SELECT id FROM wallet_addresses WHERE user_id = ? AND family = ? AND status = 'PENDING'", u.id, c.family)) {
      db().run("UPDATE wallet_addresses SET status = 'REVOKED', revoked_at = ? WHERE id = ?", now, p.id);
      history(p.id, u.id, 'REVOKED', 'Remplacée par une nouvelle demande', clientIp(req));
    }
    db().insert('wallet_addresses', {
      id,
      user_id: u.id,
      family: c.family,
      address: c.address,
      label: input.label ?? null,
      status: 'PENDING',
      ownership_verified: 1,
      ownership_signature: input.signature,
      activates_at: activatesAt,
      created_at: now
    });
    history(id, u.id, 'ADDED', sharedWith ? `Adresse également déclarée par ${sharedWith} autre(s) compte(s)` : null, clientIp(req));
    history(id, u.id, 'CONFIRMED', 'Propriété prouvée par signature', clientIp(req));
    audit({
      actorType: 'USER',
      actorId: u.id,
      action: isReplacement ? 'RECEIVING_ADDRESS_CHANGE_REQUESTED' : 'RECEIVING_ADDRESS_ADDED',
      resourceType: 'WALLET_ADDRESS',
      resourceId: id,
      oldValue: active ? { address: active.address } : null,
      newValue: { family: c.family, address: c.address, activatesAt, sharedWithOtherAccounts: sharedWith },
      ip: clientIp(req)
    });
  });
  if (isReplacement) {
    sendMessage({
      channel: 'EMAIL',
      to: u.row.email,
      subject: 'KOLIS-BF — changement de votre adresse de réception',
      body: `Une nouvelle adresse de réception ${FAMILY_LABEL[c.family]} (${c.address}) a été demandée. Elle deviendra active le ${activatesAt}. Si vous n'êtes pas à l'origine de cette demande, annulez-la immédiatement depuis votre espace et changez votre mot de passe.`
    });
    notify({ recipientType: 'USER', recipientId: u.id, type: 'RECEIVING_ADDRESS_CHANGE', title: 'Changement d\'adresse de réception demandé', body: `Nouvelle adresse active le ${activatesAt}. Annulez si vous n'êtes pas à l'origine de cette demande.`, link: '/app/wallets' });
  }
  activateDueAddresses(u.id);
  const status = db().one<{ status: string }>('SELECT status FROM wallet_addresses WHERE id = ?', id)!.status;
  res.status(201).json({ receivingAddress: { id, family: c.family, address: c.address, status, activatesAt } });
});

router.post('/receiving/:id/cancel', (req, res) => {
  const u = currentUser(req);
  const a = db().one<{ id: string; status: string }>('SELECT id, status FROM wallet_addresses WHERE id = ? AND user_id = ?', String(req.params.id), u.id);
  if (!a) throw notFound('Adresse introuvable.');
  if (a.status !== 'PENDING') throw conflict('NOT_PENDING', 'Seule une demande en attente peut être annulée.');
  db().tx(() => {
    db().run("UPDATE wallet_addresses SET status = 'REVOKED', revoked_at = ? WHERE id = ?", nowIso(), a.id);
    history(a.id, u.id, 'REVOKED', 'Annulée par l\'utilisateur', clientIp(req));
    audit({ actorType: 'USER', actorId: u.id, action: 'RECEIVING_ADDRESS_CANCELLED', resourceType: 'WALLET_ADDRESS', resourceId: a.id, ip: clientIp(req) });
  });
  res.json({ ok: true });
});

router.get('/', (req, res) => {
  const u = currentUser(req);
  activateDueAddresses(u.id);
  const connections = db().all<Record<string, unknown>>('SELECT id, family, address, wallet_type, verified_at, last_used_at FROM wallet_connections WHERE user_id = ? AND revoked_at IS NULL ORDER BY last_used_at DESC', u.id);
  const addresses = db().all<Record<string, unknown>>("SELECT id, family, address, label, status, activates_at, created_at, revoked_at FROM wallet_addresses WHERE user_id = ? ORDER BY created_at DESC", u.id);
  const hist = db().all<Record<string, unknown>>(
    'SELECT h.action, h.details, h.created_at, a.family, a.address FROM wallet_address_history h JOIN wallet_addresses a ON a.id = h.wallet_address_id WHERE h.user_id = ? ORDER BY h.created_at DESC LIMIT 50',
    u.id
  );
  res.json({
    connections: connections.map((c) => ({ id: c.id, family: c.family, address: c.address, walletType: c.wallet_type, verifiedAt: c.verified_at, lastUsedAt: c.last_used_at })),
    receivingAddresses: addresses.map((a) => ({ id: a.id, family: a.family, address: a.address, label: a.label, status: a.status, activatesAt: a.activates_at, createdAt: a.created_at, revokedAt: a.revoked_at })),
    history: hist.map((h) => ({ action: h.action, details: h.details, createdAt: h.created_at, family: h.family, address: h.address })),
    cooldownHours: config.receivingAddressCooldownHours
  });
});
