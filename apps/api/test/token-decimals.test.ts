import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type TestServer } from './helpers.ts';
import { setupLocalBsc } from './chain.ts';
import { assetAvailability, unregisterAllNetworks } from '../src/chains/registry.ts';
import { verifyBscTokenDecimals } from '../src/chains/bsc/client.ts';

let srv: TestServer;
before(async () => {
  srv = await startServer();
});
after(async () => {
  unregisterAllNetworks();
  await srv.close();
});

test('Décimales des jetons vérifiées en chaîne ; une incohérence suspend les paiements du jeton', async () => {
  const n = await setupLocalBsc();
  await verifyBscTokenDecimals(n);
  assert.equal(n.tokens.USDT_BEP20!.decimalsCheck?.status, 'OK');
  assert.equal(n.tokens.USDT_BEP20!.decimalsCheck?.onchain, 18);
  assert.equal(assetAvailability().find((a) => a.asset === 'USDT_BEP20')!.available, true);

  // Configuration volontairement fausse (6 au lieu de 18) : le jeton doit être désactivé.
  n.tokens.USDT_BEP20!.decimals = 6;
  await verifyBscTokenDecimals(n);
  assert.equal(n.tokens.USDT_BEP20!.decimalsCheck?.status, 'MISMATCH');
  const usdt = assetAvailability().find((a) => a.asset === 'USDT_BEP20')!;
  assert.equal(usdt.available, false);
  assert.match(usdt.reason ?? '', /décimales/);
  // L'autre jeton, correctement configuré, reste disponible.
  assert.equal(assetAvailability().find((a) => a.asset === 'USDC_BEP20')!.available, true);
});
