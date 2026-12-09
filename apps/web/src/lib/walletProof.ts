import { api } from './api.ts';
import { evmConnect, evmSignMessage, evmWalletName, tronConnect, tronSignMessage, type Family } from './wallet.ts';

export interface WalletProof {
  family: Family;
  address: string;
  walletType: string;
  challengeId: string;
  signature: string;
}

/**
 * Preuve de propriété d'une adresse : le serveur émet un message unique (sans
 * aucune autorisation de dépense), l'utilisateur le signe dans SON wallet. Aucune
 * clé privée ni phrase de récupération ne transite jamais par KOLIS-BF.
 */
export async function proveWallet(family: Family, purpose: 'CONNECT' | 'RECEIVING_ADDRESS'): Promise<WalletProof> {
  const address = family === 'BSC' ? await evmConnect() : await tronConnect();
  const { challengeId, message } = await api.post<{ challengeId: string; message: string }>('/api/wallets/challenge', { family, address, purpose });
  const signature = family === 'BSC' ? await evmSignMessage(address as `0x${string}`, message) : await tronSignMessage(message);
  return { family, address, walletType: family === 'BSC' ? evmWalletName() : 'TronLink', challengeId, signature };
}

/** Connecte et vérifie un wallet (connexion simple, aucune dépense possible). */
export async function connectWallet(family: Family): Promise<{ id: string; address: string }> {
  const p = await proveWallet(family, 'CONNECT');
  const r = await api.post<{ connection: { id: string; address: string } }>('/api/wallets/connect', { challengeId: p.challengeId, signature: p.signature, walletType: p.walletType });
  return r.connection;
}
