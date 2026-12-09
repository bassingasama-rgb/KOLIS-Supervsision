/**
 * Accès TRON via l'API HTTP TronGrid — PROPRE à TRON (aucun client EVM ici).
 *
 * Seuls les événements « solidifiés » (only_confirmed=true, irréversibles sur
 * TRON) sont pris en compte par l'indexeur. Les adresses renvoyées en hexadécimal
 * sont converties en Base58 (T…) avant tout traitement.
 *
 * État : implémenté et testé contre un TronGrid SIMULÉ (test/tron-client.test.ts) ;
 * lecture des décimales vérifiée en réel en lecture seule. Aucun séquestre TRON
 * n'est encore déployé sur Nile (clé de déploiement et TRX de test requis).
 */
import { KolisEscrowTRONAbi } from '../abi/KolisEscrowTRON.ts';
import type { NetworkRuntime } from '../registry.ts';
import { evmHexToTron, isTronAddress } from './address.ts';
import type { EscrowLog } from '../../modules/orders/settlement.ts';

type AbiEvent = { type: 'event'; name: string; inputs: ReadonlyArray<{ name: string; type: string }> };
const EVENTS = new Map((KolisEscrowTRONAbi as readonly { type: string }[]).filter((x): x is AbiEvent => x.type === 'event').map((e) => [e.name, e]));

export interface TronGridEvent {
  block_number: number;
  block_timestamp: number;
  contract_address: string;
  event_index: number;
  event_name: string;
  result: Record<string, string>;
  transaction_id: string;
}

async function tronGet<T>(n: NetworkRuntime, path: string): Promise<T> {
  if (n.family !== 'TRON' || !n.apiUrl) throw new Error(`${n.id} n'est pas un réseau TRON configuré`);
  const headers: Record<string, string> = { accept: 'application/json' };
  if (process.env.TRONGRID_API_KEY) headers['TRON-PRO-API-KEY'] = process.env.TRONGRID_API_KEY;
  const res = await fetch(`${n.apiUrl}${path}`, { headers, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`TronGrid ${res.status} sur ${path}`);
  return (await res.json()) as T;
}

async function tronPost<T>(n: NetworkRuntime, path: string, body: unknown): Promise<T> {
  if (n.family !== 'TRON' || !n.apiUrl) throw new Error(`${n.id} n'est pas un réseau TRON configuré`);
  const headers: Record<string, string> = { accept: 'application/json', 'content-type': 'application/json' };
  if (process.env.TRONGRID_API_KEY) headers['TRON-PRO-API-KEY'] = process.env.TRONGRID_API_KEY;
  const res = await fetch(`${n.apiUrl}${path}`, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`TronGrid ${res.status} sur ${path}`);
  return (await res.json()) as T;
}

/**
 * Appel en LECTURE SEULE d'une fonction sans paramètre d'un contrat TRC20
 * (triggerconstantcontract : aucune transaction, aucun frais, aucune signature).
 */
export async function tronConstantCall(n: NetworkRuntime, contract: string, functionSelector: string): Promise<string> {
  if (!isTronAddress(contract)) throw new Error(`Adresse de contrat TRON invalide : ${contract}`);
  const r = await tronPost<{ result?: { result?: boolean; message?: string }; constant_result?: string[] }>(n, '/wallet/triggerconstantcontract', {
    owner_address: contract,
    contract_address: contract,
    function_selector: functionSelector,
    parameter: '',
    visible: true
  });
  const out = r.constant_result?.[0];
  if (!r.result?.result || !out) throw new Error(`appel ${functionSelector} refusé${r.result?.message ? ` (${r.result.message})` : ''}`);
  return out;
}

/**
 * Compare les décimales déclarées dans config/networks à celles lues sur le contrat
 * du jeton (TronGrid). Une incohérence suspend les paiements de ce jeton
 * (`assetAvailability`), comme pour BSC.
 */
export async function verifyTronTokenDecimals(n: NetworkRuntime): Promise<void> {
  for (const t of Object.values(n.tokens)) {
    if (!t) continue;
    try {
      const raw = await tronConstantCall(n, t.address, 'decimals()');
      if (!/^[0-9a-f]{64}$/i.test(raw)) throw new Error('réponse inattendue');
      const onchain = Number(BigInt(`0x${raw}`));
      t.decimalsCheck =
        onchain === t.decimals
          ? { status: 'OK', onchain, detail: null }
          : { status: 'MISMATCH', onchain, detail: `${t.asset} : ${t.decimals} décimales déclarées, ${onchain} en chaîne.` };
    } catch (e) {
      t.decimalsCheck = { status: 'UNREACHABLE', onchain: null, detail: `${t.asset} : lecture impossible (${(e as Error).message.split('\n')[0]}).` };
    }
  }
}

function normalizeValue(type: string, v: string | undefined): unknown {
  if (v === undefined) return undefined;
  if (type === 'address') {
    if (isTronAddress(v)) return v;
    return evmHexToTron(v);
  }
  if (type === 'bytes32') return (v.startsWith('0x') ? v : `0x${v}`).toLowerCase();
  if (type === 'bool') return v === 'true' || v === '1';
  return v; // entiers : chaînes décimales, converties en BigInt par le règlement
}

/** Convertit un événement TronGrid en journal normalisé (null si événement inconnu ou autre contrat). */
export function toEscrowLog(n: NetworkRuntime, e: TronGridEvent): EscrowLog | null {
  if (!n.escrowAddress || e.contract_address !== n.escrowAddress) return null;
  const def = EVENTS.get(e.event_name);
  if (!def) return null;
  const args: Record<string, unknown> = {};
  def.inputs.forEach((input, i) => {
    args[input.name] = normalizeValue(input.type, e.result[input.name] ?? e.result[String(i)]);
  });
  return { txHash: e.transaction_id.toLowerCase(), logIndex: e.event_index, blockNumber: e.block_number, eventName: e.event_name, args };
}

export async function fetchTxEscrowLogsTron(n: NetworkRuntime, txId: string): Promise<{ status: 'success' | 'pending'; confirmations: number; logs: EscrowLog[] }> {
  const confirmed = await tronGet<{ data: TronGridEvent[] }>(n, `/v1/transactions/${txId}/events?only_confirmed=true`);
  const logs = confirmed.data.map((e) => toEscrowLog(n, e)).filter((x): x is EscrowLog => !!x);
  if (logs.length) return { status: 'success', confirmations: n.confirmations, logs };
  const any = await tronGet<{ data: TronGridEvent[] }>(n, `/v1/transactions/${txId}/events?only_unconfirmed=true`);
  return { status: 'pending', confirmations: any.data.length ? 1 : 0, logs: [] };
}

/** Événements solidifiés du séquestre depuis un horodatage (ms), paginés. */
export async function fetchEscrowEventsTron(n: NetworkRuntime, sinceTimestampMs: number): Promise<{ logs: EscrowLog[]; lastTimestamp: number }> {
  let fingerprint: string | undefined;
  const logs: EscrowLog[] = [];
  let last = sinceTimestampMs;
  for (let page = 0; page < 20; page++) {
    const q = new URLSearchParams({ only_confirmed: 'true', order_by: 'block_timestamp,asc', min_block_timestamp: String(sinceTimestampMs), limit: '200' });
    if (fingerprint) q.set('fingerprint', fingerprint);
    const r = await tronGet<{ data: TronGridEvent[]; meta?: { fingerprint?: string } }>(n, `/v1/contracts/${n.escrowAddress}/events?${q}`);
    for (const e of r.data) {
      const l = toEscrowLog(n, e);
      if (l) logs.push(l);
      last = Math.max(last, e.block_timestamp);
    }
    fingerprint = r.meta?.fingerprint;
    if (!fingerprint) break;
  }
  return { logs, lastTimestamp: last };
}
