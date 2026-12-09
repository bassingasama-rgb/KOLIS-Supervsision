/**
 * Limitation de débit en mémoire (fenêtre glissante simple), par clé.
 * Suffisant pour un backend central à instance unique. Les verrouillages de comptes
 * (échecs de connexion) sont, eux, persistés en base.
 */
import { tooMany } from './errors.ts';

interface Bucket {
  hits: number[];
}

const buckets = new Map<string, Bucket>();

export function hit(key: string, limit: number, windowMs: number): void {
  const now = Date.now();
  const bucket = buckets.get(key) ?? { hits: [] };
  bucket.hits = bucket.hits.filter((t) => now - t < windowMs);
  if (bucket.hits.length >= limit) {
    buckets.set(key, bucket);
    throw tooMany();
  }
  bucket.hits.push(now);
  buckets.set(key, bucket);
}

export function resetRateLimits(): void {
  buckets.clear();
}

// Nettoyage périodique pour éviter toute croissance mémoire.
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) {
    if (b.hits.every((t) => now - t > 3_600_000)) buckets.delete(k);
  }
}, 600_000).unref();
