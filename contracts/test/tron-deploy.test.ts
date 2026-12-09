/**
 * Outillage de déploiement TRON Nile (scripts/lib/tron-deploy.ts), testé contre un
 * nœud TronGrid SIMULÉ : aucun accès réseau, aucune clé réelle. Le déploiement réel
 * sur Nile reste à exécuter (clé de test et TRX de test requis).
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Abi, type Hex, recoverAddress } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import {
  MAINNET_GENESIS_BLOCK_ID,
  NILE_CHAIN_ID,
  NILE_GENESIS_BLOCK_ID,
  assertNile,
  deployContract,
  toAbiArg,
  tronAddressOfKey,
  verifyDeployTx,
  type JsonPost
} from '../scripts/lib/tron-deploy.ts';
import { evmHexToTron, tronToEvmHex } from '../../apps/api/src/chains/tron/address.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const art = (n: string) => JSON.parse(readFileSync(join(ROOT, 'artifacts', `${n}.json`), 'utf8')) as { abi: Abi; bytecode: Hex };
const T = (b: string) => evmHexToTron('0x' + b.repeat(20));
const sha = (hex: string) => createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex');

/** Nœud simulé ; `tamper` permet de simuler un nœud malveillant ou défaillant. */
function fakeNode(opts: { genesis?: string; tamper?: (tx: any) => void; receipt?: string } = {}) {
  const broadcasts: any[] = [];
  let polls = 0;
  const post: JsonPost = async (path, body: any) => {
    if (path === '/wallet/getblockbynum') return { blockID: opts.genesis ?? NILE_GENESIS_BLOCK_ID };
    if (path === '/wallet/deploycontract') {
      const owner = `41${tronToEvmHex(body.owner_address).slice(2)}`;
      const raw_data_hex = `0a02${owner}${body.bytecode}${body.parameter}ff`.toLowerCase();
      const tx = { txID: sha(raw_data_hex), raw_data: { contract: [{ type: 'CreateSmartContract' }] }, raw_data_hex, contract_address: '41' + '99'.repeat(20), visible: true };
      opts.tamper?.(tx);
      return tx;
    }
    if (path === '/wallet/broadcasttransaction') {
      broadcasts.push(body);
      return { result: true, txid: body.txID };
    }
    if (path === '/walletsolidity/gettransactioninfobyid') {
      if (polls++ === 0) return {};
      return { id: body.value, blockNumber: 4242, receipt: { result: opts.receipt ?? 'SUCCESS' }, contract_address: '41' + '99'.repeat(20) };
    }
    throw new Error(`chemin inattendu ${path}`);
  };
  return { post, broadcasts };
}

const key = generatePrivateKey();
const escrowArgs = () => [T('22'), NILE_CHAIN_ID, T('33'), T('44'), T('55'), [T('66'), T('77'), T('88')], 2n, 3n, 86_400n, BigInt(30 * 86_400), BigInt(3 * 86_400)];

describe('Déploiement TRON Nile (nœud simulé)', () => {
  test('refuse tout réseau autre que Nile, Mainnet compris', async () => {
    await assertNile(fakeNode().post);
    await assert.rejects(assertNile(fakeNode({ genesis: MAINNET_GENESIS_BLOCK_ID }).post), /MAINNET/);
    await assert.rejects(assertNile(fakeNode({ genesis: 'ff'.repeat(32) }).post), /genèse inattendu/);
    assert.equal(BigInt('0x' + NILE_GENESIS_BLOCK_ID.slice(-8)), NILE_CHAIN_ID, 'chainId de Nile = 4 derniers octets du bloc de genèse');
  });

  test('déploie le séquestre : paramètres convertis, transaction vérifiée puis signée par la clé du déployeur', async () => {
    const node = fakeNode();
    const e = art('KolisEscrowTRON');
    const r = await deployContract({ post: node.post, privateKey: key, name: 'KolisEscrowTRON', abi: e.abi, bytecode: e.bytecode, args: escrowArgs(), pollMs: 1 });
    assert.equal(r.address, evmHexToTron('0x' + '99'.repeat(20)));
    assert.equal(r.blockNumber, 4242);
    assert.equal(node.broadcasts.length, 1);
    const signed = node.broadcasts[0];
    assert.equal(signed.signature[0].length, 130, 'r || s || v');
    assert.ok(['1b', '1c'].includes(signed.signature[0].slice(-2)));
    const recovered = await recoverAddress({ hash: `0x${signed.txID}`, signature: `0x${signed.signature[0]}` });
    assert.equal(recovered, privateKeyToAccount(key).address, 'signature vérifiable par TRON (même courbe, même adresse)');
    assert.equal(tronAddressOfKey(key), evmHexToTron(privateKeyToAccount(key).address));
    // Les adresses T… sont passées au constructeur sous leur forme 20 octets.
    for (const b of ['22', '33', '66', '88']) assert.ok(signed.raw_data_hex.includes(b.repeat(20)), b);
    assert.ok(!JSON.stringify(signed).includes(key.slice(2)), 'la clé privée n\'est jamais transmise');
  });

  test('refuse de signer une transaction altérée par le nœud', async () => {
    const e = art('KolisEscrowTRON');
    const attempt = (tamper: (tx: any) => void) =>
      deployContract({ post: fakeNode({ tamper }).post, privateKey: key, name: 'KolisEscrowTRON', abi: e.abi, bytecode: e.bytecode, args: escrowArgs(), pollMs: 1 });
    await assert.rejects(attempt((tx) => (tx.txID = 'ab'.repeat(32))), /txID incohérent/);
    await assert.rejects(
      attempt((tx) => {
        tx.raw_data_hex = tx.raw_data_hex.replace('6080', '6081');
        tx.txID = sha(tx.raw_data_hex);
      }),
      /code signé ne correspond pas/
    );
    await assert.rejects(attempt((tx) => (tx.raw_data.contract[0].type = 'TransferContract')), /pas un déploiement/);
    const other = `41${privateKeyToAccount(generatePrivateKey()).address.slice(2).toLowerCase()}`;
    await assert.rejects(
      attempt((tx) => {
        const own = `41${privateKeyToAccount(key).address.slice(2).toLowerCase()}`;
        tx.raw_data_hex = tx.raw_data_hex.replace(own, other);
        tx.txID = sha(tx.raw_data_hex);
      }),
      /déployeur/
    );
    assert.throws(() => verifyDeployTx({ txID: '', raw_data: {}, raw_data_hex: '' }, { ownerTron: T('11'), codeHex: '00' }), /absente/);
  });

  test('un échec du reçu est signalé, jamais présenté comme un succès', async () => {
    const t = art('KolisTestStablecoin');
    await assert.rejects(
      deployContract({ post: fakeNode({ receipt: 'OUT_OF_ENERGY' }).post, privateKey: key, name: 'KolisTestStablecoin', abi: t.abi, bytecode: t.bytecode, args: ['KOLIS TEST USDT', 'tUSDT', 6], pollMs: 1 }),
      /OUT_OF_ENERGY/
    );
  });

  test('conversion des arguments : adresses T… → 0x, le reste inchangé', () => {
    assert.equal(toAbiArg(T('ab')), '0x' + 'ab'.repeat(20));
    assert.deepEqual(toAbiArg([T('01'), 5n, 'texte']), ['0x' + '01'.repeat(20), 5n, 'texte']);
  });
});
