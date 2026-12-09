/**
 * Tarification — reprise À L'IDENTIQUE du modèle économique de l'ancienne version
 * (shared/pricing.js) : frais fixes payés par l'acheteur EN PLUS du prix ;
 * le vendeur reçoit le prix intégral. Aucun nombre flottant : centimes et unités
 * de base entières (BigInt).
 */
import { getSetting } from '../../db/seed.ts';

export interface FeeTier {
  upToCents: number | null;
  feeCents: number;
}

export function feeForSubtotal(subtotalCents: number): number {
  const grid = getSetting<FeeTier[]>('pricing.stablecoinFeeGrid');
  for (const tier of grid) {
    if (tier.upToCents === null || subtotalCents <= tier.upToCents) return tier.feeCents;
  }
  return grid[grid.length - 1]!.feeCents;
}

/** Centimes de dollar → unités de base d'un jeton à `decimals` décimales (≥ 2). */
export function centsToBaseUnits(cents: number, decimals: number): bigint {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error('Montant en centimes invalide');
  if (decimals < 2) throw new Error('Décimales non prises en charge');
  return BigInt(cents) * 10n ** BigInt(decimals - 2);
}

/** Taux indicatif XOF → USD (en XOF pour 1 USD), paramétré par le propriétaire. */
export function xofToUsdCents(priceXof: number): number {
  const rate = getSetting<number>('pricing.xofPerUsd');
  // Arrondi supérieur au centime : le vendeur ne perd jamais sur la conversion.
  return Math.max(1, Math.ceil((priceXof * 100) / rate));
}
