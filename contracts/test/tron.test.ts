import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Address } from 'viem';
import { runEscrowSuite } from './escrow.suite.ts';
import { accounts, deploy, now, read, ref, send, signer } from './chain.ts';

/** Identifiant de chaîne du domaine de signature (valeur de test : TRON Nile). */
const NILE_CHAIN_ID = 3448148188n;

runEscrowSuite({
  label: 'TRON',
  contract: 'KolisEscrowTRON',
  decimals: 6, // USDT TRC20 : 6 décimales
  domainChainId: NILE_CHAIN_ID,
  networkArgs: (primary: Address) => [primary, NILE_CHAIN_ID],
  secondaryAllowed: false // un seul jeton : USDT TRC20
});

describe('TRON — spécificités', () => {
  test('USDT TRC20 au retour non standard (false) : flux complet fonctionnel', async () => {
    const [gov, buyer, seller, fee, a1, a2, a3] = (await accounts()) as Address[];
    const usdt = await deploy('MockUsdtTronLike', gov!);
    const escrow = await deploy('KolisEscrowTRON', gov!, [usdt, NILE_CHAIN_ID, gov, signer.address, fee, [a1, a2, a3], 2n, 3n, 86400n, 30n * 86400n, 3n * 86400n]);
    const o = { orderRef: ref('tron-usdt-like'), buyer, seller, token: usdt, amount: 25_000_000n, fee: 1_000_000n, protectionSeconds: 21n * 86400n, expiry: (await now()) + 3600n };
    const sig = await signer.signTypedData({
      domain: { name: 'KolisEscrowTRON', version: '1', chainId: NILE_CHAIN_ID, verifyingContract: escrow },
      types: { Order: [
        { name: 'orderRef', type: 'bytes32' }, { name: 'buyer', type: 'address' }, { name: 'seller', type: 'address' }, { name: 'token', type: 'address' },
        { name: 'amount', type: 'uint256' }, { name: 'fee', type: 'uint256' }, { name: 'protectionSeconds', type: 'uint64' }, { name: 'expiry', type: 'uint64' }
      ] },
      primaryType: 'Order',
      message: o as never
    });
    await send('MockUsdtTronLike', usdt, buyer!, 'mint', [buyer, 26_000_000n]);
    await send('MockUsdtTronLike', usdt, buyer!, 'approve', [escrow, 26_000_000n]);
    await send('KolisEscrowTRON', escrow, buyer!, 'deposit', [o, sig]);
    await send('KolisEscrowTRON', escrow, buyer!, 'confirmReceipt', [o.orderRef]);
    assert.equal(await read<bigint>('MockUsdtTronLike', usdt, 'balanceOf', [seller]), 25_000_000n);
    assert.equal(await read<bigint>('MockUsdtTronLike', usdt, 'balanceOf', [fee]), 1_000_000n);
    assert.equal(await read<bigint>('MockUsdtTronLike', usdt, 'balanceOf', [escrow]), 0n);
  });

  test('aucune notion de second jeton dans l\'ABI TRON', async () => {
    const { artifact } = await import('./chain.ts');
    const names = artifact('KolisEscrowTRON').abi.filter((x) => x.type === 'function').map((x) => (x as { name: string }).name);
    assert.ok(names.includes('usdt'));
    assert.ok(!names.some((n) => n.toLowerCase().includes('usdc')));
  });
});
