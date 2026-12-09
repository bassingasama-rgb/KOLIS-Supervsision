import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Address, Hex } from 'viem';
import { Client, fakePng, startServer, verifiedUser, type TestServer } from './helpers.ts';
import { acct, increaseTime, sendAs, setupLocalBsc } from './chain.ts';
import { BUYER, SELLER, balance, marketSetup, payOnChain, proveAddress } from './market.ts';
import { db } from '../src/db/database.ts';
import { unregisterAllNetworks } from '../src/chains/registry.ts';

let srv: TestServer;
let net: Awaited<ReturnType<typeof setupLocalBsc>>;

before(async () => {
  srv = await startServer();
  unregisterAllNetworks();
  net = await setupLocalBsc();
});
after(() => srv.close());

const marketplaceSetup = (sellerAccount = SELLER) => marketSetup(srv.base, sellerAccount);

describe('Commande de bout en bout sur chaîne locale (BSC simulée)', () => {
  test('annonce, commande, paiement en séquestre, expédition, confirmation, libération', async () => {
    const { seller, buyer, listing } = await marketplaceSetup();
    // Recherche plein texte publique.
    const search = await new Client(srv.base).get('/api/listings?q=solaire');
    assert.ok(search.body.items.some((i: { id: string }) => i.id === listing.id));
    assert.equal(listing.priceUsdCents, 2500, '15 000 FCFA au taux 600 = 25,00 USD');

    const order = await buyer.client.post('/api/orders', { listingId: listing.id, quantity: 1, shippingAddress: 'Secteur 15, Ouagadougou' });
    assert.equal(order.status, 201, JSON.stringify(order.body));
    const o = order.body.order;
    assert.equal(o.subtotalUsdCents, 2500);
    assert.equal(o.feeUsdCents, 100, 'frais 1,00 au-delà de 10,00 (grille historique)');
    assert.equal(o.totalUsdCents, 2600);
    assert.equal((await seller.client.get(`/api/listings/${listing.id}`)).body.listing.quantity, 2, 'stock réservé');

    const assets = (await buyer.client.get('/api/orders/payment-assets/available')).body.assets;
    assert.deepEqual(assets.map((a: { asset: string }) => a.asset), ['USDT_BEP20', 'USDC_BEP20', 'USDT_TRC20']);
    assert.equal(assets.find((a: { asset: string }) => a.asset === 'USDT_TRC20').available, false, 'aucun séquestre TRON configuré dans ce test');

    const unverified = await buyer.client.post(`/api/orders/${o.id}/payment`, { asset: 'USDT_BEP20', buyerAddress: acct(8).address });
    assert.equal(unverified.body.error?.code, 'WALLET_NOT_VERIFIED');
    const prep = await buyer.client.post(`/api/orders/${o.id}/payment`, { asset: 'USDT_BEP20', buyerAddress: acct(BUYER).address });
    assert.equal(prep.status, 201, JSON.stringify(prep.body));
    const p = prep.body.payment;
    assert.equal(p.approveAmount, (2600n * 10n ** 16n).toString(), 'montant exact en unités de base (18 décimales)');
    assert.equal(p.sellerAddress.toLowerCase(), acct(SELLER).address.toLowerCase());
    assert.match(p.warning, /exclusivement sur le réseau BNB Smart Chain/);
    assert.equal(p.isTestToken, true);
    assert.equal((await seller.client.post(`/api/orders/${o.id}/payment`, { asset: 'USDT_BEP20', buyerAddress: acct(BUYER).address })).status, 403);

    const txHash = await payOnChain(p);
    const conf = await buyer.client.post(`/api/orders/${o.id}/tx`, { txHash });
    assert.equal(conf.body.status, 'CONFIRMED', JSON.stringify(conf.body));
    assert.equal(conf.body.order.status, 'FUNDS_SECURED');
    assert.equal(conf.body.order.transaction.escrowStatus, 'FUNDED');
    assert.equal(conf.body.order.transaction.paymentStatus, 'CONFIRMED');
    assert.equal(await balance(net.usdt, net.escrowAddress as Address), 2600n * 10n ** 16n, 'fonds DANS le contrat');
    // Rejeu de la même transaction : aucun effet double.
    const again = await buyer.client.post(`/api/orders/${o.id}/tx`, { txHash });
    assert.equal(again.body.newEvents, 0);

    // Le vendeur expédie ; l'acheteur ne peut pas jouer le rôle du vendeur.
    assert.equal((await buyer.client.post(`/api/orders/${o.id}/delivery`, { status: 'SHIPPED', trackingNumber: 'X' })).status, 403);
    assert.equal((await seller.client.post(`/api/orders/${o.id}/delivery`, { status: 'SHIPPED' })).body.error?.code, 'TRACKING_REQUIRED');
    assert.equal((await seller.client.post(`/api/orders/${o.id}/delivery`, { status: 'SHIPPED', carrier: 'Transporteur local', trackingNumber: 'OUA-123' })).status, 200);
    const delivered = await seller.client.post(`/api/orders/${o.id}/delivery`, { status: 'DELIVERED' });
    assert.equal(delivered.body.order.status, 'AWAITING_CONFIRMATION');
    assert.ok(delivered.body.order.actions.includes('CONFIRM_RECEIPT') === false, 'actions calculées pour le vendeur');
    const buyerView = (await buyer.client.get(`/api/orders/${o.id}`)).body.order;
    assert.ok(buyerView.actions.includes('CONFIRM_RECEIPT'));

    // L'acheteur confirme EN CHAÎNE depuis son wallet ; le backend vérifie.
    const confirmTx = await sendAs(BUYER, net.escrowAddress as Address, 'KolisEscrowBSC', 'confirmReceipt', [p.orderRef]);
    const done = await buyer.client.post(`/api/orders/${o.id}/tx`, { txHash: confirmTx });
    assert.equal(done.body.order.status, 'COMPLETED', JSON.stringify(done.body.order.events.slice(-3)));
    assert.equal(done.body.order.transaction.escrowStatus, 'RELEASED');
    assert.equal(await balance(net.usdt, acct(SELLER).address), 2500n * 10n ** 16n, 'vendeur : prix intégral');
    assert.equal(db().one<{ status: string }>('SELECT status FROM fees WHERE order_id = ?', o.id)!.status, 'COLLECTED');
    const types = done.body.order.events.map((e: { type: string }) => e.type);
    for (const t of ['ORDER_CREATED', 'STATUS_AWAITING_PAYMENT', 'PAYMENT_CONFIRMED', 'STATUS_FUNDS_SECURED', 'STATUS_SHIPPED', 'STATUS_AWAITING_CONFIRMATION', 'STATUS_COMPLETED']) {
      assert.ok(types.includes(t), `événement ${t} présent`);
    }
    assert.throws(() => db().run('DELETE FROM transaction_events WHERE order_id = ?', o.id), /IMMUTABLE/);
  });

  test('transaction sans rapport ou falsifiée : refusée', async () => {
    const { buyer, listing } = await marketplaceSetup();
    const o = (await buyer.client.post('/api/orders', { listingId: listing.id, quantity: 1, shippingAddress: 'Bobo-Dioulasso' })).body.order;
    await buyer.client.post(`/api/orders/${o.id}/payment`, { asset: 'USDC_BEP20', buyerAddress: acct(BUYER).address });
    const unrelated = await sendAs(BUYER, net.usdt, 'KolisTestStablecoin', 'faucet', [acct(BUYER).address, 1n]);
    const r = await buyer.client.post(`/api/orders/${o.id}/tx`, { txHash: unrelated });
    assert.equal(r.body.error?.code, 'TX_NOT_RELATED');
    const fake = await buyer.client.post(`/api/orders/${o.id}/tx`, { txHash: `0x${'ab'.repeat(32)}` });
    assert.equal(fake.body.status, 'PENDING', 'hash inconnu : rien n\'est considéré comme payé');
    assert.equal((await buyer.client.get(`/api/orders/${o.id}`)).body.order.status, 'AWAITING_PAYMENT');
  });

  test('litige ouvert en chaîne : fonds bloqués, reflétés dans la base', async () => {
    const { buyer, seller, listing } = await marketplaceSetup();
    const o = (await buyer.client.post('/api/orders', { listingId: listing.id, quantity: 1, shippingAddress: 'Koudougou' })).body.order;
    const p = (await buyer.client.post(`/api/orders/${o.id}/payment`, { asset: 'USDT_BEP20', buyerAddress: acct(BUYER).address })).body.payment;
    await buyer.client.post(`/api/orders/${o.id}/tx`, { txHash: await payOnChain(p) });
    const dtx = await sendAs(BUYER, p.escrowAddress, 'KolisEscrowBSC', 'openDispute', [p.orderRef, `0x${'11'.repeat(32)}`]);
    const r = await buyer.client.post(`/api/orders/${o.id}/tx`, { txHash: dtx });
    assert.equal(r.body.order.status, 'DISPUTED');
    assert.equal(r.body.order.transaction.escrowStatus, 'DISPUTED');
    assert.ok(r.body.order.dispute?.onchainOpened);
    // Le vendeur rembourse volontairement : acheteur remboursé, frais compris.
    const before = await balance(net.usdt, acct(BUYER).address);
    const rtx = await sendAs(SELLER, p.escrowAddress, 'KolisEscrowBSC', 'refundBySeller', [p.orderRef]);
    const fin = await seller.client.post(`/api/orders/${o.id}/tx`, { txHash: rtx });
    assert.equal(fin.body.order.status, 'REFUNDED');
    assert.equal((await balance(net.usdt, acct(BUYER).address)) - before, BigInt(p.approveAmount));
    assert.equal(db().one<{ status: string }>('SELECT status FROM disputes WHERE order_id = ?', o.id)!.status, 'CLOSED');
  });

  test('annulation avant paiement : stock restitué ; règles de commande', async () => {
    const { buyer, seller, listing } = await marketplaceSetup();
    assert.equal((await seller.client.post('/api/orders', { listingId: listing.id, quantity: 1, shippingAddress: 'x x x x x' })).body.error?.code, 'OWN_LISTING');
    assert.equal((await buyer.client.post('/api/orders', { listingId: listing.id, quantity: 99, shippingAddress: 'Ouaga centre' })).body.error?.code, 'OUT_OF_STOCK');
    const o = (await buyer.client.post('/api/orders', { listingId: listing.id, quantity: 2, shippingAddress: 'Ouaga centre' })).body.order;
    assert.equal((await buyer.client.get(`/api/listings/${listing.id}`)).body.listing.quantity, 1);
    const c = await buyer.client.post(`/api/orders/${o.id}/cancel`, { reason: 'Je me suis trompé de modèle' });
    assert.equal(c.body.order.status, 'CANCELLED');
    assert.equal((await buyer.client.get(`/api/listings/${listing.id}`)).body.listing.quantity, 3);
    const other = await verifiedUser(srv.base, 'Curieux');
    assert.equal((await other.client.get(`/api/orders/${o.id}`)).status, 404, 'un tiers ne voit pas la commande');
  });

  test('adresse de réception : remplacement soumis au mot de passe et au délai de sécurité', async () => {
    const seller = await verifiedUser(srv.base, 'Vendeur');
    assert.equal((await proveAddress(seller.client, 7, 'RECEIVING_ADDRESS')).body.receivingAddress.status, 'ACTIVE');
    const noPwd = await proveAddress(seller.client, 9, 'RECEIVING_ADDRESS');
    assert.equal(noPwd.body.error?.code, 'PASSWORD_REQUIRED');
    const rep = await proveAddress(seller.client, 9, 'RECEIVING_ADDRESS', { password: seller.password });
    assert.equal(rep.status, 201, JSON.stringify(rep.body));
    assert.equal(rep.body.receivingAddress.status, 'PENDING');
    const w = (await seller.client.get('/api/wallets')).body;
    assert.equal(w.receivingAddresses.find((a: { status: string }) => a.status === 'ACTIVE').address, acct(7).address, 'l\'ancienne adresse reste active pendant le délai');
    assert.ok(w.history.some((h: { action: string }) => h.action === 'ADDED'));
    // Mauvaise signature : refusée.
    const ch = await seller.client.post('/api/wallets/challenge', { family: 'BSC', address: acct(10).address, purpose: 'CONNECT' });
    const bad = await seller.client.post('/api/wallets/connect', { challengeId: ch.body.challengeId, signature: await acct(11).signMessage({ message: ch.body.message }), walletType: 'MetaMask' });
    assert.equal(bad.status, 401);
    const reuse = await seller.client.post('/api/wallets/connect', { challengeId: ch.body.challengeId, signature: await acct(10).signMessage({ message: ch.body.message }), walletType: 'MetaMask' });
    assert.equal(reuse.body.error?.code, 'CHALLENGE_USED', 'défi à usage unique');
  });

  test('publication réservée aux vendeurs vérifiés ; images publiques', async () => {
    const { registerUser } = await import('./helpers.ts');
    const u = await registerUser(srv.base);
    const cats = (await u.client.get('/api/categories')).body.categories;
    const base = { title: 'Sac en cuir artisanal', description: 'Sac en cuir tanné à la main par des artisans de Ouagadougou.', kind: 'PRODUCT', categoryId: cats[0].id, priceXof: 12000, quantity: 1, city: 'Ouagadougou' };
    assert.equal((await u.client.post('/api/my/listings', { ...base, publish: true })).body.error?.code, 'KYC_REQUIRED');
    const draft = await u.client.post('/api/my/listings', base);
    assert.equal(draft.body.listing.status, 'DRAFT');
    assert.equal((await new Client(srv.base).get(`/api/listings/${draft.body.listing.id}`)).status, 404, 'brouillon invisible au public');
    assert.equal((await u.client.post('/api/my/listings', { ...base, priceXof: 500 })).body.error?.code, 'PRICE_TOO_LOW');
    const img = await u.client.post(`/api/my/listings/${draft.body.listing.id}/images`, { image: fakePng() });
    assert.equal(img.status, 201);
    const pubImg = await fetch(`${srv.base}${img.body.images[0].url}`);
    assert.equal(pubImg.status, 200);
  });
});

describe('Indexeur de chaîne et supervision des séquestres', () => {
  test('un paiement jamais soumis par le frontend est repris par l\'indexeur, sans doublon', async () => {
    const { indexBscNetwork } = await import('../src/workers/index.ts');
    const { setupOwner, createAdminWithRoles } = await import('./helpers.ts');
    await indexBscNetwork(net); // rattrape l'historique des tests précédents
    const { buyer, listing } = await marketplaceSetup();
    const o = (await buyer.client.post('/api/orders', { listingId: listing.id, quantity: 1, shippingAddress: 'Fada N\'Gourma' })).body.order;
    const p = (await buyer.client.post(`/api/orders/${o.id}/payment`, { asset: 'USDC_BEP20', buyerAddress: acct(BUYER).address })).body.payment;
    const txHash = await payOnChain(p); // l'acheteur ferme son navigateur : aucun hash soumis
    assert.equal((await buyer.client.get(`/api/orders/${o.id}`)).body.order.status, 'AWAITING_PAYMENT');
    assert.equal(await indexBscNetwork(net), 1, 'un nouveau journal (Deposited)');
    assert.equal(await indexBscNetwork(net), 0, 'second passage : rien de nouveau');
    const after = (await buyer.client.get(`/api/orders/${o.id}`)).body.order;
    assert.equal(after.status, 'FUNDS_SECURED');
    assert.equal(after.transaction.escrowStatus, 'FUNDED');
    // Soumission tardive du même hash : aucun effet double.
    assert.equal((await buyer.client.post(`/api/orders/${o.id}/tx`, { txHash })).body.newEvents, 0);
    const cursor = db().one<{ last_block: number; last_error: string | null }>('SELECT last_block, last_error FROM indexer_cursors WHERE network_id = ?', net.id)!;
    assert.equal(cursor.last_error, null);

    const owner = await setupOwner(srv.base);
    const tx = await createAdminWithRoles(srv.base, owner, ['transactions']);
    const summary = (await tx.client.get('/admin-api/transactions/escrows/summary')).body;
    const usdc = summary.items.find((i: { asset: string }) => i.asset === 'USDC_BEP20');
    assert.ok(BigInt(usdc.fundedBaseUnits) >= BigInt(p.approveAmount), 'montants en unités de base (chaînes BigInt)');
    const list = await tx.client.get(`/admin-api/transactions?search=${o.reference}`);
    assert.equal(list.body.total, 1);
    const detail = (await tx.client.get(`/admin-api/transactions/${o.id}`)).body;
    assert.equal(detail.transaction.escrowStatus, 'FUNDED');
    assert.ok(detail.chainEvents.some((e: { event: string }) => e.event === 'Deposited'));
    assert.equal(detail.payments[0].status, 'CONFIRMED');
    // Aucune route d'action financière côté administration.
    for (const path of ['release', 'refund', 'withdraw']) {
      assert.equal((await tx.client.post(`/admin-api/transactions/${o.id}/${path}`, {})).status, 404);
    }
  });
});


// Doit rester en dernier : avance l'horloge de la chaîne locale de plusieurs semaines.
describe('Libération automatique', () => {
  test('après la période de protection, n\'importe qui peut déclencher la libération', async () => {
    const { buyer, listing } = await marketplaceSetup();
    const o = (await buyer.client.post('/api/orders', { listingId: listing.id, quantity: 1, shippingAddress: 'Ouahigouya' })).body.order;
    const p = (await buyer.client.post(`/api/orders/${o.id}/payment`, { asset: 'USDT_BEP20', buyerAddress: acct(BUYER).address })).body.payment;
    await buyer.client.post(`/api/orders/${o.id}/tx`, { txHash: await payOnChain(p) });
    await increaseTime(Number(p.protectionSeconds));
    const t = await sendAs(12, p.escrowAddress, 'KolisEscrowBSC', 'releaseAfterTimeout', [p.orderRef]);
    const r = await buyer.client.post(`/api/orders/${o.id}/tx`, { txHash: t });
    assert.equal(r.body.order.status, 'COMPLETED');
  });
});
