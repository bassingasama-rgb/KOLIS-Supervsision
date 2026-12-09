/** Parcours marchand commun aux tests sur chaîne locale (annonce, wallets vérifiés, paiement). */
import assert from 'node:assert/strict';
import type { Address, Hex } from 'viem';
import { Client, verifiedUser } from './helpers.ts';
import { acct, artifact, pub, sendAs } from './chain.ts';

// Comptes de la chaîne locale : 1 = acheteur, 2 = vendeur, 4-6 = arbitres, 7 = autre vendeur.
export const BUYER = 1;
export const SELLER = 2;

export async function proveAddress(c: Client, i: number, purpose: 'CONNECT' | 'RECEIVING_ADDRESS', extra: Record<string, unknown> = {}) {
  const ch = await c.post('/api/wallets/challenge', { family: 'BSC', address: acct(i).address, purpose });
  assert.equal(ch.status, 201, JSON.stringify(ch.body));
  assert.match(ch.body.message, /n'autorise aucune dépense/);
  const signature = await acct(i).signMessage({ message: ch.body.message });
  return c.post(purpose === 'CONNECT' ? '/api/wallets/connect' : '/api/wallets/receiving', { challengeId: ch.body.challengeId, signature, walletType: 'MetaMask', ...extra });
}

export async function marketSetup(base: string, sellerAccount = SELLER) {
  const seller = await verifiedUser(base, 'Vendeur');
  const buyer = await verifiedUser(base, 'Acheteur');
  const rec = await proveAddress(seller.client, sellerAccount, 'RECEIVING_ADDRESS', { label: 'Wallet principal' });
  assert.equal(rec.status, 201, JSON.stringify(rec.body));
  assert.equal(rec.body.receivingAddress.status, 'ACTIVE', 'première adresse active immédiatement');
  const cats = (await seller.client.get('/api/categories')).body.categories;
  const l = await seller.client.post('/api/my/listings', {
    title: 'Panneau solaire 200W',
    description: 'Panneau solaire monocristallin 200 W, garanti 2 ans, livré avec câbles.',
    kind: 'PRODUCT',
    categoryId: cats[3].id,
    priceXof: 15000,
    quantity: 3,
    city: 'Ouagadougou',
    publish: true
  });
  assert.equal(l.status, 201, JSON.stringify(l.body));
  const conn = await proveAddress(buyer.client, BUYER, 'CONNECT');
  assert.equal(conn.status, 201, JSON.stringify(conn.body));
  return { seller, buyer, listing: l.body.listing };
}

export async function payOnChain(payment: any): Promise<Hex> {
  // Approbation EXACTE du total (jamais illimitée), puis dépôt signé par l'acheteur.
  await sendAs(BUYER, payment.tokenAddress, 'KolisTestStablecoin', 'faucet', [acct(BUYER).address, BigInt(payment.approveAmount)]);
  await sendAs(BUYER, payment.tokenAddress, 'KolisTestStablecoin', 'approve', [payment.escrowAddress, BigInt(payment.approveAmount)]);
  const a = payment.depositArgs;
  return sendAs(BUYER, payment.escrowAddress, 'KolisEscrowBSC', 'deposit', [
    { orderRef: a.orderRef, buyer: a.buyer, seller: a.seller, token: a.token, amount: BigInt(a.amount), fee: BigInt(a.fee), protectionSeconds: BigInt(a.protectionSeconds), expiry: BigInt(a.expiry) },
    payment.signature
  ]);
}

export const balance = (token: Address, who: Address) => pub.readContract({ address: token, abi: artifact('KolisTestStablecoin').abi, functionName: 'balanceOf', args: [who] }) as Promise<bigint>;

