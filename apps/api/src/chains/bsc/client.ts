/**
 * Accès BNB Smart Chain (viem). Client et lecture d'événements PROPRES à BSC :
 * aucune adresse, aucun événement TRON ne transite ici.
 */
import { type Address, type Hex, type Log, type PublicClient, createPublicClient, decodeEventLog, defineChain, http } from 'viem';
import { KolisEscrowBSCAbi } from '../abi/KolisEscrowBSC.ts';
import type { NetworkRuntime } from '../registry.ts';

const clients = new Map<string, PublicClient>();

export function bscClient(n: NetworkRuntime): PublicClient {
  if (n.family !== 'BSC') throw new Error(`${n.id} n'est pas un réseau BSC`);
  let c = clients.get(n.id);
  if (!c) {
    const chain = defineChain({
      id: Number(n.chainId),
      name: n.label,
      nativeCurrency: { name: 'BNB de test', symbol: 'tBNB', decimals: 18 },
      rpcUrls: { default: { http: n.rpcUrl ? [n.rpcUrl] : [] } },
      testnet: true
    });
    c = createPublicClient({ chain, transport: n.transport ?? http(n.rpcUrl, { timeout: 15_000, retryCount: 2 }) }) as PublicClient;
    clients.set(n.id, c);
  }
  return c;
}

const DECIMALS_ABI = [{ type: 'function', name: 'decimals', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint8' }] }] as const;

/**
 * Compare les décimales déclarées dans config/networks à celles du contrat du jeton.
 * Ne se fie jamais au seul fichier de configuration (ni au symbole).
 */
export async function verifyBscTokenDecimals(n: NetworkRuntime): Promise<void> {
  for (const t of Object.values(n.tokens)) {
    if (!t) continue;
    try {
      const onchain = Number(await bscClient(n).readContract({ address: t.address as Address, abi: DECIMALS_ABI, functionName: 'decimals' }));
      t.decimalsCheck =
        onchain === t.decimals
          ? { status: 'OK', onchain, detail: null }
          : { status: 'MISMATCH', onchain, detail: `${t.asset} : ${t.decimals} décimales déclarées, ${onchain} en chaîne.` };
    } catch (e) {
      t.decimalsCheck = { status: 'UNREACHABLE', onchain: null, detail: `${t.asset} : lecture impossible (${(e as Error).message.split('\n')[0]}).` };
    }
  }
}

export function resetBscClients(): void {
  clients.clear();
}

export interface DecodedEscrowLog {
  txHash: Hex;
  logIndex: number;
  blockNumber: bigint;
  eventName: string;
  args: Record<string, unknown>;
}

export function decodeEscrowLogs(logs: Log[]): DecodedEscrowLog[] {
  const out: DecodedEscrowLog[] = [];
  for (const l of logs) {
    try {
      const d = decodeEventLog({ abi: KolisEscrowBSCAbi, data: l.data, topics: l.topics });
      out.push({ txHash: l.transactionHash!, logIndex: l.logIndex!, blockNumber: l.blockNumber!, eventName: d.eventName, args: d.args as Record<string, unknown> });
    } catch {
      /* journal d'un autre contrat ou événement inconnu : ignoré */
    }
  }
  return out;
}

/** Journaux du séquestre entre deux blocs (bornes incluses). */
export async function fetchEscrowLogs(n: NetworkRuntime, fromBlock: bigint, toBlock: bigint): Promise<DecodedEscrowLog[]> {
  const logs = await bscClient(n).getLogs({ address: n.escrowAddress as Address, fromBlock, toBlock });
  return decodeEscrowLogs(logs);
}

/** Journaux du séquestre contenus dans UNE transaction (vérification immédiate d'un hash soumis). */
export async function fetchTxEscrowLogs(n: NetworkRuntime, txHash: Hex): Promise<{ status: 'success' | 'reverted' | 'pending'; confirmations: number; logs: DecodedEscrowLog[] }> {
  const c = bscClient(n);
  const receipt = await c.getTransactionReceipt({ hash: txHash }).catch(() => null);
  if (!receipt) return { status: 'pending', confirmations: 0, logs: [] };
  // cacheTime 0 : le numéro de bloc mis en cache par viem sous-estimerait les confirmations.
  const head = await c.getBlockNumber({ cacheTime: 0 });
  const confirmations = Number(head - receipt.blockNumber) + 1;
  const own = receipt.logs.filter((l) => l.address.toLowerCase() === n.escrowAddress!.toLowerCase());
  return { status: receipt.status, confirmations, logs: decodeEscrowLogs(own as Log[]) };
}

export async function latestBlock(n: NetworkRuntime): Promise<bigint> {
  return bscClient(n).getBlockNumber({ cacheTime: 0 });
}

export async function readEscrow(n: NetworkRuntime, orderRef: Hex) {
  return bscClient(n).readContract({ address: n.escrowAddress as Address, abi: KolisEscrowBSCAbi, functionName: 'getEscrow', args: [orderRef] });
}
