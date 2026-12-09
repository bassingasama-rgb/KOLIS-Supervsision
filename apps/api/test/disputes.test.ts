import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Address } from 'viem';
import { createAdminWithRoles, fakePng, registerUser, setupOwner, startServer, totpNow, type Owner, type TestServer } from './helpers.ts';
import { acct, increaseTime, sendAs, setupLocalBsc } from './chain.ts';
import { BUYER, SELLER, balance, marketSetup, payOnChain } from './market.ts';
import { db } from '../src/db/database.ts';
import { unregisterAllNetworks } from '../src/chains/registry.ts';

let srv: TestServer;
let net: Awaited<ReturnType<typeof setupLocalBsc>>;
let owner: Owner;
const ARBITERS = [4, 5, 6] as const;

before(async () => {
  srv = await startServer();
  unregisterAllNetworks();
  net = await setupLocalBsc();
  owner = await setupOwner(srv.base);
});
after(() => srv.close());

/** Commande payée et sécurisée dans le séquestre local. */
async function fundedOrder() {
  const m = await marketSetup(srv.base);
  const o = (await m.buyer.client.post('/api/orders', { listingId: m.listing.id, quantity: 1, shippingAddress: 'Koudougou' })).body.order;
  const p = (await m.buyer.client.post(`/api/orders/${o.id}/payment`, { asset: 'USDT_BEP20', buyerAddress: acct(BUYER).address })).body.payment;
  const r = await m.buyer.client.post(`/api/orders/${o.id}/tx`, { txHash: await payOnChain(p) });
  assert.equal(r.body.order.status, 'FUNDS_SECURED');
  return { ...m, o, p };
}

describe('Messagerie par commande', () => {
  test('parties uniquement, chiffrée au repos, pièces jointes privées', async () => {
    const { buyer, seller, o } = await fundedOrder();
    const sent = await buyer.client.post(`/api/orders/${o.id}/messages`, { body: 'Bonjour, quand expédiez-vous ?', attachment: { name: 'facture.png', data: fakePng() } });
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    assert.equal((await buyer.client.post(`/api/orders/${o.id}/messages`, { body: '   ' })).body.error?.code, 'EMPTY_MESSAGE');

    const read = await seller.client.get(`/api/orders/${o.id}/messages`);
    assert.equal(read.status, 200);
    assert.match(read.body.encryption, /pas de chiffrement de bout en bout/);
    const m = read.body.messages[0];
    assert.equal(m.body, 'Bonjour, quand expédiez-vous ?');
    assert.equal(m.attachment.name, 'facture.png');
    const stored = db().one<{ body_enc: string }>('SELECT body_enc FROM messages WHERE id = ?', m.id)!;
    assert.ok(!stored.body_enc.includes('expédiez'), 'corps chiffré en base');
    assert.throws(() => db().run('DELETE FROM messages WHERE id = ?', m.id), /IMMUTABLE/);

    const file = await seller.client.get(`/api/orders/${o.id}/messages/attachments/${m.attachment.id}`);
    assert.equal(file.status, 200);
    const outsider = await registerUser(srv.base);
    assert.equal((await outsider.client.get(`/api/orders/${o.id}/messages`)).status, 404, 'un tiers ne voit pas la conversation');
    assert.equal((await outsider.client.get(`/api/orders/${o.id}/messages/attachments/${m.attachment.id}`)).status, 404);
    const notif = await seller.client.get('/api/notifications');
    assert.ok(notif.body.items.some((n: { type: string }) => n.type === 'MESSAGE_RECEIVED'));
  });
});

describe('Litige arbitré : double validation hors chaîne, quorum en chaîne, appel', () => {
  test('les fonds restent dans le séquestre d\'origine jusqu\'à l\'exécution par le contrat', async () => {
    const { buyer, seller, o, p } = await fundedOrder();
    const escrow = p.escrowAddress as Address;
    const total = BigInt(p.approveAmount);
    const held = await balance(net.usdt, escrow); // le séquestre détient aussi d'autres commandes

    // 1. Ouverture du dossier : le serveur renvoie l'appel à signer pour BLOQUER les fonds.
    const open = await buyer.client.post(`/api/orders/${o.id}/dispute`, {
      reason: 'NOT_RECEIVED',
      description: 'Colis jamais reçu malgré le statut expédié depuis dix jours.',
      attachment: { name: 'capture.png', data: fakePng() }
    });
    assert.equal(open.status, 201, JSON.stringify(open.body));
    const disputeId = open.body.dispute.id;
    assert.equal(open.body.chainAction.function, 'openDispute');
    assert.match(open.body.warning, /libération automatique reste possible/);
    assert.equal((await seller.client.post(`/api/orders/${o.id}/dispute`, { reason: 'OTHER', description: 'Second litige sur la même commande.' })).body.error?.code, 'DISPUTE_EXISTS');

    const disputesA = await createAdminWithRoles(srv.base, owner, ['disputes']);
    const disputesB = await createAdminWithRoles(srv.base, owner, ['disputes']);
    const finance = await createAdminWithRoles(srv.base, owner, ['transactions']);

    // Tant que le contrat n'a pas enregistré le litige, aucune décision exécutable.
    const early = await disputesA.client.post(`/admin-api/disputes/${disputeId}/decisions`, { buyerBps: 7000, justification: 'Proposition prématurée avant enregistrement en chaîne du litige.', stepUpCode: totpNow(disputesA.secret, 1) });
    assert.equal(early.body.error?.code, 'NOT_DISPUTED_ONCHAIN');

    // 2. L'acheteur signe openDispute depuis SON wallet ; le backend vérifie l'événement.
    const [ref, evidenceHash] = open.body.chainAction.args;
    const dtx = await sendAs(BUYER, escrow, 'KolisEscrowBSC', 'openDispute', [ref, evidenceHash]);
    const synced = await buyer.client.post(`/api/orders/${o.id}/tx`, { txHash: dtx });
    assert.equal(synced.body.order.status, 'DISPUTED');
    assert.equal(synced.body.order.transaction.escrowStatus, 'DISPUTED');
    assert.equal(await balance(net.usdt, escrow), held, 'fonds toujours dans le séquestre d\'origine');
    assert.equal(db().one<{ n: number }>("SELECT COUNT(*) AS n FROM disputes WHERE order_id = ?", o.id)!.n, 1, 'pas de doublon de dossier');

    // 3. Réponse du vendeur : preuve immuable, dossier en examen.
    const ev = await seller.client.post(`/api/disputes/${disputeId}/evidence`, { text: 'Bordereau d\'expédition joint, colis remis au transporteur.', attachment: { name: 'bordereau.pdf', data: Buffer.from('%PDF-1.4 bordereau test').toString('base64') } });
    assert.equal(ev.status, 201, JSON.stringify(ev.body));
    assert.equal(ev.body.dispute.status, 'UNDER_REVIEW');
    assert.equal(ev.body.dispute.evidence.length, 2);
    assert.throws(() => db().run("UPDATE dispute_evidence SET text = 'modifié' WHERE dispute_id = ?", disputeId), /IMMUTABLE_EVIDENCE/);
    const outsider = await registerUser(srv.base);
    assert.equal((await outsider.client.get(`/api/disputes/${disputeId}`)).status, 404);

    // 4. Consultation administrative : permission + justification, journalisée.
    assert.equal((await finance.client.get(`/admin-api/disputes/${disputeId}`)).status, 403);
    const detail = await disputesA.client.get(`/admin-api/disputes/${disputeId}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.dispute.evidenceCount, 2);
    assert.equal(detail.body.dispute.evidence, undefined, 'contenu des preuves non inclus sans consultation justifiée');
    assert.equal((await disputesA.client.post(`/admin-api/disputes/${disputeId}/consult`, {})).status, 400);
    const consult = await disputesA.client.post(`/admin-api/disputes/${disputeId}/consult`, { justification: 'Instruction du litige NOT_RECEIVED' });
    assert.equal(consult.body.evidence.length, 2);
    assert.equal(consult.body.messages.length, 0);
    const audited = db().one<{ justification: string }>("SELECT justification FROM audit_logs WHERE action = 'DISPUTE_EVIDENCE_CONSULTED' AND resource_id = ?", disputeId);
    assert.equal(audited?.justification, 'Instruction du litige NOT_RECEIVED');
    const file = await disputesA.client.get(`/admin-api/disputes/${disputeId}/evidence/${consult.body.evidence[1].id}/file`);
    assert.equal(file.status, 200);
    assert.equal((await disputesA.client.post(`/admin-api/disputes/${disputeId}/assign`, {})).status, 200);

    // 5. Décision : proposée par A, validée par B (jamais par A lui-même).
    const noCode = await disputesA.client.post(`/admin-api/disputes/${disputeId}/decisions`, { buyerBps: 7000, justification: 'Preuve d\'expédition partielle, colis non suivi jusqu\'au bout.' });
    assert.equal(noCode.body.error?.code, 'STEP_UP_REQUIRED', 'double authentification exigée');
    const prop = await disputesA.client.post(`/admin-api/disputes/${disputeId}/decisions`, { buyerBps: 7000, justification: 'Preuve d\'expédition partielle, colis non suivi jusqu\'au bout.', stepUpCode: totpNow(disputesA.secret, 1) });
    assert.equal(prop.status, 201, JSON.stringify(prop.body));
    const d1 = prop.body.decision;
    assert.match(d1.rulingHash, /^0x[0-9a-f]{64}$/);
    assert.equal((await disputesA.client.post(`/admin-api/disputes/${disputeId}/decisions/${d1.id}/approve`, {})).body.error?.code, 'SAME_ADMIN');
    const approve = await disputesB.client.post(`/admin-api/disputes/${disputeId}/decisions/${d1.id}/approve`, { stepUpCode: totpNow(disputesB.secret, 1) });
    assert.equal(approve.status, 200, JSON.stringify(approve.body));
    assert.equal(approve.body.decision.status, 'APPROVED');
    assert.deepEqual(approve.body.chain.steps[0].args, [ref, 7000, d1.rulingHash]);
    assert.equal(await balance(net.usdt, escrow), held, 'la validation administrative ne déplace aucun fonds');

    // 6. Quorum en chaîne (2 arbitres distincts, depuis leurs propres wallets).
    for (const i of ARBITERS.slice(0, 2)) {
      const t = await sendAs(i, escrow, 'KolisEscrowBSC', 'approveRuling', [ref, 7000, d1.rulingHash]);
      assert.equal((await disputesA.client.post(`/admin-api/disputes/${disputeId}/sync-tx`, { txHash: t })).body.status, 'CONFIRMED');
    }
    assert.equal((await buyer.client.get(`/api/disputes/${disputeId}`)).body.dispute.status, 'DECISION_RENDERED');

    // 7. Le vendeur fait appel pendant le délai : nouveau tour, quorum renforcé.
    const ap = await sendAs(SELLER, escrow, 'KolisEscrowBSC', 'appeal', [ref]);
    await seller.client.post(`/api/orders/${o.id}/tx`, { txHash: ap });
    const afterAppeal = (await disputesA.client.get(`/admin-api/disputes/${disputeId}`)).body;
    assert.equal(afterAppeal.dispute.status, 'UNDER_REVIEW');
    assert.equal(afterAppeal.decisions[0].status, 'APPEALED');

    // 8. Second tour : remboursement intégral. A est encore en mode élevé (5 min) : pas de nouveau code.
    const prop2 = await disputesA.client.post(`/admin-api/disputes/${disputeId}/decisions`, { buyerBps: 10_000, justification: 'En appel : aucune preuve de remise au destinataire, remboursement intégral.' });
    assert.equal(prop2.status, 201, JSON.stringify(prop2.body));
    assert.equal(prop2.body.decision.round, 2);
    const ap2 = await disputesB.client.post(`/admin-api/disputes/${disputeId}/decisions/${prop2.body.decision.id}/approve`, {});
    assert.equal(ap2.status, 200, JSON.stringify(ap2.body));
    assert.equal((await buyer.client.get(`/api/orders/${o.id}`)).body.order.status, 'REFUND_IN_PROGRESS');

    const h2 = prop2.body.decision.rulingHash;
    const two = await sendAs(ARBITERS[0], escrow, 'KolisEscrowBSC', 'approveRuling', [ref, 10_000, h2]);
    await sendAs(ARBITERS[1], escrow, 'KolisEscrowBSC', 'approveRuling', [ref, 10_000, h2]);
    await disputesA.client.post(`/admin-api/disputes/${disputeId}/sync-tx`, { txHash: two });
    assert.notEqual((await buyer.client.get(`/api/disputes/${disputeId}`)).body.dispute.status, 'DECISION_RENDERED', 'en appel, 2 signatures ne suffisent plus');
    const third = await sendAs(ARBITERS[2], escrow, 'KolisEscrowBSC', 'approveRuling', [ref, 10_000, h2]);
    await disputesA.client.post(`/admin-api/disputes/${disputeId}/sync-tx`, { txHash: third });
    assert.equal((await buyer.client.get(`/api/disputes/${disputeId}`)).body.dispute.status, 'DECISION_RENDERED');

    // 9. Exécution par le contrat après le délai d'appel.
    await increaseTime(3 * 86_400 + 1);
    const buyerBefore = await balance(net.usdt, acct(BUYER).address);
    const exec = await sendAs(12, escrow, 'KolisEscrowBSC', 'executeRuling', [ref]);
    await disputesA.client.post(`/admin-api/disputes/${disputeId}/sync-tx`, { txHash: exec });
    assert.equal((await balance(net.usdt, acct(BUYER).address)) - buyerBefore, total, 'acheteur remboursé du total, frais compris');
    assert.equal(await balance(net.usdt, escrow), held - total, 'seule cette commande quitte le séquestre');
    const final = (await buyer.client.get(`/api/orders/${o.id}`)).body.order;
    assert.equal(final.status, 'REFUNDED');
    assert.equal(final.transaction.escrowStatus, 'REFUNDED');
    const closed = (await buyer.client.get(`/api/disputes/${disputeId}`)).body.dispute;
    assert.equal(closed.status, 'CLOSED');
    assert.ok(closed.decisions.some((x: { status: string }) => x.status === 'EXECUTED'));
    assert.equal((await seller.client.post(`/api/disputes/${disputeId}/evidence`, { text: 'Trop tard.' })).body.error?.code, 'DISPUTE_CLOSED');
  });
});
