/**
 * Outils communs aux scripts de DÉMONSTRATION de l'environnement local.
 * Ils passent par les VRAIES routes de l'API démarrée (aucun contournement des règles
 * de sécurité) et ne servent qu'en local.
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { randomBytes, randomInt } from 'node:crypto';

export const API = process.env.KOLIS_API_URL ?? 'http://127.0.0.1:4000';
const WEB_ORIGIN = process.env.KOLIS_WEB_ORIGIN ?? 'http://localhost:5173';
const ADMIN_ORIGIN = process.env.KOLIS_ADMIN_ORIGIN ?? 'http://localhost:5174';
export const LOCAL_DIR = process.env.KOLIS_LOCAL_DIR ?? join(process.cwd(), '..', '..', 'kolis-local');

/** Client HTTP avec cookies, présenté comme KOLIS-BF ou KOLIS SUPERVISION ADMIN (contrôle d'origine). */
export class Client {
  private cookies = new Map<string, string>();
  constructor(private surface: 'web' | 'admin') {}
  async req(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
    const headers: Record<string, string> = { 'x-kolis-client': this.surface, origin: this.surface === 'web' ? WEB_ORIGIN : ADMIN_ORIGIN };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (this.cookies.size) headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair!.indexOf('=');
      const v = pair!.slice(i + 1);
      if (!v || /Max-Age=0/.test(c)) this.cookies.delete(pair!.slice(0, i));
      else this.cookies.set(pair!.slice(0, i), v);
    }
    const type = res.headers.get('content-type') ?? '';
    return { status: res.status, body: type.includes('json') ? await res.json() : await res.text() };
  }
  get(path: string) {
    return this.req('GET', path);
  }
  post(path: string, body: unknown = {}) {
    return this.req('POST', path, body);
  }
}

export async function assertApiUp(): Promise<void> {
  try {
    const r = await fetch(`${API}/health`, { signal: AbortSignal.timeout(3000) });
    if ((await r.json()).service === 'kolis-api') return;
  } catch {
    /* ci-dessous */
  }
  console.error(`✖ L'API KOLIS ne répond pas sur ${API}. Démarrez d'abord KOLIS (windows\\START-KOLIS.cmd).`);
  process.exit(1);
}

export function errorText(body: any): string {
  const e = body?.error;
  if (!e) return JSON.stringify(body);
  const fields = e.details?.fields ? ` — ${Object.entries(e.details.fields).map(([k, v]) => `${k} : ${v}`).join(' ; ')}` : '';
  return `${e.message ?? e.code}${fields}`;
}

/** Mot de passe aléatoire (jamais fixé dans le code), affiché une seule fois. */
export function randomPassword(): string {
  return `Demo-${randomBytes(9).toString('base64url')}${randomInt(10, 99)}`;
}
export const randomDigits = (n: number) => Array.from({ length: n }, () => randomInt(0, 10)).join('');

/** Enregistre les identifiants de démonstration dans kolis-local/ (dossier local ignoré par Git). */
export function saveCredentials(lines: string[]): string {
  mkdirSync(LOCAL_DIR, { recursive: true });
  const file = join(LOCAL_DIR, 'comptes-demo.txt');
  appendFileSync(
    file,
    [`\n# ${new Date().toLocaleString('fr-FR')} — COMPTES DE DÉMONSTRATION (environnement local uniquement, aucune valeur réelle)`, ...lines, ''].join('\n')
  );
  return file;
}

// ---------------------------------------------------------------- image PNG de démonstration
function crc32(buf: Buffer): number {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
/**
 * Image PNG valide (bandes diagonales jaune/noir « échantillon ») : visiblement un
 * document de DÉMONSTRATION, jamais une vraie pièce d'identité ; couleur propre au
 * recto, au verso et au selfie.
 */
export function demoPng(variant: 'recto' | 'verso' | 'selfie' = 'recto', width = 360, height = 228): string {
  const rows: Buffer[] = [];
  const accent: Record<string, [number, number, number]> = { recto: [250, 204, 21], verso: [56, 189, 248], selfie: [134, 239, 172] };
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x++) {
      const stripe = Math.floor((x + y) / 24) % 2 === 0;
      const border = x < 6 || y < 6 || x >= width - 6 || y >= height - 6;
      const [r, g, b] = border ? [180, 30, 30] : stripe ? accent[variant]! : [30, 30, 30];
      row[1 + x * 3] = r;
      row[2 + x * 3] = g;
      row[3 + x * 3] = b;
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    // Identifiant aléatoire : chaque fichier est unique (empreinte SHA-256 distincte).
    chunk('tEXt', Buffer.from(`Comment\0KOLIS - ${variant} de DEMONSTRATION, sans valeur - ${randomBytes(8).toString('hex')}`, 'latin1')),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0))
  ]);
  return png.toString('base64');
}
