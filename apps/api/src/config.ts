/**
 * Configuration du backend, validée au démarrage.
 *
 * Aucun secret n'est codé en dur. En DÉVELOPPEMENT uniquement, si les clés de
 * chiffrement ne sont pas fournies, elles sont générées aléatoirement une fois et
 * conservées dans `data/.dev-secrets.json` (fichier ignoré par Git), pour que les
 * données chiffrées restent lisibles d'un redémarrage à l'autre. En PRODUCTION, leur
 * absence empêche le démarrage.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const API_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const REPO_ROOT = resolve(API_ROOT, '..', '..');

// Charge apps/api/.env s'il existe (Node ≥ 21.7). Les variables déjà définies priment.
const envFile = resolve(API_ROOT, '.env');
if (existsSync(envFile)) {
  try {
    process.loadEnvFile(envFile);
  } catch {
    /* fichier illisible : on continue avec l'environnement courant */
  }
}

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  HOST: z.string().default('127.0.0.1'),
  DATABASE_PATH: z.string().default('data/kolis.db'),
  STORAGE_DIR: z.string().default('storage'),
  BACKUP_DIR: z.string().default('backups'),
  /** Clé AES-256 (64 caractères hexadécimaux) pour les données chiffrées au repos. */
  DATA_ENCRYPTION_KEY: z.string().regex(/^[0-9a-f]{64}$/i).optional(),
  /** Clé HMAC (≥ 64 caractères hexadécimaux) pour les empreintes de recherche. */
  HMAC_KEY: z.string().regex(/^[0-9a-f]{64,}$/i).optional(),
  WEB_ORIGIN: z.string().url().default('http://localhost:5173'),
  ADMIN_ORIGIN: z.string().url().default('http://localhost:5174'),
  /** Origines supplémentaires autorisées (séparées par des virgules), ex. prévisualisation. */
  EXTRA_ORIGINS: z.string().default(''),
  USER_SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 30).default(24 * 7),
  ADMIN_SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24).default(8),
  ADMIN_IDLE_MINUTES: z.coerce.number().int().min(5).max(240).default(30),
  /** Réseaux chargés : noms de fichiers de config/networks (sans .json), séparés par des virgules. */
  KOLIS_NETWORKS: z.string().default(''),
  /** Fichier de la chaîne locale (par défaut config/networks/local.deployed.json) — sert à isoler les tests de bout en bout. */
  LOCAL_NETWORK_FILE: z.string().optional(),
  CHAIN_POLL_INTERVAL_MS: z.coerce.number().int().min(1000).default(15000),
  WORKER_INTERVAL_MS: z.coerce.number().int().min(250).default(3000),
  /** Expédition des e-mails : vide = boîte d'envoi locale (aucun envoi réel). */
  SMTP_URL: z.string().optional(),
  MAIL_FROM: z.string().default('KOLIS-BF <no-reply@kolis.local>'),
  /** Expose les codes de vérification dans la réponse API (DÉVELOPPEMENT/TEST uniquement). */
  DEV_EXPOSE_CODES: z.enum(['true', 'false']).default('false'),
  /** Délai (heures) avant qu'une nouvelle adresse de réception vendeur devienne active. */
  RECEIVING_ADDRESS_COOLDOWN_HOURS: z.coerce.number().int().min(0).max(168).default(24),
  /** Délais de paiement et de protection (heures). */
  PAYMENT_WINDOW_HOURS: z.coerce.number().int().min(1).max(168).default(24),
  PROTECTION_WINDOW_HOURS: z.coerce.number().int().min(24).max(24 * 90).default(24 * 21)
});

// Une variable laissée vide dans .env (ex. `DATA_ENCRYPTION_KEY=` du modèle) vaut « non définie ».
const rawEnv = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined && v.trim() !== ''));
const parsed = schema.safeParse(rawEnv);
if (!parsed.success) {
  const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  throw new Error(`Configuration invalide :\n${lines}`);
}
const env = parsed.data;

function resolveApiPath(p: string): string {
  return resolve(API_ROOT, p);
}

interface Secrets {
  dataKey: Buffer;
  hmacKey: Buffer;
}

function loadSecrets(): Secrets {
  if (env.DATA_ENCRYPTION_KEY && env.HMAC_KEY) {
    return { dataKey: Buffer.from(env.DATA_ENCRYPTION_KEY, 'hex'), hmacKey: Buffer.from(env.HMAC_KEY, 'hex') };
  }
  if (env.NODE_ENV === 'production') {
    throw new Error('DATA_ENCRYPTION_KEY et HMAC_KEY sont obligatoires en production (voir .env.example).');
  }
  if (env.NODE_ENV === 'test') {
    // Tests : clés éphémères, propres au processus.
    return { dataKey: randomBytes(32), hmacKey: randomBytes(32) };
  }
  const file = resolveApiPath('data/.dev-secrets.json');
  mkdirSync(dirname(file), { recursive: true });
  if (!existsSync(file)) {
    const fresh = { DATA_ENCRYPTION_KEY: randomBytes(32).toString('hex'), HMAC_KEY: randomBytes(32).toString('hex') };
    writeFileSync(file, JSON.stringify(fresh, null, 2), { mode: 0o600 });
    console.warn(`[config] Clés de développement générées dans ${file} (ne jamais utiliser en production).`);
  }
  const stored = JSON.parse(readFileSync(file, 'utf8')) as { DATA_ENCRYPTION_KEY: string; HMAC_KEY: string };
  return {
    dataKey: Buffer.from(env.DATA_ENCRYPTION_KEY ?? stored.DATA_ENCRYPTION_KEY, 'hex'),
    hmacKey: Buffer.from(env.HMAC_KEY ?? stored.HMAC_KEY, 'hex')
  };
}

const secrets = loadSecrets();

export const config = {
  env: env.NODE_ENV,
  isProduction: env.NODE_ENV === 'production',
  isTest: env.NODE_ENV === 'test',
  port: env.PORT,
  host: env.HOST,
  apiRoot: API_ROOT,
  databasePath: env.DATABASE_PATH === ':memory:' ? ':memory:' : resolveApiPath(env.DATABASE_PATH),
  storageDir: resolveApiPath(env.STORAGE_DIR),
  backupDir: resolveApiPath(env.BACKUP_DIR),
  dataKey: secrets.dataKey,
  hmacKey: secrets.hmacKey,
  webOrigin: env.WEB_ORIGIN,
  adminOrigin: env.ADMIN_ORIGIN,
  extraOrigins: env.EXTRA_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
  userSessionTtlHours: env.USER_SESSION_TTL_HOURS,
  adminSessionTtlHours: env.ADMIN_SESSION_TTL_HOURS,
  adminIdleMinutes: env.ADMIN_IDLE_MINUTES,
  networks: env.KOLIS_NETWORKS.split(',').map((s) => s.trim()).filter(Boolean),
  localNetworkFile: env.LOCAL_NETWORK_FILE ?? null,
  chainPollIntervalMs: env.CHAIN_POLL_INTERVAL_MS,
  workerIntervalMs: env.WORKER_INTERVAL_MS,
  smtpUrl: env.SMTP_URL,
  mailFrom: env.MAIL_FROM,
  devExposeCodes: env.DEV_EXPOSE_CODES === 'true' && env.NODE_ENV !== 'production',
  receivingAddressCooldownHours: env.RECEIVING_ADDRESS_COOLDOWN_HOURS,
  paymentWindowHours: env.PAYMENT_WINDOW_HOURS,
  protectionWindowHours: env.PROTECTION_WINDOW_HOURS
} as const;

export type AppConfig = typeof config;
