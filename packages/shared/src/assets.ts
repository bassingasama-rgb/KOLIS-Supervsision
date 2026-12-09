/**
 * Périmètre STRICT des actifs de paiement (CLAUDE.md §9, cahier des charges §9).
 *
 * Trois actifs, deux réseaux, et rien d'autre :
 *   - USDT — BNB Smart Chain (BEP20)
 *   - USDC — BNB Smart Chain (BEP20)
 *   - USDT — TRON (TRC20)
 *
 * Toute autre combinaison est refusée par le backend ET par les contrats. Ajouter un
 * actif ou un réseau exige l'autorisation écrite du propriétaire.
 *
 * Ce fichier ne contient AUCUNE adresse de contrat : les adresses dépendent de
 * l'environnement (local, testnet, mainnet désactivé) et vivent dans
 * `config/networks/*.json`, côté serveur.
 */

export const NETWORK_FAMILIES = ['BSC', 'TRON'] as const;
export type NetworkFamily = (typeof NETWORK_FAMILIES)[number];

export const PAYMENT_ASSETS = ['USDT_BEP20', 'USDC_BEP20', 'USDT_TRC20'] as const;
export type PaymentAsset = (typeof PAYMENT_ASSETS)[number];

export interface PaymentAssetInfo {
  asset: PaymentAsset;
  symbol: 'USDT' | 'USDC';
  family: NetworkFamily;
  standard: 'BEP20' | 'TRC20';
  /** Libellé officiel imposé par le cahier des charges. */
  label: string;
  networkLabel: string;
  /** Avertissement obligatoire, affiché à chaque choix de paiement. */
  warning: string;
}

export const PAYMENT_ASSET_INFO: Readonly<Record<PaymentAsset, PaymentAssetInfo>> = Object.freeze({
  USDT_BEP20: {
    asset: 'USDT_BEP20',
    symbol: 'USDT',
    family: 'BSC',
    standard: 'BEP20',
    label: 'USDT — BNB Smart Chain (BEP20)',
    networkLabel: 'BNB Smart Chain',
    warning: 'USDT BEP20 doit être envoyé exclusivement sur le réseau BNB Smart Chain. Un paiement envoyé sur un réseau incorrect peut entraîner une perte de fonds.'
  },
  USDC_BEP20: {
    asset: 'USDC_BEP20',
    symbol: 'USDC',
    family: 'BSC',
    standard: 'BEP20',
    label: 'USDC — BNB Smart Chain (BEP20)',
    networkLabel: 'BNB Smart Chain',
    warning: 'USDC BEP20 doit être envoyé exclusivement sur le réseau BNB Smart Chain. Un paiement envoyé sur un réseau incorrect peut entraîner une perte de fonds.'
  },
  USDT_TRC20: {
    asset: 'USDT_TRC20',
    symbol: 'USDT',
    family: 'TRON',
    standard: 'TRC20',
    label: 'USDT — TRON (TRC20)',
    networkLabel: 'TRON',
    warning: 'USDT TRC20 doit être envoyé exclusivement sur le réseau TRON. Un paiement envoyé sur un réseau incorrect peut entraîner une perte de fonds.'
  }
});

export const NETWORK_FAMILY_LABEL: Readonly<Record<NetworkFamily, string>> = Object.freeze({
  BSC: 'BNB Smart Chain',
  TRON: 'TRON'
});

export function isPaymentAsset(value: unknown): value is PaymentAsset {
  return typeof value === 'string' && (PAYMENT_ASSETS as readonly string[]).includes(value);
}

export function assetsForFamily(family: NetworkFamily): PaymentAsset[] {
  return PAYMENT_ASSETS.filter((a) => PAYMENT_ASSET_INFO[a].family === family);
}

/** Formate un montant en unités de base (BigInt sous forme de chaîne) avec `decimals`. */
export function formatBaseUnits(baseUnits: string | bigint | null | undefined, decimals: number | null | undefined, maxFraction = 2): string {
  if (baseUnits === null || baseUnits === undefined || baseUnits === '' || decimals === null || decimals === undefined) return '—';
  const value = typeof baseUnits === 'bigint' ? baseUnits : BigInt(baseUnits);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const scale = 10n ** BigInt(decimals);
  const whole = abs / scale;
  let fraction = (abs % scale).toString().padStart(decimals, '0').slice(0, Math.max(0, maxFraction));
  fraction = fraction.replace(/0+$/, '');
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${negative ? '-' : ''}${wholeStr}${fraction ? ',' + fraction.padEnd(2, '0') : ',00'}`;
}

/** Formate des centièmes de stablecoin (entier) : 7500 → « 75,00 ». */
export function formatCents(cents: number): string {
  const negative = cents < 0;
  const abs = Math.abs(Math.trunc(cents));
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${negative ? '-' : ''}${whole},${(abs % 100).toString().padStart(2, '0')}`;
}

/** Formate un montant en FCFA entier : 45000 → « 45 000 FCFA ». */
export function formatXof(amount: number): string {
  return `${Math.trunc(amount).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} FCFA`;
}
