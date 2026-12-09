/**
 * Autorisation de dépôt signée par le backend (EIP-712).
 *
 * Elle fige, pour UNE commande : l'acheteur (adresse du wallet connecté et vérifié),
 * le vendeur (adresse de réception ACTIVE enregistrée), le jeton autorisé, le
 * montant, les frais, la durée de protection et l'échéance. Le contrat refuse tout
 * dépôt dont l'un de ces éléments diffère : un frontend compromis ne peut donc pas
 * détourner le paiement vers une autre adresse.
 *
 * La clé du signataire ne donne AUCUN pouvoir sur les fonds déposés.
 */
import { type Address, type Hex, getAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import type { NetworkRuntime } from './registry.ts';
import { tronToEvmHex } from './tron/address.ts';

export interface EscrowOrderInput {
  orderRef: Hex;
  buyer: string;
  seller: string;
  token: string;
  amount: bigint;
  fee: bigint;
  protectionSeconds: bigint;
  expiry: bigint;
}

export const ORDER_TYPES = {
  Order: [
    { name: 'orderRef', type: 'bytes32' },
    { name: 'buyer', type: 'address' },
    { name: 'seller', type: 'address' },
    { name: 'token', type: 'address' },
    { name: 'amount', type: 'uint256' },
    { name: 'fee', type: 'uint256' },
    { name: 'protectionSeconds', type: 'uint64' },
    { name: 'expiry', type: 'uint64' }
  ]
} as const;

/** Adresse sous forme EVM (20 octets) pour l'encodage ABI — conversion explicite pour TRON. */
export function abiAddress(n: NetworkRuntime, address: string): Address {
  return n.family === 'BSC' ? getAddress(address) : getAddress(tronToEvmHex(address));
}

export function domainOf(n: NetworkRuntime) {
  if (!n.escrowAddress) throw new Error(`Aucun séquestre déployé sur ${n.id}`);
  return {
    name: n.family === 'BSC' ? 'KolisEscrowBSC' : 'KolisEscrowTRON',
    version: '1',
    chainId: n.chainId,
    verifyingContract: abiAddress(n, n.escrowAddress)
  } as const;
}

export async function signOrderAuthorization(n: NetworkRuntime, o: EscrowOrderInput): Promise<Hex> {
  if (!n.signerKey) throw new Error(`Signataire des commandes non configuré pour ${n.id}`);
  const account = privateKeyToAccount(n.signerKey);
  return account.signTypedData({
    domain: domainOf(n),
    types: ORDER_TYPES,
    primaryType: 'Order',
    message: {
      orderRef: o.orderRef,
      buyer: abiAddress(n, o.buyer),
      seller: abiAddress(n, o.seller),
      token: abiAddress(n, o.token),
      amount: o.amount,
      fee: o.fee,
      protectionSeconds: o.protectionSeconds,
      expiry: o.expiry
    }
  });
}

export function signerAddress(n: NetworkRuntime): Address | null {
  return n.signerKey ? privateKeyToAccount(n.signerKey).address : null;
}
