/**
 * Outils d'intégration : application réelle sur un port éphémère, client HTTP
 * avec cookies, fabriques d'utilisateurs et d'administrateurs passant par les
 * VRAIES routes (inscription, vérification, MFA).
 */
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { config } from '../src/config.ts';
import { db, openDatabase } from '../src/db/database.ts';
import { seedReferenceData } from '../src/db/seed.ts';
import { createApp } from '../src/app.ts';
import { resetRateLimits } from '../src/lib/rateLimit.ts';
import { createOwner } from '../src/modules/admin/ownerSetup.ts';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { currentStep, totpAt } from '../src/lib/totp.ts';

export interface TestServer {
  base: string;
  close(): Promise<void>;
}

export async function startServer(): Promise<TestServer> {
  openDatabase(':memory:');
  seedReferenceData();
  resetRateLimits();
  const server: Server = createApp().listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', () => r()));
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((r) => server.close(() => r()))
  };
}

export interface ApiResponse<T = any> {
  status: number;
  body: T;
  headers: Headers;
}

export class Client {
  private cookies = new Map<string, string>();
  constructor(
    private base: string,
    private surface: 'web' | 'admin' = 'web'
  ) {}

  async req<T = any>(method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}): Promise<ApiResponse<T>> {
    const headers: Record<string, string> = {
      'x-kolis-client': this.surface,
      origin: this.surface === 'web' ? config.webOrigin : config.adminOrigin,
      ...extraHeaders
    };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (this.cookies.size) headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(this.base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const idx = pair!.indexOf('=');
      const name = pair!.slice(0, idx);
      const value = pair!.slice(idx + 1);
      if (!value || /Max-Age=0/.test(c)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    const type = res.headers.get('content-type') ?? '';
    const parsed = type.includes('application/json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, body: parsed as T, headers: res.headers };
  }
  get<T = any>(path: string) {
    return this.req<T>('GET', path);
  }
  post<T = any>(path: string, body: unknown = {}) {
    return this.req<T>('POST', path, body);
  }
  patch<T = any>(path: string, body: unknown = {}) {
    return this.req<T>('PATCH', path, body);
  }
  del<T = any>(path: string) {
    return this.req<T>('DELETE', path);
  }
}

let seq = 0;
export function uniq(): number {
  return ++seq;
}

/** Inscription + vérification e-mail et téléphone via l'API. */
export async function registerUser(base: string, opts: { firstName?: string; lastName?: string } = {}) {
  // Toutes les inscriptions de test viennent de 127.0.0.1 : on remet à zéro le compteur par IP.
  resetRateLimits();
  const n = uniq();
  const c = new Client(base);
  const email = `user${n}.${Date.now()}@example.test`;
  const phone = `+22670${String(100000 + n).padStart(6, '0')}`;
  const password = 'MotDePasse123';
  const r = await c.post('/api/auth/register', {
    email,
    phone,
    firstName: opts.firstName ?? 'Awa',
    lastName: opts.lastName ?? `Test${n}`,
    password,
    passwordConfirm: password,
    acceptTerms: true
  });
  if (r.status !== 201) throw new Error(`register ${r.status} ${JSON.stringify(r.body)}`);
  const codes = r.body.devCodes as { email: string; phone: string };
  const v1 = await c.post('/api/auth/verify', { channel: 'EMAIL', code: codes.email });
  const v2 = await c.post('/api/auth/verify', { channel: 'PHONE', code: codes.phone });
  if (v1.status !== 200 || v2.status !== 200) throw new Error(`verify ${JSON.stringify(v1.body)} ${JSON.stringify(v2.body)}`);
  return { client: c, email, phone, password, id: r.body.user.id as string };
}

export function totpNow(secret: string, offset = 0): string {
  return totpAt(secret, currentStep() + offset);
}

/** Propriétaire créé par la procédure contrôlée + connexion + enrôlement MFA. */
export async function setupOwner(base: string) {
  const email = 'owner@kolis.test';
  const password = 'ProprietaireSur2026';
  createOwner({ email, fullName: 'Propriétaire Test', password });
  const c = new Client(base, 'admin');
  const login = await c.post('/admin-api/auth/login', { email, password });
  if (login.status !== 200) throw new Error(`owner login ${JSON.stringify(login.body)}`);
  const setup = await c.post('/admin-api/auth/mfa/setup');
  const secret = setup.body.secret as string;
  const en = await c.post('/admin-api/auth/mfa/enable', { code: totpNow(secret) });
  if (en.status !== 200) throw new Error(`owner mfa ${JSON.stringify(en.body)}`);
  const id = db().one<{ id: string }>('SELECT id FROM administrators WHERE email = ?', email)!.id;
  // Ouvre le mode élevé (5 min) avec le code du pas suivant (l'anti-rejeu interdit le pas déjà utilisé).
  const el = await c.post('/admin-api/auth/step-up', { code: totpNow(secret, 1) });
  if (el.status !== 200) throw new Error(`owner step-up ${JSON.stringify(el.body)}`);
  return { client: c, email, password, secret, id, recoveryCodes: en.body.recoveryCodes as string[] };
}

export type Owner = Awaited<ReturnType<typeof setupOwner>>;

/** Administrateur créé par le propriétaire, premier accès complet (MFA + mot de passe définitif). */
export async function createAdminWithRoles(base: string, owner: Owner, roleKeys: string[], email = `admin${uniq()}.${Date.now()}@kolis.test`) {
  const roles = (await owner.client.get('/admin-api/team/roles')).body.roles as Array<{ id: string; key: string }>;
  const roleIds = roles.filter((r) => roleKeys.includes(r.key)).map((r) => r.id);
  const res = await owner.client.post('/admin-api/team/admins', { email, fullName: 'Agent Test', roleIds });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  // Première connexion : mot de passe provisoire → MFA → changement obligatoire.
  const c = new Client(base, 'admin');
  const login = await c.post('/admin-api/auth/login', { email, password: res.body.temporaryPassword });
  assert.equal(login.body.next, 'MFA_SETUP');
  assert.equal(login.body.mustChangePassword, true);
  const setup = await c.post('/admin-api/auth/mfa/setup');
  const en = await c.post('/admin-api/auth/mfa/enable', { code: totpNow(setup.body.secret) });
  assert.equal(en.status, 200);
  assert.equal(en.body.recoveryCodes.length, 10);
  const blocked = await c.get('/admin-api/kyc');
  assert.equal(blocked.body.error.code, 'PASSWORD_CHANGE_REQUIRED');
  const pw = 'NouveauMotDePasse2026';
  const ch = await c.post('/admin-api/auth/password/change', { currentPassword: res.body.temporaryPassword, password: pw, passwordConfirm: pw });
  assert.equal(ch.status, 200, JSON.stringify(ch.body));
  return { client: c, id: res.body.admin.id as string, email, secret: setup.body.secret as string, password: pw };
}


/** Fichier image factice mais au format reconnu (signature PNG) — contenu unique à chaque appel. */
export function fakePng(): string {
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(64)]).toString('base64');
}

/**
 * Utilisateur vérifié pour les tests marchands. Le parcours KYC complet est testé
 * dans kyc.test.ts ; ici, l'approbation est posée directement (fixture de test).
 */
export async function verifiedUser(base: string, firstName = 'Awa') {
  const u = await registerUser(base, { firstName });
  db().run("UPDATE users SET kyc_status = 'APPROVED' WHERE id = ?", u.id);
  return u;
}
