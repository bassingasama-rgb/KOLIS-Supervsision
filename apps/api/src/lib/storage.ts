/**
 * Stockage de fichiers.
 *
 *  - PRIVÉ (KYC, pièces jointes, preuves) : chiffré AES-256-GCM, rangé hors de toute
 *    racine web dans `storage/private/`. Lu uniquement par le backend après contrôle
 *    d'accès. Le nom de fichier est aléatoire : il ne révèle rien.
 *  - PUBLIC (photos d'annonces) : `storage/public/`, servi en lecture seule.
 *
 * Le type de fichier est déterminé par sa SIGNATURE binaire (magic bytes), jamais par
 * l'extension ou le type annoncé par le client.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { config } from '../config.ts';
import { decryptBuffer, encryptBuffer, sha256Hex } from './crypto.ts';
import { badRequest } from './errors.ts';

export type AllowedMime = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';

export function sniffMime(buf: Buffer): AllowedMime | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  return null;
}

export interface DecodedUpload {
  buffer: Buffer;
  mime: AllowedMime;
  sha256: string;
  size: number;
}

/** Décode une donnée base64 (éventuellement préfixée `data:…;base64,`) et valide type et taille. */
export function decodeUpload(data: string, opts: { maxBytes: number; allowed: readonly AllowedMime[]; field: string }): DecodedUpload {
  const b64 = data.includes(',') && data.startsWith('data:') ? data.slice(data.indexOf(',') + 1) : data;
  if (!/^[A-Za-z0-9+/=\s]+$/.test(b64)) throw badRequest('INVALID_FILE', `Fichier « ${opts.field} » illisible.`);
  const buffer = Buffer.from(b64, 'base64');
  if (buffer.length === 0) throw badRequest('INVALID_FILE', `Fichier « ${opts.field} » vide.`);
  if (buffer.length > opts.maxBytes) {
    throw badRequest('FILE_TOO_LARGE', `Fichier « ${opts.field} » trop volumineux (maximum ${Math.round(opts.maxBytes / 1024 / 1024)} Mo).`);
  }
  const mime = sniffMime(buffer);
  if (!mime || !opts.allowed.includes(mime)) {
    throw badRequest('INVALID_FILE_TYPE', `Fichier « ${opts.field} » : format non accepté (${opts.allowed.join(', ')}).`);
  }
  return { buffer, mime, sha256: sha256Hex(buffer), size: buffer.length };
}

function privateDir(): string {
  const dir = join(config.storageDir, 'private');
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function publicDir(): string {
  const dir = join(config.storageDir, 'public');
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function storePrivate(buf: Buffer): string {
  const key = randomBytes(24).toString('hex');
  writeFileSync(join(privateDir(), `${key}.bin`), encryptBuffer(buf), { mode: 0o600 });
  return key;
}

export function readPrivate(key: string): Buffer {
  if (!/^[0-9a-f]{48}$/.test(key)) throw new Error('Clé de stockage invalide');
  const path = join(privateDir(), `${key}.bin`);
  if (!existsSync(path)) throw new Error('Fichier privé introuvable');
  return decryptBuffer(readFileSync(path));
}

const EXT: Record<AllowedMime, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };

export function storePublicImage(upload: DecodedUpload): string {
  const dir = join(publicDir(), 'listings');
  mkdirSync(dir, { recursive: true });
  const name = `${randomBytes(16).toString('hex')}.${EXT[upload.mime]}`;
  writeFileSync(join(dir, name), upload.buffer);
  return `/media/listings/${name}`;
}
