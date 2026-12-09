/**
 * Vérification EN LECTURE SEULE des jetons configurés (config/networks/*.json) :
 * décimales et symbole lus sur chaque contrat, comparés à la configuration.
 *
 *   npm run chain:check-tokens
 *
 * Aucun envoi de transaction, aucune clé, aucun frais. Le fichier mainnet.json
 * (DÉSACTIVÉ) est vérifié comme référence documentaire : cela ne l'active pas.
 * Rappel : le symbole ne prouve rien ; l'authenticité d'une adresse se confirme
 * auprès de l'émetteur et de l'explorateur officiel.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createPublicClient, http, type Address } from 'viem';
import { REPO_ROOT } from '../src/config.ts';
import { isTronAddress } from '../src/chains/tron/address.ts';

const DIR = join(REPO_ROOT, 'config', 'networks');
const ERC20 = [
  { type: 'function', name: 'decimals', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint8' }] },
  { type: 'function', name: 'symbol', stateMutability: 'view', inputs: [], outputs: [{ type: 'string' }] }
] as const;
const MAINNET_RPC = { BSC: process.env.BSC_MAINNET_READONLY_RPC ?? 'https://bsc-dataseed.binance.org', TRON: process.env.TRON_MAINNET_READONLY_API ?? 'https://api.trongrid.io' };

function decodeAbiString(hex: string): string {
  const len = Number(BigInt(`0x${hex.slice(64, 128)}`));
  return Buffer.from(hex.slice(128, 128 + len * 2), 'hex').toString('utf8');
}

async function tronRead(apiUrl: string, contract: string, selector: string): Promise<string> {
  const res = await fetch(`${apiUrl}/wallet/triggerconstantcontract`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ owner_address: contract, contract_address: contract, function_selector: selector, parameter: '', visible: true }),
    signal: AbortSignal.timeout(20_000)
  });
  const j = (await res.json()) as { result?: { result?: boolean }; constant_result?: string[] };
  if (!j.result?.result || !j.constant_result?.[0]) throw new Error(`${selector} refusé`);
  return j.constant_result[0];
}

async function check(family: string, endpoint: string | undefined, asset: string, address: string | null, decimals: number): Promise<boolean> {
  const tag = `${family} ${asset}`.padEnd(16);
  if (!address) return console.log(`  ○ ${tag} adresse non renseignée (non déployé)`), true;
  if (!endpoint) return console.log(`  ○ ${tag} aucun point d'accès configuré`), true;
  try {
    let onchain: number;
    let symbol: string;
    if (family === 'BSC') {
      const c = createPublicClient({ transport: http(endpoint, { timeout: 20_000 }) });
      onchain = Number(await c.readContract({ address: address as Address, abi: ERC20, functionName: 'decimals' }));
      symbol = await c.readContract({ address: address as Address, abi: ERC20, functionName: 'symbol' });
    } else {
      if (!isTronAddress(address)) throw new Error('adresse TRON invalide');
      onchain = Number(BigInt(`0x${await tronRead(endpoint, address, 'decimals()')}`));
      symbol = decodeAbiString(await tronRead(endpoint, address, 'symbol()'));
    }
    const ok = onchain === decimals;
    console.log(`  ${ok ? '✔' : '✖'} ${tag} ${address} — décimales configurées ${decimals}, en chaîne ${onchain} — symbole « ${symbol} »`);
    return ok;
  } catch (e) {
    console.log(`  ? ${tag} ${address} — lecture impossible (${(e as Error).message.split('\n')[0]})`);
    return true;
  }
}

let allOk = true;
for (const f of readdirSync(DIR).filter((x) => x.endsWith('.json')).sort()) {
  const cfg = JSON.parse(readFileSync(join(DIR, f), 'utf8'));
  if (f === 'mainnet.json') {
    console.log(`${f} (DÉSACTIVÉ — référence documentaire, lecture seule)`);
    for (const [family, n] of Object.entries(cfg.networks ?? {}) as Array<[string, { tokens: Record<string, { address: string; decimals: number }> }]>) {
      for (const [asset, t] of Object.entries(n.tokens)) allOk = (await check(family, MAINNET_RPC[family as 'BSC' | 'TRON'], asset, t.address, t.decimals)) && allOk;
    }
    continue;
  }
  console.log(`${f} (${cfg.label ?? cfg.id})`);
  for (const [asset, t] of Object.entries(cfg.tokens ?? {}) as Array<[string, { address: string | null; decimals: number }]>) {
    allOk = (await check(cfg.family, cfg.family === 'BSC' ? cfg.rpcUrl : cfg.apiUrl, asset, t.address, t.decimals)) && allOk;
  }
}
if (!allOk) {
  console.error('\n✖ Incohérence de décimales : corrigez la configuration avant tout paiement.');
  process.exit(1);
}
console.log('\n✔ Aucune incohérence détectée parmi les jetons lisibles.');
