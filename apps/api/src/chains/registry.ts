/**
 * Registre des réseaux blockchain chargés par le backend.
 *
 * Règles (CLAUDE.md §9, §13) :
 *  - uniquement des réseaux de TEST (`isTestnet: true`) ; tout fichier non testnet
 *    ou désactivé est refusé au démarrage ;
 *  - BSC et TRON ont des configurations, clients et indexeurs SÉPARÉS ; un actif
 *    BEP20 n'existe que sur un réseau BSC, l'USDT TRC20 que sur TRON (vérifié ici
 *    ET par un déclencheur SQL) ;
 *  - la clé du signataire des commandes vient de l'environnement
 *    (ORDER_SIGNER_KEY_<ID>), jamais du dépôt. Seule la chaîne LOCALE de
 *    développement peut fournir une clé jetable générée par le déploiement local.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Hex, Transport } from 'viem';
import { getAddress, isAddress } from 'viem';
import { PAYMENT_ASSET_INFO, type NetworkFamily, type PaymentAsset } from '@kolis/shared';
import { config, REPO_ROOT } from '../config.ts';
import { db, newId, nowIso } from '../db/database.ts';
import { isTronAddress } from './tron/address.ts';

export interface TokenRuntime {
  asset: PaymentAsset;
  address: string;
  decimals: number;
  isTestToken: boolean;
  /**
   * Contrôle en chaîne des décimales déclarées (verifyTokenDecimals) :
   * une incohérence fausserait tous les montants, le jeton est alors désactivé.
   */
  decimalsCheck?: { status: 'OK' | 'MISMATCH' | 'UNREACHABLE' | 'NOT_CHECKED'; onchain: number | null; detail: string | null };
}

export interface NetworkRuntime {
  id: string;
  family: NetworkFamily;
  label: string;
  /** Identifiant de chaîne (BSC : chainId EVM ; TRON : identifiant du domaine de signature). */
  chainId: bigint;
  isTestnet: true;
  confirmations: number;
  rpcUrl?: string; // BSC
  apiUrl?: string; // TRON (TronGrid)
  explorerTxUrl: string | null;
  escrowAddress: string | null;
  escrowDeployBlock: number;
  tokens: Partial<Record<PaymentAsset, TokenRuntime>>;
  signerKey: Hex | null;
  /** Transport injecté (tests, chaîne en mémoire) — BSC uniquement. */
  transport?: Transport;
}

const networks = new Map<string, NetworkRuntime>();

interface NetworkFile {
  id: string;
  family: NetworkFamily;
  label: string;
  isTestnet: boolean;
  enabled: boolean;
  chainId: number | string;
  rpcUrl?: string;
  apiUrl?: string;
  explorerTxUrl?: string | null;
  confirmations?: number;
  orderSignerPrivateKey?: string;
  escrow?: { address: string | null; deployBlock: number | null };
  tokens?: Record<string, { address: string | null; decimals: number; isTestToken?: boolean }>;
}

function fail(id: string, msg: string): never {
  throw new Error(`[réseaux] ${id} : ${msg}`);
}

function validAddress(family: NetworkFamily, address: string): boolean {
  return family === 'BSC' ? isAddress(address) : isTronAddress(address);
}

/** Normalise une adresse selon la famille (BSC : somme de contrôle EIP-55 ; TRON : Base58). */
export function normalizeAddress(family: NetworkFamily, address: string): string {
  if (family === 'BSC') return getAddress(address);
  if (!isTronAddress(address)) throw new Error('Adresse TRON invalide');
  return address;
}

export function sameAddress(family: NetworkFamily, a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  return family === 'BSC' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

export function buildRuntime(file: NetworkFile, signerKey: Hex | null): NetworkRuntime {
  const id = file.id;
  if (id === 'mainnet' || file.isTestnet !== true) fail(id, 'seuls les réseaux de TEST sont autorisés pendant la phase actuelle.');
  if (!file.enabled) fail(id, 'réseau désactivé.');
  if (file.family !== 'BSC' && file.family !== 'TRON') fail(id, `famille inconnue ${String(file.family)}.`);
  const tokens: Partial<Record<PaymentAsset, TokenRuntime>> = {};
  for (const [asset, t] of Object.entries(file.tokens ?? {})) {
    const info = PAYMENT_ASSET_INFO[asset as PaymentAsset];
    if (!info) fail(id, `actif hors périmètre refusé : ${asset}.`);
    if (info.family !== file.family) fail(id, `${asset} ne peut pas être configuré sur un réseau ${file.family}.`);
    if (!t.address) continue; // pas encore déployé : actif indisponible
    if (!validAddress(file.family, t.address)) fail(id, `adresse invalide pour ${asset}.`);
    tokens[asset as PaymentAsset] = { asset: asset as PaymentAsset, address: normalizeAddress(file.family, t.address), decimals: t.decimals, isTestToken: t.isTestToken !== false };
  }
  const escrowAddress = file.escrow?.address ? normalizeAddress(file.family, file.escrow.address) : null;
  return {
    id,
    family: file.family,
    label: file.label,
    chainId: BigInt(file.chainId),
    isTestnet: true,
    confirmations: Math.max(1, file.confirmations ?? 3),
    rpcUrl: file.rpcUrl,
    apiUrl: file.apiUrl,
    explorerTxUrl: file.explorerTxUrl ?? null,
    escrowAddress,
    escrowDeployBlock: file.escrow?.deployBlock ?? 0,
    tokens,
    signerKey
  };
}

/** Enregistre (ou remplace) un réseau et le synchronise dans la base commune. */
export function registerNetwork(rt: NetworkRuntime): NetworkRuntime {
  networks.set(rt.id, rt);
  const now = nowIso();
  db().tx(() => {
    db().run(
      `INSERT INTO blockchain_networks (id, family, name, chain_id, is_testnet, enabled, explorer_url, confirmations, updated_at)
       VALUES (?, ?, ?, ?, 1, 1, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, chain_id = excluded.chain_id, enabled = 1,
         explorer_url = excluded.explorer_url, confirmations = excluded.confirmations, updated_at = excluded.updated_at`,
      rt.id,
      rt.family,
      rt.label,
      rt.chainId.toString(),
      rt.explorerTxUrl,
      rt.confirmations,
      now
    );
    for (const t of Object.values(rt.tokens)) {
      const symbol = PAYMENT_ASSET_INFO[t.asset].symbol;
      const existing = db().one<{ id: string; address: string }>('SELECT id, address FROM token_contracts WHERE network_id = ? AND asset = ?', rt.id, t.asset);
      if (existing) {
        db().run('UPDATE token_contracts SET address = ?, decimals = ?, symbol = ?, is_test_token = ?, updated_at = ? WHERE id = ?', t.address, t.decimals, symbol, t.isTestToken ? 1 : 0, now, existing.id);
      } else {
        db().insert('token_contracts', { id: newId(), network_id: rt.id, asset: t.asset, symbol, address: t.address, decimals: t.decimals, is_test_token: t.isTestToken ? 1 : 0, updated_at: now });
      }
    }
    if (rt.escrowAddress) {
      // Nouveau contrat de séquestre sur ce réseau (ex. chaîne locale recréée) : l'indexation
      // repart du bloc de déploiement du nouveau contrat au lieu de l'ancien curseur.
      const previous = db().one<{ address: string }>('SELECT address FROM escrow_contracts WHERE network_id = ? AND active = 1', rt.id);
      if (previous && previous.address !== rt.escrowAddress && rt.family === 'BSC') {
        db().run(
          'UPDATE indexer_cursors SET last_block = ?, updated_at = ?, last_error = ? WHERE network_id = ?',
          Math.max(0, rt.escrowDeployBlock - 1),
          now,
          `Contrat de séquestre remplacé (${previous.address} → ${rt.escrowAddress}) : indexation reprise au bloc ${rt.escrowDeployBlock}.`,
          rt.id
        );
      }
      db().run('UPDATE escrow_contracts SET active = 0, updated_at = ? WHERE network_id = ? AND address <> ?', now, rt.id, rt.escrowAddress);
      db().run(
        `INSERT INTO escrow_contracts (id, network_id, address, deployed_block, version, active, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?)
         ON CONFLICT(network_id, address) DO UPDATE SET active = 1, deployed_block = excluded.deployed_block, updated_at = excluded.updated_at`,
        newId(),
        rt.id,
        rt.escrowAddress,
        rt.escrowDeployBlock,
        rt.family === 'BSC' ? 'KolisEscrowBSC-1' : 'KolisEscrowTRON-1',
        now
      );
    }
  });
  return rt;
}

export function unregisterAllNetworks(): void {
  networks.clear();
}

/** Charge les réseaux listés dans KOLIS_NETWORKS depuis config/networks. */
export function loadConfiguredNetworks(): NetworkRuntime[] {
  const loaded: NetworkRuntime[] = [];
  for (const id of config.networks) {
    const file = id === 'local' && config.localNetworkFile ? config.localNetworkFile : join(REPO_ROOT, 'config', 'networks', id === 'local' ? 'local.deployed.json' : `${id}.json`);
    if (!existsSync(file)) fail(id, `fichier ${file} introuvable${id === 'local' ? ' (lancez npm run chain:local puis npm run contracts:deploy:local)' : ''}.`);
    const data = JSON.parse(readFileSync(file, 'utf8')) as NetworkFile;
    const envKey = process.env[`ORDER_SIGNER_KEY_${id.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`];
    const signerKey = (envKey ?? (id === 'local' ? data.orderSignerPrivateKey : undefined) ?? null) as Hex | null;
    if (signerKey && !/^0x[0-9a-fA-F]{64}$/.test(signerKey)) fail(id, 'clé du signataire des commandes invalide.');
    loaded.push(registerNetwork(buildRuntime(data, signerKey)));
  }
  return loaded;
}

export function getNetwork(id: string): NetworkRuntime | undefined {
  return networks.get(id);
}

export function allNetworks(): NetworkRuntime[] {
  return [...networks.values()];
}

/** Réseau capable d'encaisser un actif (contrat déployé, jeton configuré, signataire disponible). */
export function networkForAsset(asset: PaymentAsset): NetworkRuntime | null {
  const family = PAYMENT_ASSET_INFO[asset].family;
  for (const n of networks.values()) {
    if (n.family === family && n.tokens[asset] && n.escrowAddress && n.signerKey) return n;
  }
  return null;
}

export interface AssetAvailability {
  asset: PaymentAsset;
  available: boolean;
  networkId: string | null;
  networkLabel: string | null;
  tokenAddress: string | null;
  escrowAddress: string | null;
  decimals: number | null;
  isTestToken: boolean;
  reason: string | null;
}

export function assetAvailability(): AssetAvailability[] {
  return (Object.keys(PAYMENT_ASSET_INFO) as PaymentAsset[]).map((asset) => {
    const n = networkForAsset(asset);
    if (!n) {
      return {
        asset,
        available: false,
        networkId: null,
        networkLabel: null,
        tokenAddress: null,
        escrowAddress: null,
        decimals: null,
        isTestToken: true,
        reason: `Aucun contrat de séquestre ${PAYMENT_ASSET_INFO[asset].networkLabel} de test n'est configuré sur ce serveur.`
      };
    }
    const t = n.tokens[asset]!;
    if (t.decimalsCheck?.status === 'MISMATCH') {
      return { asset, available: false, networkId: n.id, networkLabel: n.label, tokenAddress: t.address, escrowAddress: n.escrowAddress, decimals: t.decimals, isTestToken: t.isTestToken, reason: 'Configuration du jeton incohérente avec le contrat en chaîne (décimales) : paiements suspendus.' };
    }
    return { asset, available: true, networkId: n.id, networkLabel: n.label, tokenAddress: t.address, escrowAddress: n.escrowAddress, decimals: t.decimals, isTestToken: t.isTestToken, reason: null };
  });
}

export function explorerTxLink(networkId: string | null, txHash: string | null): string | null {
  if (!networkId || !txHash) return null;
  const n = networks.get(networkId);
  return n?.explorerTxUrl ? n.explorerTxUrl.replace('{tx}', txHash) : null;
}
