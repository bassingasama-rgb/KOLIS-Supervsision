/**
 * Dates des textes produits par le serveur (chronologies, notifications). Les montants
 * se formatent avec formatBaseUnits (assets.ts), en calcul entier.
 */

/** Fuseau de référence des messages générés par le serveur (Burkina Faso, UTC+0). */
const SERVER_TZ = 'Africa/Ouagadougou';
const serverDateTime = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short', timeZone: SERVER_TZ });

/** Date lisible pour les textes produits côté serveur : « 8 janvier 2027 à 10:35 (heure de Ouagadougou) ». */
export function formatServerDateTime(date: Date | string | number): string {
  return `${serverDateTime.format(new Date(date))} (heure de Ouagadougou)`;
}
