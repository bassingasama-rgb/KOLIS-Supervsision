/**
 * Accès aux wallets NON-CUSTODIAL depuis le navigateur.
 *
 * - EVM (BNB Smart Chain) : tout wallet injectant un fournisseur EIP-1193
 *   (MetaMask, Trust Wallet, SafePal, Brave…). WalletConnect exige un identifiant de
 *   projet (non fourni) : il n'est pas proposé.
 * - TRON : TronLink (window.tronLink / window.tronWeb).
 *
 * KOLIS ne voit jamais de clé privée ni de phrase de récupération : chaque opération
 * est signée par l'utilisateur dans son wallet. L'approbation de dépense est
 * TOUJOURS limitée au montant exact de la commande.
 */
import { createPublicClient, createWalletClient, custom, decodeErrorResult, defineChain, getAddress, parseAbi, type Address, type Hex } from 'viem';

export type Family = 'BSC' | 'TRON';

export const ESCROW_ABI = parseAbi([
  'struct Order { bytes32 orderRef; address buyer; address seller; address token; uint256 amount; uint256 fee; uint64 protectionSeconds; uint64 expiry; }',
  'function deposit(Order o, bytes signature)',
  'function confirmReceipt(bytes32 orderRef)',
  'function releaseAfterTimeout(bytes32 orderRef)',
  'function refundBySeller(bytes32 orderRef)',
  'function openDispute(bytes32 orderRef, bytes32 evidenceHash)',
  'function appeal(bytes32 orderRef)',
  'function executeRuling(bytes32 orderRef)',
  'function refundOnDisputeTimeout(bytes32 orderRef)',
  'function approveRuling(bytes32 orderRef, uint16 buyerBps, bytes32 rulingHash)',
  // Erreurs du contrat : permettent au wallet et à l'interface d'expliquer un refus.
  'error DepositsArePaused()',
  'error OrderExpired()',
  'error InvalidSignature()',
  'error AlreadyUsed()',
  'error InvalidAmount()',
  'error TokenNotAllowed()',
  'error NotBuyer()',
  'error NotParty()',
  'error WrongStatus()',
  'error TooEarly()',
  'error TooLate()',
  'error NotArbitrator()',
  'error ArbitratorIsParty()',
  'error AlreadyApproved()',
  'error InvalidBps()',
  'error RulingPending()',
  'error NoRuling()',
  'error AlreadyAppealed()',
  'error TransferFailed()',
  'error BalanceMismatch()'
]);

/** Explication en français des refus du contrat de séquestre. */
const CONTRACT_ERROR_LABEL: Record<string, string> = {
  DepositsArePaused: 'Les nouveaux dépôts sont suspendus sur ce contrat (les fonds déjà déposés restent protégés).',
  OrderExpired: 'L\'autorisation de paiement a expiré : préparez un nouveau paiement.',
  InvalidSignature: 'Autorisation de paiement invalide pour ce contrat.',
  AlreadyUsed: 'Cette commande a déjà été payée dans le contrat.',
  InvalidAmount: 'Montant refusé par le contrat.',
  TokenNotAllowed: 'Ce jeton n\'est pas accepté par le contrat.',
  NotBuyer: 'Seul le wallet acheteur de la commande peut effectuer cette opération.',
  NotParty: 'Seuls les wallets acheteur et vendeur de la commande peuvent effectuer cette opération.',
  WrongStatus: 'Opération impossible dans l\'état actuel du séquestre.',
  TooEarly: 'Trop tôt : le délai prévu par le contrat (protection ou appel) n\'est pas encore écoulé.',
  TooLate: 'Trop tard : le délai prévu par le contrat est dépassé.',
  NotArbitrator: 'Ce wallet n\'est pas habilité comme arbitre par le contrat.',
  ArbitratorIsParty: 'Un arbitre ne peut pas statuer sur une commande dont il est partie.',
  AlreadyApproved: 'Ce wallet d\'arbitre a déjà approuvé cette décision.',
  InvalidBps: 'Répartition invalide (0 à 100 %).',
  RulingPending: 'Une décision est déjà en cours pour ce litige.',
  NoRuling: 'Aucune décision exécutable : le quorum d\'arbitres n\'est pas atteint.',
  AlreadyAppealed: 'Un appel a déjà été formé pour ce tour.',
  TransferFailed: 'Le transfert du jeton a échoué.',
  BalanceMismatch: 'Le jeton n\'a pas transféré le montant attendu (jeton non standard).'
};

/** Nom de l'erreur du contrat contenue dans un échec de transaction, si elle est identifiable. */
function contractErrorName(e: unknown): string | null {
  for (let cur: any = e, i = 0; cur && i < 8; cur = cur.cause, i++) {
    if (typeof cur.data?.errorName === 'string') return cur.data.errorName;
    if (typeof cur.errorName === 'string') return cur.errorName;
  }
  const raw = JSON.stringify(e, Object.getOwnPropertyNames(e ?? {})) + String((e as any)?.message ?? '');
  for (const m of raw.matchAll(/0x[0-9a-fA-F]{8}\b/g)) {
    try {
      return decodeErrorResult({ abi: ESCROW_ABI, data: m[0] as Hex }).errorName;
    } catch {
      /* sélecteur inconnu */
    }
  }
  return null;
}

export const ERC20_ABI = parseAbi(['function approve(address spender, uint256 value) returns (bool)', 'function allowance(address owner, address spender) view returns (uint256)', 'function balanceOf(address owner) view returns (uint256)']);

export type EscrowFunction = 'confirmReceipt' | 'releaseAfterTimeout' | 'refundBySeller' | 'openDispute' | 'appeal' | 'executeRuling' | 'refundOnDisputeTimeout' | 'approveRuling';

/** Réseaux de TEST connus, ajoutables au wallet. Aucun réseau principal. */
const KNOWN_EVM: Record<number, { chainName: string; rpcUrls: string[]; blockExplorerUrls?: string[]; nativeCurrency: { name: string; symbol: string; decimals: number } }> = {
  97: { chainName: 'BNB Smart Chain Testnet', rpcUrls: ['https://data-seed-prebsc-1-s1.bnbchain.org:8545'], blockExplorerUrls: ['https://testnet.bscscan.com'], nativeCurrency: { name: 'tBNB', symbol: 'tBNB', decimals: 18 } },
  31337: { chainName: 'KOLIS chaîne locale (développement)', rpcUrls: ['http://127.0.0.1:8545'], nativeCurrency: { name: 'ETH de test', symbol: 'ETH', decimals: 18 } }
};

/* -------------------------------------------------------------------- EVM */

function ethereum(): any {
  const e = (window as any).ethereum;
  if (!e) throw new Error('Aucun wallet compatible BNB Smart Chain détecté. Installez MetaMask, Trust Wallet ou SafePal (extension ou navigateur intégré).');
  return e;
}

export function hasEvmWallet(): boolean {
  return typeof window !== 'undefined' && !!(window as any).ethereum;
}

export function evmWalletName(): string {
  const e = (window as any).ethereum;
  if (!e) return 'Wallet EVM';
  if (e.isTrust || e.isTrustWallet) return 'Trust Wallet';
  if (e.isSafePal) return 'SafePal';
  if (e.isMetaMask) return 'MetaMask';
  return 'Wallet EVM';
}

export async function evmConnect(): Promise<Address> {
  const accounts = (await ethereum().request({ method: 'eth_requestAccounts' })) as string[];
  if (!accounts[0]) throw new Error('Aucun compte autorisé dans le wallet.');
  return getAddress(accounts[0]);
}

export async function evmEnsureChain(chainId: number): Promise<void> {
  const e = ethereum();
  const current = Number.parseInt(String(await e.request({ method: 'eth_chainId' })), 16);
  if (current === chainId) return;
  const hex = `0x${chainId.toString(16)}`;
  try {
    await e.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hex }] });
  } catch (err: any) {
    const known = KNOWN_EVM[chainId];
    if (err?.code === 4902 && known) {
      await e.request({ method: 'wallet_addEthereumChain', params: [{ chainId: hex, ...known }] });
    } else {
      throw new Error(`Sélectionnez le réseau ${known?.chainName ?? `#${chainId}`} dans votre wallet.`);
    }
  }
}

function evmChain(chainId: number) {
  const k = KNOWN_EVM[chainId];
  return defineChain({ id: chainId, name: k?.chainName ?? `Chaîne ${chainId}`, nativeCurrency: k?.nativeCurrency ?? { name: 'Native', symbol: 'NATIVE', decimals: 18 }, rpcUrls: { default: { http: k?.rpcUrls ?? [] } } });
}

function evmClients(chainId: number, account: Address) {
  const chain = evmChain(chainId);
  const transport = custom(ethereum());
  return { wallet: createWalletClient({ chain, transport, account }), pub: createPublicClient({ chain, transport }) };
}

export async function evmSignMessage(address: Address, message: string): Promise<Hex> {
  return createWalletClient({ transport: custom(ethereum()), account: address }).signMessage({ account: address, message });
}

/* ------------------------------------------------------------------- TRON */

function tron(): { tronWeb: any; tronLink: any } {
  const w = window as any;
  if (!w.tronLink && !w.tronWeb) throw new Error('TronLink n\'est pas détecté. Installez l\'extension ou l\'application TronLink.');
  return { tronWeb: w.tronLink?.tronWeb ?? w.tronWeb, tronLink: w.tronLink };
}

export function hasTronWallet(): boolean {
  const w = typeof window !== 'undefined' ? (window as any) : {};
  return !!(w.tronLink || w.tronWeb);
}

export async function tronConnect(): Promise<string> {
  const { tronLink } = tron();
  if (tronLink?.request) {
    const r = await tronLink.request({ method: 'tron_requestAccounts' });
    if (r && r.code && r.code !== 200) throw new Error('Connexion TronLink refusée.');
  }
  const address = tron().tronWeb?.defaultAddress?.base58;
  if (!address) throw new Error('Déverrouillez TronLink puis réessayez.');
  return address as string;
}

/** Vérifie que TronLink est réglé sur le réseau de TEST attendu (Nile). */
function tronEnsureNetwork(networkId: string) {
  const host = String(tron().tronWeb?.fullNode?.host ?? '');
  if (networkId.includes('nile') && !host.includes('nile')) throw new Error('Sélectionnez le réseau de test « Nile » dans TronLink.');
}

export async function tronSignMessage(message: string): Promise<string> {
  return tron().tronWeb.trx.signMessageV2(message);
}

/** 0x + 20 octets (format ABI) → adresse TRON hexadécimale « 41… » attendue par TronWeb. */
const tronHex = (a: string) => (a.startsWith('0x') ? `41${a.slice(2)}` : a);

/* ------------------------------------------------------------- Paiement */

export interface PaymentPayload {
  orderId: string;
  asset: string;
  label: string;
  warning: string;
  family: Family;
  networkId: string;
  networkLabel: string;
  chainId: string;
  isTestToken: boolean;
  escrowAddress: string;
  tokenAddress: string;
  decimals: number;
  amount: string;
  fee: string;
  approveAmount: string;
  totalUsdCents: number;
  orderRef: Hex;
  buyerAddress: string;
  sellerAddress: string;
  protectionSeconds: string;
  expiry: string;
  expiresAt: string;
  signature: Hex;
  depositArgs: { orderRef: Hex; buyer: Address; seller: Address; token: Address; amount: string; fee: string; protectionSeconds: string; expiry: string };
}

export type PayStep = 'connect' | 'network' | 'approve' | 'deposit' | 'sent';

/**
 * Exécute le paiement : approbation EXACTE puis dépôt dans le séquestre.
 * Retourne le hash de la transaction de dépôt (le backend la vérifie ensuite).
 */
export async function payIntoEscrow(p: PaymentPayload, onStep: (s: PayStep) => void): Promise<string> {
  const amount = BigInt(p.approveAmount);
  if (p.family === 'BSC') {
    onStep('connect');
    const account = await evmConnect();
    if (account.toLowerCase() !== p.buyerAddress.toLowerCase()) throw new Error(`Sélectionnez dans votre wallet l'adresse vérifiée ${p.buyerAddress}.`);
    onStep('network');
    await evmEnsureChain(Number(p.chainId));
    const { wallet, pub } = evmClients(Number(p.chainId), account);
    const allowance = await pub.readContract({ address: p.tokenAddress as Address, abi: ERC20_ABI, functionName: 'allowance', args: [account, p.escrowAddress as Address] });
    if (allowance < amount) {
      onStep('approve');
      const ah = await wallet.writeContract({ address: p.tokenAddress as Address, abi: ERC20_ABI, functionName: 'approve', args: [p.escrowAddress as Address, amount] });
      const ar = await pub.waitForTransactionReceipt({ hash: ah });
      if (ar.status !== 'success') throw new Error('L\'approbation a été annulée par le réseau.');
    }
    onStep('deposit');
    const a = p.depositArgs;
    const hash = await wallet.writeContract({
      address: p.escrowAddress as Address,
      abi: ESCROW_ABI,
      functionName: 'deposit',
      args: [{ orderRef: a.orderRef, buyer: a.buyer, seller: a.seller, token: a.token, amount: BigInt(a.amount), fee: BigInt(a.fee), protectionSeconds: BigInt(a.protectionSeconds), expiry: BigInt(a.expiry) }, p.signature]
    });
    onStep('sent');
    return hash;
  }
  // TRON (TronLink) — même séquence, via TronWeb.
  onStep('connect');
  const account = await tronConnect();
  if (account !== p.buyerAddress) throw new Error(`Sélectionnez dans TronLink l'adresse vérifiée ${p.buyerAddress}.`);
  onStep('network');
  tronEnsureNetwork(p.networkId);
  const { tronWeb } = tron();
  const token = await tronWeb.contract(ERC20_ABI, p.tokenAddress);
  const allowance = BigInt((await token.allowance(account, p.escrowAddress).call()).toString());
  if (allowance < amount) {
    onStep('approve');
    await token.approve(p.escrowAddress, amount.toString()).send({ feeLimit: 100_000_000 });
  }
  onStep('deposit');
  const escrow = await tronWeb.contract(ESCROW_ABI, p.escrowAddress);
  const a = p.depositArgs;
  const txid = await escrow.deposit([a.orderRef, tronHex(a.buyer), tronHex(a.seller), tronHex(a.token), a.amount, a.fee, a.protectionSeconds, a.expiry], p.signature).send({ feeLimit: 200_000_000 });
  onStep('sent');
  return String(txid);
}

/** Appel d'une fonction du séquestre signé par l'utilisateur (confirmation, litige, remboursement…). */
export async function callEscrow(opts: { family: Family; networkId: string; chainId: string; escrowAddress: string; expectedAddress?: string | null; fn: EscrowFunction; args: ReadonlyArray<Hex | number> }): Promise<string> {
  if (opts.family === 'BSC') {
    const account = await evmConnect();
    if (opts.expectedAddress && account.toLowerCase() !== opts.expectedAddress.toLowerCase()) throw new Error(`Sélectionnez dans votre wallet l'adresse ${opts.expectedAddress}.`);
    await evmEnsureChain(Number(opts.chainId));
    const { wallet } = evmClients(Number(opts.chainId), account);
    return wallet.writeContract({ address: opts.escrowAddress as Address, abi: ESCROW_ABI, functionName: opts.fn, args: opts.args as any });
  }
  const account = await tronConnect();
  if (opts.expectedAddress && account !== opts.expectedAddress) throw new Error(`Sélectionnez dans TronLink l'adresse ${opts.expectedAddress}.`);
  tronEnsureNetwork(opts.networkId);
  const escrow = await tron().tronWeb.contract(ESCROW_ABI, opts.escrowAddress);
  return String(await escrow[opts.fn](...opts.args).send({ feeLimit: 100_000_000 }));
}

/** Message d'erreur lisible pour un refus ou un échec de wallet. */
export function walletError(e: unknown): string {
  const name = contractErrorName(e);
  if (name && CONTRACT_ERROR_LABEL[name]) return `Refusé par le contrat — ${CONTRACT_ERROR_LABEL[name]} (${name})`;
  const m = (e as any)?.shortMessage ?? (e as any)?.message ?? String(e);
  if (/user rejected|denied|rejected the request|cancel/i.test(m)) return 'Opération refusée dans le wallet. Aucun fonds n\'a été déplacé.';
  if (/insufficient funds/i.test(m)) return 'Solde insuffisant pour les frais de réseau (gas).';
  if (/OrderExpired/.test(m)) return 'L\'autorisation de paiement a expiré : préparez un nouveau paiement.';
  return m.length > 300 ? `${m.slice(0, 300)}…` : m;
}
