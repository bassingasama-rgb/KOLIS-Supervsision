import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Client, registerUser, startServer, type TestServer } from './helpers.ts';
import { db } from '../src/db/database.ts';

let srv: TestServer;
before(async () => {
  srv = await startServer();
});
after(() => srv.close());

describe('Authentification utilisateur (KOLIS-BF)', () => {
  test('inscription, vérification e-mail/téléphone, profil', async () => {
    const u = await registerUser(srv.base);
    const me = await u.client.get('/api/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.user.emailVerified, true);
    assert.equal(me.body.user.phoneVerified, true);
    assert.equal(me.body.user.kycStatus, 'NOT_STARTED');
    // Le mot de passe n'est jamais stocké en clair.
    const row = db().one<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', u.id)!;
    assert.ok(row.password_hash.startsWith('scrypt$'), row.password_hash.slice(0, 10));
    assert.ok(!row.password_hash.includes(u.password));
  });

  test('refus des mots de passe faibles et des doublons', async () => {
    const c = new Client(srv.base);
    const weak = await c.post('/api/auth/register', {
      email: 'faible@example.test', phone: '+22670999991', firstName: 'A', lastName: 'B', password: 'court', passwordConfirm: 'court', acceptTerms: true
    });
    assert.equal(weak.status, 400);
    assert.equal(weak.body.error.code, 'VALIDATION_ERROR');
    const u = await registerUser(srv.base);
    const dup = await new Client(srv.base).post('/api/auth/register', {
      email: u.email, phone: '+22670999992', firstName: 'A', lastName: 'B', password: 'MotDePasse123', passwordConfirm: 'MotDePasse123', acceptTerms: true
    });
    assert.equal(dup.status, 409);
  });

  test('connexion, mauvais mot de passe, verrouillage après 5 échecs', async () => {
    const u = await registerUser(srv.base);
    const c = new Client(srv.base);
    const ok = await c.post('/api/auth/login', { identifier: u.email, password: u.password });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const other = new Client(srv.base);
    for (let i = 0; i < 5; i++) {
      const bad = await other.post('/api/auth/login', { identifier: u.email, password: 'Mauvais12345' });
      assert.equal(bad.status, 401);
    }
    const locked = await other.post('/api/auth/login', { identifier: u.email, password: u.password });
    assert.equal(locked.status, 401, 'le bon mot de passe est refusé pendant le verrouillage');
  });

  test('déconnexion : la session est révoquée côté serveur', async () => {
    const u = await registerUser(srv.base);
    assert.equal((await u.client.post('/api/auth/logout')).status, 200);
    assert.equal((await u.client.get('/api/auth/me')).status, 401);
  });

  test('réinitialisation du mot de passe : réponse générique et révocation des sessions', async () => {
    const u = await registerUser(srv.base);
    const anon = new Client(srv.base);
    const unknown = await anon.post('/api/auth/password/forgot', { identifier: 'inconnu@example.test' });
    assert.equal(unknown.status, 200);
    assert.equal(unknown.body.message, 'Si un compte correspond, un code de réinitialisation a été émis.');
    const forgot = await anon.post('/api/auth/password/forgot', { identifier: u.email });
    assert.equal(forgot.body.message, unknown.body.message);
    const bad = await anon.post('/api/auth/password/reset', { identifier: u.email, code: '000000', password: 'NouveauPass456', passwordConfirm: 'NouveauPass456' });
    assert.equal(bad.status, 400);
    const reset = await anon.post('/api/auth/password/reset', { identifier: u.email, code: forgot.body.devCodes.email, password: 'NouveauPass456', passwordConfirm: 'NouveauPass456' });
    assert.equal(reset.status, 200, JSON.stringify(reset.body));
    assert.equal((await u.client.get('/api/auth/me')).status, 401, 'ancienne session révoquée');
    const relog = await new Client(srv.base).post('/api/auth/login', { identifier: u.email, password: 'NouveauPass456' });
    assert.equal(relog.status, 200);
  });

  test('limitation de débit des inscriptions par adresse IP', async () => {
    const c = new Client(srv.base);
    const statuses: number[] = [];
    for (let i = 0; i < 15; i++) {
      const r = await c.post('/api/auth/register', { email: `flood${i}@example.test`, phone: `+2267055${String(i).padStart(4, '0')}`, firstName: 'F', lastName: 'L', password: 'MotDePasse123', passwordConfirm: 'MotDePasse123', acceptTerms: true });
      statuses.push(r.status);
    }
    assert.ok(statuses.includes(429), `429 attendu, obtenu ${statuses.join(',')}`);
  });

  test('protection CSRF : en-tête client et origine', async () => {
    const res1 = await fetch(`${srv.base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(res1.status, 403);
    const res2 = await fetch(`${srv.base}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-kolis-client': 'web', origin: 'https://evil.example' },
      body: '{}'
    });
    assert.equal(res2.status, 403);
    assert.equal(((await res2.json()) as { error: { code: string } }).error.code, 'ORIGIN_REJECTED');
  });

  test('profil : modification et verrouillage du nom pendant le KYC', async () => {
    const u = await registerUser(srv.base);
    const p = await u.client.patch('/api/account', { displayName: 'Boutique Awa', city: 'Ouagadougou' });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.equal(p.body.profile.city, 'Ouagadougou');
    db().run("UPDATE users SET kyc_status = 'PENDING' WHERE id = ?", u.id);
    const locked = await u.client.patch('/api/account', { lastName: 'Autre' });
    assert.equal(locked.status, 409);
  });
});
