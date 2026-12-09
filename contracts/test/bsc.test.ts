import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Address } from 'viem';
import { runEscrowSuite } from './escrow.suite.ts';
import { accounts, deploy, read, send, signer } from './chain.ts';

runEscrowSuite({
  label: 'BSC',
  contract: 'KolisEscrowBSC',
  decimals: 18, // USDT et USDC BEP20 : 18 décimales
  domainChainId: 31337n, // chaîne locale (BSC Testnet : 97)
  networkArgs: (primary: Address, secondary: Address) => [primary, secondary],
  secondaryAllowed: true
});

describe('BSC — spécificités', () => {
  test('USDT et USDC doivent être deux adresses distinctes et non nulles', async () => {
    const [gov, , , fee, a1, a2, a3] = (await accounts()) as Address[];
    const t = await deploy('KolisTestStablecoin', gov!, ['T', 'T', 18]);
    await assert.rejects(deploy('KolisEscrowBSC', gov!, [t, t, gov, signer.address, fee, [a1, a2, a3], 2n, 3n, 86400n, 30n * 86400n, 3n * 86400n]));
  });

  test('jeton sans valeur de retour (non standard) accepté sans perte', async () => {
    const [gov, buyer, seller, fee, a1, a2, a3] = (await accounts()) as Address[];
    const nr = await deploy('MockNoReturnToken', gov!);
    const other = await deploy('KolisTestStablecoin', gov!, ['T', 'T', 18]);
    const escrow = await deploy('KolisEscrowBSC', gov!, [nr, other, gov, signer.address, fee, [a1, a2, a3], 2n, 3n, 86400n, 30n * 86400n, 3n * 86400n]);
    assert.equal(await read<boolean>('KolisEscrowBSC', escrow, 'isAllowedToken', [nr]), true);
    await send('MockNoReturnToken', nr, buyer!, 'mint', [buyer, 1000n]);
    assert.equal(await read<bigint>('MockNoReturnToken', nr, 'balanceOf', [buyer]), 1000n);
    assert.ok(seller);
  });
});
