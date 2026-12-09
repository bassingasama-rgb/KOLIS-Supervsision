/**
 * Aiguillage par famille de réseau : chaque appel est routé vers le client BSC OU
 * le client TRON, jamais les deux. Aucune donnée n'est partagée entre familles.
 */
import type { Hex } from 'viem';
import type { NetworkRuntime } from './registry.ts';
import { fetchTxEscrowLogs } from './bsc/client.ts';
import { fetchTxEscrowLogsTron } from './tron/client.ts';
import type { EscrowLog } from '../modules/orders/settlement.ts';

export interface TxCheck {
  status: 'success' | 'reverted' | 'pending';
  confirmations: number;
  logs: EscrowLog[];
}

export async function checkEscrowTx(n: NetworkRuntime, txHash: string): Promise<TxCheck> {
  if (n.family === 'BSC') {
    if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) throw new Error('Hash de transaction BSC invalide');
    return fetchTxEscrowLogs(n, txHash as Hex);
  }
  if (!/^[0-9a-fA-F]{64}$/.test(txHash.replace(/^0x/, ''))) throw new Error('Identifiant de transaction TRON invalide');
  return fetchTxEscrowLogsTron(n, txHash.replace(/^0x/, ''));
}
