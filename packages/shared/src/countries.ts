/**
 * Pays proposés au KYC (CLAUDE.md §7) : les huit pays de l'UEMOA, plus « Autre —
 * Pays hors UEMOA » avec saisie libre du pays. Le formulaire ne bloque pas les
 * utilisateurs étrangers : l'option « Autre » est pleinement fonctionnelle.
 */

export const UEMOA_COUNTRIES = [
  { code: 'BJ', name: 'Bénin' },
  { code: 'BF', name: 'Burkina Faso' },
  { code: 'CI', name: 'Côte d\'Ivoire' },
  { code: 'GW', name: 'Guinée-Bissau' },
  { code: 'ML', name: 'Mali' },
  { code: 'NE', name: 'Niger' },
  { code: 'SN', name: 'Sénégal' },
  { code: 'TG', name: 'Togo' }
] as const;

export type UemoaCountryCode = (typeof UEMOA_COUNTRIES)[number]['code'];

/** Valeur du sélecteur pour un pays hors UEMOA. */
export const OTHER_COUNTRY = 'OTHER' as const;
export const OTHER_COUNTRY_LABEL = 'Autre — Pays hors UEMOA';

export const KYC_COUNTRY_CODES = [...UEMOA_COUNTRIES.map((c) => c.code), OTHER_COUNTRY] as const;

export function countryLabel(code: string, otherName?: string | null): string {
  if (code === OTHER_COUNTRY) return otherName ? `${otherName} (hors UEMOA)` : OTHER_COUNTRY_LABEL;
  return UEMOA_COUNTRIES.find((c) => c.code === code)?.name ?? code;
}

/** Villes principales proposées pour la localisation des annonces (saisie libre possible). */
export const MAIN_CITIES = [
  'Ouagadougou',
  'Bobo-Dioulasso',
  'Koudougou',
  'Banfora',
  'Ouahigouya',
  'Kaya',
  'Tenkodogo',
  'Fada N\'Gourma',
  'Dédougou',
  'Abidjan',
  'Dakar',
  'Bamako',
  'Niamey',
  'Lomé',
  'Cotonou',
  'Bissau'
] as const;
