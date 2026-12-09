/**
 * Client TRON (TronGrid) testé contre un serveur TronGrid SIMULÉ en local :
 * formats de réponse documentés de TronGrid, aucune connexion à Nile ni au Mainnet.
 * Ce test ne prouve pas l'intégration réelle avec Nile (contrat non déployé).
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { generatePrivateKey } from 'viem/accounts';
import { startServer, type TestServer } from './helpers.ts';
import { assetAvailability, buildRuntime, registerNetwork, unregisterAllNetworks, type NetworkRuntime } from '../src/chains/registry.ts';
import { evmHexToTron, tronToEvmHex } from '../src/chains/tron/address.ts';
import { fetchEscrowEventsTron, fetchTxEscrowLogsTron, toEscrowLog, tronConstantCall, verifyTronTokenDecimals, type TronGridEvent } from '../src/chains/tron/client.ts';

const ESCROW = evmHexToTron('0x' + '11'.repeat(20));
const USDT = evmHexToTron('0x' + '22'.repeat(20));
const BUYER = evmHexToTron('0x' + '33'.repeat(20));
const SELLER = evmHexToTron('0x' + '44'.repeat(20));
const REF = 'ab'.repeat(32);

let api: TestServer;
let fake: Server;
let base: string;
let decimalsReply: () => { status: number; body: unknown } = () => ({ status: 200, body: { result: { result: true }, constant_result: ['0'.repeat(63) + '6'] } });
const calls: Array<{ method: string; url: string; body: any }> = [];
const events: Record<string, TronGridEvent[]> = {};
let pages: Array<{ data: TronGridEvent[]; meta?: { fingerprint?: string } }> = [];

function ev(name: string, result: Record<string, string>, extra: Partial<TronGridEvent> = {}): TronGridEvent {
  return { block_number: 100, block_timestamp: 1_800_000_000_000, contract_address: ESCROW, event_index: 0, event_name: name, result, transaction_id: 'C0FFEE'.padEnd(64, '0'), ...extra };
}

async function body(req: IncomingMessage): Promise<any> {
  let s = '';
  for await (const c of req) s += c;
  return s ? JSON.parse(s) : null;
}

let net: NetworkRuntime;

before(async () => {
  api = await startServer();
  fake = createServer(async (req, res) => {
    const b = await body(req);
    calls.push({ method: req.method!, url: req.url!, body: b });
    const send = (status: number, payload: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(payload));
    };
    const url = new URL(req.url!, 'http://x');
    if (url.pathname === '/wallet/triggerconstantcontract') {
      const r = decimalsReply();
      return send(r.status, r.body);
    }
    const m = url.pathname.match(/^\/v1\/transactions\/([^/]+)\/events$/);
    if (m) {
      const confirmed = url.searchParams.get('only_confirmed') === 'true';
      const list = events[m[1]!] ?? [];
      return send(200, { data: confirmed ? list.filter((e) => (e as TronGridEvent & { _confirmed?: boolean })._confirmed !== false) : list });
    }
    if (url.pathname === `/v1/contracts/${ESCROW}/events`) {
      const fp = url.searchParams.get('fingerprint');
      return send(200, fp ? pages[Number(fp)] : pages[0]);
    }
    send(404, { Error: 'inconnu' });
  });
  fake.listen(0, '127.0.0.1');
  await new Promise<void>((r) => fake.once('listening', () => r()));
  base = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
  unregisterAllNetworks();
  net = registerNetwork(
    buildRuntime(
      {
        id: 'tron-test',
        family: 'TRON',
        label: 'TRON (TronGrid simulé)',
        isTestnet: true,
        enabled: true,
        chainId: 3448148188,
        apiUrl: base,
        confirmations: 19,
        escrow: { address: ESCROW, deployBlock: 1 },
        tokens: { USDT_TRC20: { address: USDT, decimals: 6, isTestToken: true } }
      },
      generatePrivateKey() // clé aléatoire sans valeur : rend l'actif « disponible » côté registre
    )
  );
});
after(async () => {
  unregisterAllNetworks();
  await new Promise<void>((r) => fake.close(() => r()));
  await api.close();
});

describe('Décimales du jeton TRC20 (lecture seule)', () => {
  test('appel constant : requête correcte, sans signature ni transaction', async () => {
    calls.length = 0;
    const raw = await tronConstantCall(net, USDT, 'decimals()');
    assert.equal(raw, '0'.repeat(63) + '6');
    const c = calls[0]!;
    assert.equal(c.method, 'POST');
    assert.deepEqual(c.body, { owner_address: USDT, contract_address: USDT, function_selector: 'decimals()', parameter: '', visible: true });
    await assert.rejects(tronConstantCall(net, '0x' + '22'.repeat(20), 'decimals()'), /invalide/, 'adresse EVM refusée sur TRON');
  });

  test('cohérentes : OK ; incohérentes : jeton suspendu ; injoignable : signalé sans suspendre', async () => {
    await verifyTronTokenDecimals(net);
    assert.deepEqual(net.tokens.USDT_TRC20!.decimalsCheck, { status: 'OK', onchain: 6, detail: null });
    assert.equal(assetAvailability().find((a) => a.asset === 'USDT_TRC20')!.available, true);

    decimalsReply = () => ({ status: 200, body: { result: { result: true }, constant_result: ['0'.repeat(62) + '12'] } }); // 18
    await verifyTronTokenDecimals(net);
    assert.equal(net.tokens.USDT_TRC20!.decimalsCheck!.status, 'MISMATCH');
    assert.equal(net.tokens.USDT_TRC20!.decimalsCheck!.onchain, 18);
    const a = assetAvailability().find((x) => x.asset === 'USDT_TRC20')!;
    assert.equal(a.available, false);
    assert.match(a.reason ?? '', /décimales/);

    decimalsReply = () => ({ status: 503, body: {} });
    await verifyTronTokenDecimals(net);
    assert.equal(net.tokens.USDT_TRC20!.decimalsCheck!.status, 'UNREACHABLE');

    decimalsReply = () => ({ status: 200, body: { result: { result: false, message: '636f6e7472616374' } } });
    await verifyTronTokenDecimals(net);
    assert.equal(net.tokens.USDT_TRC20!.decimalsCheck!.status, 'UNREACHABLE', 'appel refusé par le nœud');

    decimalsReply = () => ({ status: 200, body: { result: { result: true }, constant_result: ['zz'] } });
    await verifyTronTokenDecimals(net);
    assert.equal(net.tokens.USDT_TRC20!.decimalsCheck!.status, 'UNREACHABLE', 'réponse mal formée');
    decimalsReply = () => ({ status: 200, body: { result: { result: true }, constant_result: ['0'.repeat(63) + '6'] } });
  });
});

describe('Événements du séquestre TRON', () => {
  test('normalisation : adresses hexadécimales → Base58, bytes32 en 0x minuscules, autre contrat ignoré', () => {
    const l = toEscrowLog(
      net,
      ev('Deposited', { orderRef: REF.toUpperCase(), buyer: '41' + tronToEvmHex(BUYER).slice(2), seller: tronToEvmHex(SELLER), token: USDT, amount: '15000000', fee: '1000000', releaseAfter: '1800000000' })
    )!;
    assert.equal(l.eventName, 'Deposited');
    assert.equal(l.args.orderRef, `0x${REF}`);
    assert.equal(l.args.buyer, BUYER);
    assert.equal(l.args.seller, SELLER);
    assert.equal(l.args.token, USDT);
    assert.equal(l.args.amount, '15000000', 'montants conservés en chaînes décimales entières');
    assert.equal(l.txHash, 'c0ffee'.padEnd(64, '0'));
    assert.equal(toEscrowLog(net, ev('Deposited', {}, { contract_address: USDT })), null, 'événement d\'un autre contrat');
    assert.equal(toEscrowLog(net, ev('Transfer', {})), null, 'événement inconnu');
    // Résultat indexé par position (certaines réponses TronGrid) ; booléens.
    const r = toEscrowLog(net, ev('Released', { 0: REF, 1: tronToEvmHex(SELLER), 2: '15000000', 3: '1000000', 4: 'true' }))!;
    assert.equal(r.args.seller, SELLER);
    assert.equal(r.args.byBuyer, true);
  });

  test('transaction : seuls les événements solidifiés comptent', async () => {
    const tx = 'aa'.repeat(32);
    events[tx] = [Object.assign(ev('Deposited', { orderRef: REF, buyer: BUYER, seller: SELLER, token: USDT, amount: '1', fee: '0', releaseAfter: '1' }, { transaction_id: tx }), { _confirmed: false })];
    const pending = await fetchTxEscrowLogsTron(net, tx);
    assert.equal(pending.status, 'pending');
    assert.equal(pending.logs.length, 0);
    assert.equal(pending.confirmations, 1);
    const q = calls.filter((c) => c.url.startsWith(`/v1/transactions/${tx}`));
    assert.ok(q[0]!.url.includes('only_confirmed=true'));
    delete (events[tx]![0] as { _confirmed?: boolean })._confirmed;
    const done = await fetchTxEscrowLogsTron(net, tx);
    assert.equal(done.status, 'success');
    assert.equal(done.logs.length, 1);
    assert.equal(done.confirmations, 19);
    const none = await fetchTxEscrowLogsTron(net, 'bb'.repeat(32));
    assert.deepEqual([none.status, none.confirmations], ['pending', 0]);
  });

  test('indexation paginée (fingerprint) et horodatage de reprise', async () => {
    pages = [
      { data: [ev('DisputeOpened', { orderRef: REF, by: BUYER, evidenceHash: 'cd'.repeat(32), deadline: '1' }, { block_timestamp: 1_000 })], meta: { fingerprint: '1' } },
      { data: [ev('Refunded', { orderRef: REF, buyer: BUYER, total: '16000000', bySeller: 'false' }, { block_timestamp: 2_000 }), ev('Transfer', {}, { block_timestamp: 3_000, contract_address: USDT })] }
    ];
    calls.length = 0;
    const r = await fetchEscrowEventsTron(net, 500);
    assert.deepEqual(r.logs.map((l) => l.eventName), ['DisputeOpened', 'Refunded']);
    assert.equal(r.lastTimestamp, 3_000);
    assert.equal(calls.length, 2);
    assert.match(calls[0]!.url, /only_confirmed=true/);
    assert.match(calls[0]!.url, /min_block_timestamp=500/);
    assert.match(calls[1]!.url, /fingerprint=1/);
  });
});
