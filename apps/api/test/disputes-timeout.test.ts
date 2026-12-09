/**
 * Instruction d'un litige (demande d'informations, note interne) et expiration du
 * délai d'arbitrage. Fichier séparé : le test avance l'horloge de la chaîne locale
 * de 30 jours, ce qui rendrait caducs les dépôts signés des autres scénarios.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Address } from 'viem';
import { createAdminWithRoles, setupOwner, startServer, type Owner, type TestServer } from './helpers.ts';
import { acct, increaseTime, sendAs, setupLocalBsc } from './chain.ts';
import { BUYER, SELLER, balance, marketSetup, payOnChain } from './market.ts';
import { db } from '../src/db/database.ts';
import { unregisterAllNetworks } from '../src/chains/registry.ts';

let srv: TestServer;
let net: Awaited<ReturnType<typeof setupLocalBsc>>;
let owner: Owner;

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

describe('Instruction du litige et expiration du délai d\'arbitrage', () => {
  test('demande d\'informations, note interne invisible des parties, remboursement automatique à l\'expiration', async () => {
    const { buyer, seller, o, p } = await fundedOrder();
    const escrow = p.escrowAddress as Address;
    const total = BigInt(p.approveAmount);
    const open = await buyer.client.post(`/api/orders/${o.id}/dispute`, { reason: 'NOT_AS_DESCRIBED', description: 'Le panneau reçu fait 100 W et non 200 W comme annoncé.' });
    assert.equal(open.status, 201, JSON.stringify(open.body));
    const disputeId = open.body.dispute.id;
    const [ref, evidenceHash] = open.body.chainAction.args;
    const dtx = await sendAs(BUYER, escrow, 'KolisEscrowBSC', 'openDispute', [ref, evidenceHash]);
    assert.equal((await buyer.client.post(`/api/orders/${o.id}/tx`, { txHash: dtx })).body.order.status, 'DISPUTED');

    const agent = await createAdminWithRoles(srv.base, owner, ['disputes']);
    const support = await createAdminWithRoles(srv.base, owner, ['support']);
    // Demande d'informations : droit disputes.manage, message motivé, notification ciblée.
    assert.equal((await support.client.post(`/admin-api/disputes/${disputeId}/request-info`, { to: 'SELLER', message: 'Merci de fournir la fiche technique.' })).status, 403);
    assert.equal((await agent.client.post(`/admin-api/disputes/${disputeId}/request-info`, { to: 'SELLER', message: 'court' })).status, 400);
    const ri = await agent.client.post(`/admin-api/disputes/${disputeId}/request-info`, { to: 'SELLER', message: 'Merci de fournir la fiche technique et une photo de l\'étiquette du panneau.' });
    assert.equal(ri.status, 200, JSON.stringify(ri.body));
    const sellerView = (await seller.client.get(`/api/disputes/${disputeId}`)).body.dispute;
    assert.equal(sellerView.status, 'INFO_REQUESTED');
    assert.ok(sellerView.timeline.some((e: { type: string }) => e.type === 'INFO_REQUESTED'));
    const sellerNotifs = (await seller.client.get('/api/notifications')).body.items;
    assert.ok(sellerNotifs.some((n: { type: string }) => n.type === 'DISPUTE_INFO_REQUESTED'));
    assert.ok(!(await buyer.client.get('/api/notifications')).body.items.some((n: { type: string }) => n.type === 'DISPUTE_INFO_REQUESTED'), 'seul le vendeur est sollicité');

    // Note interne : visible côté supervision uniquement.
    const note = 'Vendeur déjà signalé deux fois pour des puissances surévaluées.';
    assert.equal((await agent.client.post(`/admin-api/disputes/${disputeId}/notes`, { note })).status, 201);
    const adminView = (await agent.client.get(`/admin-api/disputes/${disputeId}`)).body.dispute;
    assert.ok(adminView.timeline.some((e: { type: string; message: string }) => e.type === 'ADMIN_NOTE' && e.message === note));
    for (const party of [buyer, seller]) {
      const view = await party.client.get(`/api/disputes/${disputeId}`);
      assert.ok(!JSON.stringify(view.body).includes(note), 'la note interne n\'est jamais renvoyée aux parties');
    }
    assert.equal(db().one<{ n: number }>("SELECT COUNT(*) n FROM audit_logs WHERE action = 'DISPUTE_NOTE_ADDED' AND resource_id = ?", disputeId)!.n, 1);

    // Sans décision dans le délai : n'importe qui peut déclencher le remboursement, mais pas avant l'échéance.
    await assert.rejects(sendAs(12, escrow, 'KolisEscrowBSC', 'refundOnDisputeTimeout', [ref]));
    await increaseTime(30 * 86_400 + 1);
    const buyerBefore = await balance(net.usdt, acct(BUYER).address);
    const sellerBefore = await balance(net.usdt, acct(SELLER).address);
    const t = await sendAs(12, escrow, 'KolisEscrowBSC', 'refundOnDisputeTimeout', [ref]);
    const sync = await agent.client.post(`/admin-api/disputes/${disputeId}/sync-tx`, { txHash: t });
    assert.equal(sync.status, 200, JSON.stringify(sync.body));
    assert.equal((await balance(net.usdt, acct(BUYER).address)) - buyerBefore, total, 'acheteur remboursé du total, frais compris');
    assert.equal(await balance(net.usdt, acct(SELLER).address), sellerBefore);
    const final = (await buyer.client.get(`/api/orders/${o.id}`)).body.order;
    assert.equal(final.status, 'REFUNDED');
    assert.equal(final.transaction.escrowStatus, 'REFUNDED');
    assert.equal((await buyer.client.get(`/api/disputes/${disputeId}`)).body.dispute.status, 'CLOSED');
    const refund = db().one<{ reason: string; status: string; tx_hash: string }>('SELECT reason, status, tx_hash FROM refunds WHERE order_id = ?', o.id)!;
    assert.equal(refund.reason, 'Délai d\'arbitrage expiré');
    assert.equal(refund.status, 'COMPLETED');
    assert.equal(refund.tx_hash.toLowerCase(), t.toLowerCase());
    // Rejouer la même transaction ne crée pas de doublon.
    await agent.client.post(`/admin-api/disputes/${disputeId}/sync-tx`, { txHash: t });
    assert.equal(db().one<{ n: number }>('SELECT COUNT(*) n FROM refunds WHERE order_id = ?', o.id)!.n, 1);
  });
});
