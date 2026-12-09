/**
 * Formatage d'affichage. Aucun calcul financier en virgule flottante : les montants
 * arrivent en entiers (FCFA, cents) ou en chaînes d'unités de base (BigInt).
 */
const xof = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });

export function formatXof(amount: number): string {
  return `${xof.format(amount)} FCFA`;
}

/** 2600 → "26,00 $" (cents entiers, découpage textuel). */
export function formatUsdCents(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return '—';
  const neg = cents < 0;
  const abs = Math.abs(Math.trunc(cents));
  const units = Math.floor(abs / 100);
  const rest = String(abs % 100).padStart(2, '0');
  return `${neg ? '-' : ''}${xof.format(units)},${rest} $`;
}

/** Partagé avec l'API (calcul entier, sans flottant). */
export { formatBaseUnits } from '@kolis/shared';

const dateFmt = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' });
const dateTimeFmt = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

export function formatDate(iso: string | null | undefined): string {
  return iso ? dateFmt.format(new Date(iso)) : '—';
}

export function formatDateTime(iso: string | null | undefined): string {
  return iso ? dateTimeFmt.format(new Date(iso)) : '—';
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return '—';
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'à l\'instant';
  const m = Math.round(s / 60);
  if (m < 60) return `il y a ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `il y a ${h} h`;
  const d = Math.round(h / 24);
  if (d < 30) return `il y a ${d} j`;
  return formatDate(iso);
}

export function shortAddress(a: string | null | undefined, size = 6): string {
  if (!a) return '—';
  return a.length <= size * 2 + 3 ? a : `${a.slice(0, size)}…${a.slice(-4)}`;
}
