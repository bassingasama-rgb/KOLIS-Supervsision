/**
 * Montants : conversion FCFA → centimes → unités de base selon les décimales du jeton
 * (18 pour les BEP20 de BNB Smart Chain, 6 pour l'USDT TRC20). Aucun flottant.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type TestServer } from './helpers.ts';
import { centsToBaseUnits, feeForSubtotal, xofToUsdCents } from '../src/modules/orders/pricing.ts';

let srv: TestServer;
before(async () => {
  srv = await startServer();
});
after(() => srv.close());

test('unités de base exactes pour 6 (USDT TRC20) et 18 décimales (BEP20)', () => {
  assert.equal(centsToBaseUnits(1500, 6), 15_000_000n, '15,00 USDT TRC20');
  assert.equal(centsToBaseUnits(1, 6), 10_000n, '0,01 USDT TRC20');
  assert.equal(centsToBaseUnits(1500, 18), 15_000_000_000_000_000_000n, '15,00 USDT BEP20');
  assert.equal(centsToBaseUnits(53_334, 6) * 10n ** 12n, centsToBaseUnits(53_334, 18), 'même montant quel que soit le réseau');
  assert.equal(centsToBaseUnits(Number.MAX_SAFE_INTEGER, 18), BigInt(Number.MAX_SAFE_INTEGER) * 10n ** 16n, 'pas de perte de précision');
  assert.throws(() => centsToBaseUnits(10.5, 6), /invalide/);
  assert.throws(() => centsToBaseUnits(-1, 6), /invalide/);
  assert.throws(() => centsToBaseUnits(100, 1), /Décimales/);
});

test('conversion FCFA → centimes arrondie au centime supérieur (taux par défaut 600)', () => {
  assert.equal(xofToUsdCents(9000), 1500);
  assert.equal(xofToUsdCents(1000), 167, '1,6666… $ → 1,67 $');
  assert.equal(xofToUsdCents(1), 1, 'jamais zéro');
  assert.ok(Number.isSafeInteger(xofToUsdCents(320_000)));
});

test('grille de frais reprise de l\'ancienne version : 0,10 jusqu\'à 10,00 inclus, 1,00 au-delà', () => {
  assert.equal(feeForSubtotal(1), 10);
  assert.equal(feeForSubtotal(1000), 10);
  assert.equal(feeForSubtotal(1001), 100);
  assert.equal(feeForSubtotal(53_334), 100);
});
