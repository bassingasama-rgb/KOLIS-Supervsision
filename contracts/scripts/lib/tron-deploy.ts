/**
 * Déploiement d'un contrat sur TRON NILE (réseau de TEST) via l'API HTTP TronGrid,
 * sans dépendance supplémentaire : la transaction est construite par le nœud,
 * VÉRIFIÉE localement, puis signée localement (secp256k1) et diffusée.
 *
 * Garde-fous :
 *  - le bloc de genèse du nœud doit être celui de Nile (refus de tout autre réseau,
 *    Mainnet compris) ;
 *  - avant de signer : txID = SHA-256(raw_data_hex), type CreateSmartContract, et le
 *    code + paramètres attendus ainsi que l'adresse du déployeur figurent bien dans
 *    les octets signés (un nœud malveillant ne peut pas substituer le contrat) ;
 *  - la clé privée ne quitte jamais la machine et n'est jamais affichée.
 *
 * Les adresses TRON (Base58 T…) sont converties par les utilitaires du backend
 * (`apps/api/src/chains/tron/address.ts`) pour ne pas dupliquer l'encodage.
 */
import { createHash } from 'node:crypto';
import { type Abi, type Hex, encodeDeployData } from 'viem';
import { privateKeyToAccount, sign } from 'viem/accounts';
import { evmHexToTron, isTronAddress, tronToEvmHex } from '../../../apps/api/src/chains/tron/address.ts';

/** Bloc de genèse de TRON Nile (lu sur nile.trongrid.io) ; ses 4 derniers octets = 0xcd8690dc = 3448148188. */
export const NILE_GENESIS_BLOCK_ID = '0000000000000000d698d4192c56cb6be724a558448e2684802de4d6cd8690dc';
/** Bloc de genèse du Mainnet TRON : refusé explicitement. */
export const MAINNET_GENESIS_BLOCK_ID = '00000000000000001ebf88508a03865c71d452e25f4d51194196a1d22b6653dc';
export const NILE_CHAIN_ID = 3448148188n;

export type JsonPost = (path: string, body: unknown) => Promise<any>;

export function httpJsonPost(apiUrl: string, apiKey?: string): JsonPost {
  return async (path, body) => {
    const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json' };
    if (apiKey) headers['TRON-PRO-API-KEY'] = apiKey;
    const res = await fetch(`${apiUrl}${path}`, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`TronGrid ${res.status} sur ${path}`);
    return res.json();
  };
}

export async function assertNile(post: JsonPost): Promise<void> {
  const g = await post('/wallet/getblockbynum', { num: 0 });
  const id = String(g?.blockID ?? '');
  if (id === MAINNET_GENESIS_BLOCK_ID) throw new Error('Refus : le nœud est sur le MAINNET TRON. Ce script ne déploie que sur Nile.');
  if (id !== NILE_GENESIS_BLOCK_ID) throw new Error(`Refus : bloc de genèse inattendu (${id || 'absent'}). Ce script ne déploie que sur TRON Nile.`);
}

export function tronAddressOfKey(privateKey: Hex): string {
  return evmHexToTron(privateKeyToAccount(privateKey).address);
}

/** Paramètres ABI : convertit récursivement les adresses T… en 20 octets 0x…. */
export function toAbiArg(v: unknown): unknown {
  if (typeof v === 'string' && isTronAddress(v)) return tronToEvmHex(v);
  if (Array.isArray(v)) return v.map(toAbiArg);
  return v;
}

export interface UnsignedTx {
  txID: string;
  raw_data: { contract?: Array<{ type?: string }> } & Record<string, unknown>;
  raw_data_hex: string;
  contract_address?: string;
  visible?: boolean;
}

/** Vérifie que la transaction renvoyée par le nœud est exactement celle attendue. */
export function verifyDeployTx(tx: UnsignedTx, expected: { ownerTron: string; codeHex: string }): void {
  if (!tx?.txID || !tx.raw_data_hex) throw new Error('Transaction de déploiement absente de la réponse du nœud.');
  const digest = createHash('sha256').update(Buffer.from(tx.raw_data_hex, 'hex')).digest('hex');
  if (digest !== tx.txID.toLowerCase()) throw new Error('txID incohérent avec raw_data_hex : transaction refusée.');
  if (tx.raw_data?.contract?.[0]?.type !== 'CreateSmartContract') throw new Error('La transaction n\'est pas un déploiement de contrat.');
  const raw = tx.raw_data_hex.toLowerCase();
  if (!raw.includes(expected.codeHex.toLowerCase())) throw new Error('Le code signé ne correspond pas au contrat compilé : transaction refusée.');
  const ownerHex = `41${tronToEvmHex(expected.ownerTron).slice(2)}`.toLowerCase();
  if (!raw.includes(ownerHex)) throw new Error('Le déployeur de la transaction ne correspond pas à la clé fournie.');
}

/** Signature TRON : secp256k1 sur le txID, r || s || v (v = 27 + parité). */
export async function signTx(tx: UnsignedTx, privateKey: Hex): Promise<UnsignedTx & { signature: string[] }> {
  const sig = await sign({ hash: `0x${tx.txID}`, privateKey });
  const v = (sig.yParity ?? (Number(sig.v) - 27)) + 27;
  const signature = sig.r.slice(2).padStart(64, '0') + sig.s.slice(2).padStart(64, '0') + v.toString(16).padStart(2, '0');
  return { ...tx, signature: [signature] };
}

export interface DeployOptions {
  post: JsonPost;
  privateKey: Hex;
  name: string;
  abi: Abi;
  bytecode: Hex;
  args: unknown[];
  feeLimitSun?: number;
  pollMs?: number;
  maxPolls?: number;
  log?: (s: string) => void;
}

export async function deployContract(o: DeployOptions): Promise<{ address: string; txID: string; blockNumber: number }> {
  const owner = tronAddressOfKey(o.privateKey);
  const full = encodeDeployData({ abi: o.abi, bytecode: o.bytecode, args: o.args.map(toAbiArg) as never });
  const bytecode = o.bytecode.slice(2);
  const parameter = full.slice(2 + bytecode.length);
  const tx = (await o.post('/wallet/deploycontract', {
    owner_address: owner,
    abi: JSON.stringify(o.abi),
    bytecode,
    parameter,
    name: o.name,
    call_value: 0,
    consume_user_resource_percent: 100,
    origin_energy_limit: 10_000_000,
    fee_limit: o.feeLimitSun ?? 2_000_000_000,
    visible: true
  })) as UnsignedTx & { Error?: string };
  if ((tx as { Error?: string }).Error) throw new Error(`deploycontract : ${(tx as { Error?: string }).Error}`);
  verifyDeployTx(tx, { ownerTron: owner, codeHex: bytecode + parameter });
  const signed = await signTx(tx, o.privateKey);
  const b = await o.post('/wallet/broadcasttransaction', signed);
  if (!b?.result) throw new Error(`Diffusion refusée : ${b?.code ?? ''} ${b?.message ? Buffer.from(String(b.message), 'hex').toString() : ''}`.trim());
  o.log?.(`  … ${o.name} : ${tx.txID}`);
  for (let i = 0; i < (o.maxPolls ?? 60); i++) {
    // Nœud « solidity » : transaction irréversible.
    const info = await o.post('/walletsolidity/gettransactioninfobyid', { value: tx.txID });
    if (info?.id) {
      if (info.receipt?.result && info.receipt.result !== 'SUCCESS') throw new Error(`${o.name} : déploiement en échec (${info.receipt.result}).`);
      const addrHex = String(info.contract_address ?? tx.contract_address ?? '');
      if (!addrHex) throw new Error(`${o.name} : adresse du contrat absente du reçu.`);
      return { address: evmHexToTron(addrHex), txID: tx.txID, blockNumber: Number(info.blockNumber) };
    }
    await new Promise((r) => setTimeout(r, o.pollMs ?? 3_000));
  }
  throw new Error(`${o.name} : transaction ${tx.txID} non solidifiée dans le délai. Vérifiez sur nile.tronscan.org avant de relancer.`);
}
