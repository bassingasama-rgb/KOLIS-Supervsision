import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from './api.ts';
import { walletError } from './wallet.ts';

type Phase = 'idle' | 'wallet' | 'confirming' | 'done' | 'error';

/**
 * Enchaîne : signature dans le wallet → envoi du hash au backend → attente des
 * confirmations (le backend vérifie lui-même la chaîne). Si les confirmations
 * tardent, l'indexeur du serveur prendra le relais : rien n'est perdu.
 */
export function useChainTx(orderId: string) {
  const qc = useQueryClient();
  const [phase, setPhase] = useState<Phase>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);

  async function run(send: () => Promise<string>, successText: string) {
    setMessage(null);
    setPhase('wallet');
    let hash: string;
    try {
      hash = await send();
    } catch (e) {
      setPhase('error');
      setMessage(walletError(e));
      return false;
    }
    setTxHash(hash);
    setPhase('confirming');
    for (let i = 0; i < 40; i++) {
      try {
        const r = await api.post<{ status: string; confirmations?: number; required?: number }>(`/api/orders/${orderId}/tx`, { txHash: hash });
        if (r.status === 'CONFIRMED') {
          setPhase('done');
          setMessage(successText);
          await qc.invalidateQueries({ queryKey: ['order', orderId] });
          return true;
        }
        if (r.status === 'REVERTED') {
          setPhase('error');
          setMessage('La transaction a été annulée par le réseau : aucun fonds n\'a été déplacé.');
          await qc.invalidateQueries({ queryKey: ['order', orderId] });
          return false;
        }
        setMessage(`Transaction envoyée — confirmations : ${r.confirmations ?? 0}/${r.required ?? '?'}`);
      } catch (e) {
        setMessage(walletError(e));
      }
      await new Promise((res) => setTimeout(res, 4000));
    }
    setPhase('done');
    setMessage('Transaction envoyée. La confirmation prend plus de temps que prévu : le serveur la détectera automatiquement.');
    await qc.invalidateQueries({ queryKey: ['order', orderId] });
    return true;
  }

  return { phase, message, txHash, busy: phase === 'wallet' || phase === 'confirming', run, reset: () => (setPhase('idle'), setMessage(null)) };
}
