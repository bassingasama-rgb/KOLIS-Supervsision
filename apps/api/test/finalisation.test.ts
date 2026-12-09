/**
 * Audit de finalisation : couverture des fonctionnalités développées mais encore
 * non testées (docs/AUDIT_FINALISATION.md, statut « D ») et des compléments ajoutés
 * pendant l'audit (accusés de lecture, consultation encadrée d'un message signalé,
 * récupération du compte propriétaire).
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Client, createAdminWithRoles, registerUser, setupOwner, startServer, totpNow, verifiedUser, type Owner, type TestServer } from './helpers.ts';
import { db } from '../src/db/database.ts';
import { resetRateLimits } from '../src/lib/rateLimit.ts';
import { recoverOwner } from '../src/modules/admin/ownerSetup.ts';

let srv: TestServer;
let owner: Owner;

before(async () => {
  srv = await startServer();
  owner = await setupOwner(srv.base);
});
after(() => srv.close());

const auditCount = (action: string, resourceId?: string) =>
  resourceId
    ? db().one<{ n: number }>('SELECT COUNT(*) n FROM audit_logs WHERE action = ? AND resource_id = ?', action, resourceId)!.n
    : db().one<{ n: number }>('SELECT COUNT(*) n FROM audit_logs WHERE action = ?', action)!.n;

/** Commande sans paiement (statut initial) entre un acheteur et un vendeur vérifiés. */
async function orderBetween() {
  const seller = await verifiedUser(srv.base, 'Vendeur');
  const buyer = await verifiedUser(srv.base, 'Acheteur');
  const cats = (await seller.client.get('/api/categories')).body.categories;
  const l = await seller.client.post('/api/my/listings', {
    title: 'Sac de riz local 25 kg',
    description: 'Riz local décortiqué, sac de 25 kg, récolte de la saison en cours.',
    kind: 'PRODUCT',
    categoryId: cats[0].id,
    priceXof: 17500,
    quantity: 5,
    city: 'Bobo-Dioulasso',
    publish: true
  });
  assert.equal(l.status, 201, JSON.stringify(l.body));
  const o = await buyer.client.post('/api/orders', { listingId: l.body.listing.id, quantity: 1, shippingAddress: 'Secteur 22, Bobo-Dioulasso' });
  assert.equal(o.status, 201, JSON.stringify(o.body));
  return { seller, buyer, listingId: l.body.listing.id as string, order: o.body.order as { id: string; reference: string } };
}

describe('Inscription : vérification des canaux', () => {
  test('renvoi du code, canal déjà vérifié, code invalide, plafond de renvois', async () => {
    resetRateLimits();
    const c = new Client(srv.base);
    const r = await c.post('/api/auth/register', {
      email: `verif.${Date.now()}@example.test`,
      phone: '+22670999001',
      firstName: 'Salif',
      lastName: 'Verif',
      password: 'MotDePasse123',
      passwordConfirm: 'MotDePasse123',
      acceptTerms: true
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal((await c.post('/api/auth/verify', { channel: 'EMAIL', code: '000000' })).body.error?.code, 'INVALID_CODE');
    const resend = await c.post('/api/auth/verify/resend', { channel: 'EMAIL' });
    assert.equal(resend.status, 200);
    assert.equal(resend.body.delivery, 'LOCAL_OUTBOX', 'aucun envoi réel : file locale');
    assert.match(resend.body.devCodes.email, /^\d{6}$/);
    // Le nouveau code fonctionne.
    const ok = await c.post('/api/auth/verify', { channel: 'EMAIL', code: resend.body.devCodes.email });
    assert.equal(ok.status, 200);
    assert.ok(ok.body.user.emailVerified);
    assert.equal((await c.post('/api/auth/verify/resend', { channel: 'EMAIL' })).body.error?.code, 'ALREADY_VERIFIED');
    // Plafond : 3 renvois par canal et par quart d'heure.
    for (let i = 0; i < 3; i++) assert.equal((await c.post('/api/auth/verify/resend', { channel: 'PHONE' })).status, 200);
    assert.equal((await c.post('/api/auth/verify/resend', { channel: 'PHONE' })).status, 429);
  });
});

describe('Sessions et double authentification (utilisateur)', () => {
  test('liste des sessions, révocation ciblée et « déconnecter les autres appareils »', async () => {
    const u = await registerUser(srv.base);
    const second = new Client(srv.base);
    const third = new Client(srv.base);
    for (const c of [second, third]) assert.equal((await c.post('/api/auth/login', { identifier: u.email, password: u.password })).status, 200);
    const list = await u.client.get('/api/auth/sessions');
    assert.equal(list.body.sessions.length, 3);
    assert.equal(list.body.sessions.filter((s: { current: boolean }) => s.current).length, 1);
    // Révocation d'une session précise.
    const target = (await second.get('/api/auth/sessions')).body.sessions.find((s: { current: boolean }) => s.current).id;
    assert.equal((await u.client.del(`/api/auth/sessions/${target}`)).body.revoked, 1);
    assert.equal((await second.get('/api/auth/me')).status, 401);
    // Un utilisateur ne peut pas révoquer la session d'un autre.
    const other = await registerUser(srv.base);
    const otherSession = (await other.client.get('/api/auth/sessions')).body.sessions[0].id;
    assert.equal((await u.client.del(`/api/auth/sessions/${otherSession}`)).body.revoked, 0);
    assert.equal((await other.client.get('/api/auth/me')).status, 200);
    // Toutes les autres.
    assert.equal((await u.client.post('/api/auth/sessions/revoke-others')).body.revoked, 1);
    assert.equal((await third.get('/api/auth/me')).status, 401);
    assert.equal((await u.client.get('/api/auth/me')).status, 200, 'la session courante reste active');
    assert.equal(auditCount('SESSIONS_REVOKED', u.id), 1);
  });

  test('activation, connexion avec code, anti-rejeu et désactivation de la MFA', async () => {
    const u = await registerUser(srv.base);
    const setup = await u.client.post('/api/auth/mfa/setup');
    assert.match(setup.body.otpauthUri, /^otpauth:\/\/totp\//);
    assert.equal((await u.client.post('/api/auth/mfa/enable', { code: '000000' })).body.error?.code, 'INVALID_CODE');
    assert.equal((await u.client.post('/api/auth/mfa/enable', { code: totpNow(setup.body.secret) })).status, 200);
    assert.equal((await u.client.post('/api/auth/mfa/setup')).body.error?.code, 'MFA_ALREADY_ENABLED');
    const c = new Client(srv.base);
    const step1 = await c.post('/api/auth/login', { identifier: u.email, password: u.password });
    assert.equal(step1.body.mfaRequired, true);
    assert.equal((await c.get('/api/auth/me')).status, 401, 'pas de session sans le second facteur');
    // Le code déjà utilisé à l'activation est refusé (anti-rejeu).
    assert.equal((await c.post('/api/auth/login', { identifier: u.email, password: u.password, totp: totpNow(setup.body.secret) })).status, 401);
    const ok = await c.post('/api/auth/login', { identifier: u.email, password: u.password, totp: totpNow(setup.body.secret, 1) });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    // Le code du pas déjà consommé est refusé pour la désactivation aussi.
    assert.equal((await c.post('/api/auth/mfa/disable', { password: u.password, code: totpNow(setup.body.secret, 1) })).body.error?.code, 'INVALID_CODE');
    // Simule le passage du temps (pas de 30 s) plutôt que d'attendre réellement.
    db().run('UPDATE users SET mfa_last_step = mfa_last_step - 2 WHERE id = ?', u.id);
    assert.equal((await c.post('/api/auth/mfa/disable', { password: 'mauvais', code: totpNow(setup.body.secret) })).body.error?.code, 'WRONG_PASSWORD');
    assert.equal((await c.post('/api/auth/mfa/disable', { password: u.password, code: totpNow(setup.body.secret) })).status, 200);
    const plain = new Client(srv.base);
    const relog = await plain.post('/api/auth/login', { identifier: u.email, password: u.password });
    assert.equal(relog.status, 200);
    assert.equal(relog.body.mfaRequired, undefined);
  });
});

describe('Profil vendeur public, notifications et historique', () => {
  test('profil vendeur : statistiques publiques, aucune donnée personnelle, vendeur suspendu masqué', async () => {
    const { seller } = await orderBetween();
    const p = await new Client(srv.base).get(`/api/sellers/${seller.id}`);
    assert.equal(p.status, 200);
    assert.equal(p.body.seller.kycVerified, true);
    assert.equal(p.body.seller.activeListings, 1);
    assert.equal(p.body.seller.completedSales, 0);
    const raw = JSON.stringify(p.body);
    assert.ok(!raw.includes(seller.email) && !raw.includes(seller.phone), 'ni e-mail ni téléphone exposés');
    db().run("UPDATE users SET account_status = 'SUSPENDED' WHERE id = ?", seller.id);
    assert.equal((await new Client(srv.base).get(`/api/sellers/${seller.id}`)).status, 404);
    db().run("UPDATE users SET account_status = 'ACTIVE' WHERE id = ?", seller.id);
  });

  test('notifications : non lues, lecture unitaire, tout marquer lu, isolement par destinataire', async () => {
    const { seller, buyer } = await orderBetween();
    const list = await seller.client.get('/api/notifications?unread=true');
    assert.ok(list.body.unread >= 1, 'le vendeur est notifié de la commande');
    const first = list.body.items[0];
    assert.equal((await buyer.client.post(`/api/notifications/${first.id}/read`)).status, 404, 'notification d\'autrui');
    assert.equal((await seller.client.post(`/api/notifications/${first.id}/read`)).status, 200);
    const after1 = await seller.client.get('/api/notifications');
    assert.equal(after1.body.unread, list.body.unread - 1);
    assert.ok(after1.body.items.find((n: { id: string }) => n.id === first.id).readAt);
    await seller.client.post('/api/notifications/read-all');
    assert.equal((await seller.client.get('/api/notifications')).body.unread, 0);
    assert.equal((await seller.client.get('/api/notifications?unread=true')).body.items.length, 0);
  });

  test('historique : filtres par rôle, par statut et recherche par référence', async () => {
    const { seller, buyer, order } = await orderBetween();
    const asBuyer = await buyer.client.get('/api/orders?role=BUYER');
    assert.deepEqual(asBuyer.body.items.map((o: { id: string }) => o.id), [order.id]);
    assert.equal((await buyer.client.get('/api/orders?role=SELLER')).body.items.length, 0);
    assert.equal((await seller.client.get('/api/orders?role=SELLER')).body.items.length, 1);
    assert.equal((await buyer.client.get('/api/orders?filter=IN_PROGRESS')).body.items.length, 1);
    assert.equal((await buyer.client.get('/api/orders?filter=COMPLETED')).body.items.length, 0);
    assert.equal((await buyer.client.get(`/api/orders?q=${encodeURIComponent(order.reference)}`)).body.items.length, 1);
    assert.equal((await buyer.client.get('/api/orders?q=INEXISTANT')).body.items.length, 0);
    assert.equal((await buyer.client.get('/api/orders?filter=INCONNU')).status, 400);
    // Annulation avant paiement : passe dans le filtre « Annulées ».
    assert.equal((await buyer.client.post(`/api/orders/${order.id}/cancel`, { reason: 'Je me suis trompé de quantité.' })).status, 200);
    assert.equal((await buyer.client.get('/api/orders?filter=CANCELLED')).body.items.length, 1);
  });
});

describe('Messagerie : accusés de lecture et signalement d\'un message', () => {
  test('« Lu » quand l\'autre partie a ouvert la conversation', async () => {
    const { seller, buyer, order } = await orderBetween();
    const sent = await buyer.client.post(`/api/orders/${order.id}/messages`, { body: 'Bonjour, livrez-vous le samedi ?' });
    assert.equal(sent.status, 201);
    assert.equal(sent.body.counterpartReadAt, null, 'le vendeur n\'a pas encore lu');
    assert.equal((await buyer.client.get(`/api/orders/${order.id}/messages`)).body.counterpartReadAt, null);
    await seller.client.get(`/api/orders/${order.id}/messages`);
    const seen = await buyer.client.get(`/api/orders/${order.id}/messages`);
    assert.ok(seen.body.counterpartReadAt >= seen.body.messages[0].createdAt, 'message lu par le vendeur');
  });

  test('signalement par un participant, consultation du seul message par la modération, justifiée et journalisée', async () => {
    const { seller, buyer, order } = await orderBetween();
    await seller.client.post(`/api/orders/${order.id}/messages`, { body: 'Payez-moi plutôt directement par Mobile Money.' });
    await seller.client.post(`/api/orders/${order.id}/messages`, { body: 'Autre message, non signalé.' });
    const msgs = (await buyer.client.get(`/api/orders/${order.id}/messages`)).body.messages;
    const target = msgs[0];
    // Règles du signalement : participant uniquement, pas ses propres messages.
    const outsider = await verifiedUser(srv.base);
    assert.notEqual((await outsider.client.post('/api/reports', { targetType: 'MESSAGE', messageId: target.id, reason: 'FRAUD' })).status, 201);
    assert.notEqual((await seller.client.post('/api/reports', { targetType: 'MESSAGE', messageId: target.id, reason: 'FRAUD' })).status, 201);
    const rep = await buyer.client.post('/api/reports', { targetType: 'MESSAGE', messageId: target.id, reason: 'FRAUD', details: 'Tentative de paiement hors séquestre.' });
    assert.equal(rep.status, 201, JSON.stringify(rep.body));

    const moderator = await createAdminWithRoles(srv.base, owner, ['marketplace']);
    const kyc = await createAdminWithRoles(srv.base, owner, ['kyc']);
    const listed = (await moderator.client.get('/admin-api/moderation/reports?targetType=MESSAGE')).body.items;
    const report = listed.find((r: { messageId: string }) => r.messageId === target.id);
    assert.ok(report);
    assert.equal(report.details, 'Tentative de paiement hors séquestre.');
    assert.ok(!JSON.stringify(listed).includes('Mobile Money'), 'la liste n\'expose pas le contenu du message');

    const path = `/admin-api/moderation/reports/${report.id}/message`;
    assert.equal((await kyc.client.post(path, { justification: 'Contrôle de routine du signalement.' })).status, 403, 'permission reports.manage exigée');
    assert.equal((await moderator.client.post(path, { justification: 'court' })).status, 400, 'justification obligatoire');
    assert.equal(auditCount('REPORTED_MESSAGE_CONSULTED', report.id), 0);
    const consult = await moderator.client.post(path, { justification: 'Vérification d\'un signalement de fraude.' });
    assert.equal(consult.status, 200, JSON.stringify(consult.body));
    assert.equal(consult.body.message.id, target.id);
    assert.equal(consult.body.message.body, 'Payez-moi plutôt directement par Mobile Money.');
    assert.equal(consult.body.message.order.reference, order.reference);
    assert.ok(!JSON.stringify(consult.body).includes('Autre message'), 'seul le message signalé est révélé');
    const entry = db().one<{ justification: string; actor_id: string }>("SELECT justification, actor_id FROM audit_logs WHERE action = 'REPORTED_MESSAGE_CONSULTED' AND resource_id = ?", report.id)!;
    assert.equal(entry.justification, 'Vérification d\'un signalement de fraude.');
    assert.equal(entry.actor_id, moderator.id);

    // Un signalement d'annonce n'ouvre aucun message.
    const lrep = await buyer.client.post('/api/reports', { targetType: 'USER', userId: seller.id, reason: 'SPAM' });
    assert.equal(lrep.status, 201);
    const userReport = (await moderator.client.get('/admin-api/moderation/reports?targetType=USER')).body.items[0];
    assert.equal((await moderator.client.post(`/admin-api/moderation/reports/${userReport.id}/message`, { justification: 'Vérification d\'un signalement.' })).body.error?.code, 'NOT_A_MESSAGE_REPORT');
  });
});

describe('Sécurité administrative', () => {
  test('codes de secours : usage unique, journalisés', async () => {
    const a = await createAdminWithRoles(srv.base, owner, ['support']);
    // Codes générés à l'enrôlement : on en régénère la connaissance via un nouvel enrôlement contrôlé.
    db().run("UPDATE administrators SET mfa_enabled = 0, mfa_secret_enc = NULL, recovery_codes = '[]' WHERE id = ?", a.id);
    const c = new Client(srv.base, 'admin');
    assert.equal((await c.post('/admin-api/auth/login', { email: a.email, password: a.password })).body.next, 'MFA_SETUP');
    const setup = await c.post('/admin-api/auth/mfa/setup');
    const codes = (await c.post('/admin-api/auth/mfa/enable', { code: totpNow(setup.body.secret) })).body.recoveryCodes as string[];
    const stored = db().one<{ recovery_codes: string }>('SELECT recovery_codes FROM administrators WHERE id = ?', a.id)!.recovery_codes;
    assert.ok(!codes.some((code) => stored.includes(code)), 'seules les empreintes sont conservées');

    const d = new Client(srv.base, 'admin');
    assert.equal((await d.post('/admin-api/auth/login', { email: a.email, password: a.password })).body.next, 'MFA_VERIFY');
    assert.equal((await d.post('/admin-api/auth/mfa/verify', { recoveryCode: codes[0]!.toLowerCase() })).status, 200, 'insensible à la casse');
    assert.equal((await d.get('/admin-api/auth/me')).body.mfaPassed, true);
    const e = new Client(srv.base, 'admin');
    await e.post('/admin-api/auth/login', { email: a.email, password: a.password });
    assert.equal((await e.post('/admin-api/auth/mfa/verify', { recoveryCode: codes[0] })).status, 401, 'code de secours à usage unique');
    assert.equal(auditCount('ADMIN_RECOVERY_CODE_USED', a.id), 1);
  });

  test('sessions administrateur : « déconnecter les autres », révocation et réinitialisation par le propriétaire', async () => {
    const a = await createAdminWithRoles(srv.base, owner, ['support']);
    const other = new Client(srv.base, 'admin');
    await other.post('/admin-api/auth/login', { email: a.email, password: a.password });
    assert.equal((await other.post('/admin-api/auth/mfa/verify', { code: totpNow(a.secret, 1) })).status, 200);
    assert.equal((await a.client.get('/admin-api/auth/sessions')).body.sessions.length, 2);
    assert.equal((await a.client.post('/admin-api/auth/sessions/revoke-others')).body.revoked, 1);
    assert.equal((await other.get('/admin-api/auth/me')).status, 401);

    // Révocation par le propriétaire (mode élevé ouvert par setupOwner) ; un administrateur ne le peut pas.
    assert.equal((await a.client.post(`/admin-api/team/admins/${a.id}/revoke-sessions`, { reason: 'test' })).status, 403);
    const rev = await owner.client.post(`/admin-api/team/admins/${a.id}/revoke-sessions`, { reason: 'Poste de travail partagé' });
    assert.equal(rev.status, 200, JSON.stringify(rev.body));
    assert.equal(rev.body.revoked, 1);
    assert.equal((await a.client.get('/admin-api/auth/me')).status, 401);

    const reset = await owner.client.post(`/admin-api/team/admins/${a.id}/reset-access`, { reason: 'Téléphone MFA perdu' });
    assert.equal(reset.status, 200, JSON.stringify(reset.body));
    assert.equal((await new Client(srv.base, 'admin').post('/admin-api/auth/login', { email: a.email, password: a.password })).status, 401, 'ancien mot de passe invalide');
    const fresh = new Client(srv.base, 'admin');
    const login = await fresh.post('/admin-api/auth/login', { email: a.email, password: reset.body.temporaryPassword });
    assert.equal(login.body.next, 'MFA_SETUP', 'MFA à reconfigurer');
    assert.equal(login.body.mustChangePassword, true);
    assert.equal(auditCount('ADMIN_ACCESS_RESET', a.id), 1);
    // Le compte propriétaire est protégé contre ces opérations.
    assert.equal((await owner.client.post(`/admin-api/team/admins/${owner.id}/reset-access`, { reason: 'test' })).body.error?.code, 'OWNER_PROTECTED');
  });

  test('récupération du compte propriétaire (commande serveur uniquement)', async () => {
    assert.throws(() => recoverOwner({ email: 'autre@kolis.test', password: 'NouveauProprio2026x', reason: 'Téléphone perdu, procédure serveur.' }), /ne correspond pas/);
    assert.throws(() => recoverOwner({ email: owner.email, password: 'court1', reason: 'Téléphone perdu, procédure serveur.' }));
    assert.throws(() => recoverOwner({ email: owner.email, password: 'NouveauProprio2026x', reason: 'bref' }));
    const r = recoverOwner({ email: owner.email.toUpperCase(), password: 'NouveauProprio2026x', reason: 'Téléphone perdu, procédure serveur.' });
    assert.ok(r.revokedSessions >= 1);
    assert.equal((await owner.client.get('/admin-api/auth/me')).status, 401, 'sessions révoquées');
    assert.equal((await new Client(srv.base, 'admin').post('/admin-api/auth/login', { email: owner.email, password: owner.password })).status, 401);
    const c = new Client(srv.base, 'admin');
    const login = await c.post('/admin-api/auth/login', { email: owner.email, password: 'NouveauProprio2026x' });
    assert.equal(login.body.next, 'MFA_SETUP', 'double authentification à reconfigurer');
    assert.equal(login.body.mustChangePassword, false);
    assert.equal(auditCount('OWNER_ACCESS_RECOVERED', owner.id), 1);
    // Aucune route HTTP n'expose cette opération (refus 401/403/404, jamais de succès).
    for (const p of ['/admin-api/auth/recover-owner', '/admin-api/team/owner/recover', '/api/auth/recover-owner']) {
      const status = (await c.post(p, { email: owner.email, password: 'Piratage2026xxxxx' })).status;
      assert.ok([401, 403, 404].includes(status), `${p} → ${status}`);
    }
    assert.equal(auditCount('OWNER_ACCESS_RECOVERED', owner.id), 1);
    // Remet le propriétaire de test en état (MFA) pour d'éventuels tests suivants.
    const setup = await c.post('/admin-api/auth/mfa/setup');
    assert.equal((await c.post('/admin-api/auth/mfa/enable', { code: totpNow(setup.body.secret) })).status, 200);
  });
});

describe('Sauvegarde de la base', () => {
  test('npm run db:backup produit une copie cohérente et lisible', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kolis-backup-test-'));
    const source = join(dir, 'source.db');
    const s = new DatabaseSync(source);
    s.exec("CREATE TABLE t (v TEXT); INSERT INTO t VALUES ('kolis');");
    s.close();
    const backups = join(dir, 'out');
    execFileSync(process.execPath, ['--import', 'tsx', 'scripts/backup.ts'], {
      cwd: join(import.meta.dirname, '..'),
      env: { ...process.env, DATABASE_PATH: source, BACKUP_DIR: backups, NODE_ENV: 'test' },
      stdio: 'pipe'
    });
    assert.ok(existsSync(backups));
    const files = readdirSync(backups).filter((f) => f.endsWith('.db'));
    assert.equal(files.length, 1);
    const copy = new DatabaseSync(join(backups, files[0]!), { readOnly: true });
    assert.deepEqual({ ...copy.prepare('SELECT v FROM t').get() }, { v: 'kolis' });
    copy.close();
  });
});

describe('Validation des entrées (zod 4)', () => {
  test('messages en français, par champ, et types stricts', async () => {
    resetRateLimits();
    const c = new Client(srv.base);
    const r = await c.post('/api/auth/register', { email: 'pas-un-email', phone: '+22670123456', firstName: '   ', lastName: 'Test', password: 'MotDePasse123', passwordConfirm: 'Autre123456', acceptTerms: false });
    assert.equal(r.status, 400);
    assert.equal(r.body.error.code, 'VALIDATION_ERROR');
    const f = r.body.error.details.fields;
    assert.equal(f.email, 'Adresse e-mail invalide.');
    assert.match(f.firstName, /^Au moins \d+ caractère/);
    assert.equal(f.acceptTerms, 'Vous devez accepter les conditions d\'utilisation.');
    assert.equal((await c.post('/api/auth/register', {})).body.error.details.fields.email, 'Champ obligatoire.');
    assert.equal((await c.post('/api/auth/register', { email: 42 })).body.error.details.fields.email, 'Format invalide.');
    const u = await registerUser(srv.base);
    const q = await u.client.get('/api/orders?filter=INCONNU&pageSize=500');
    assert.equal(q.body.error.details.fields.filter, 'Valeur non autorisée.');
    assert.equal(q.body.error.details.fields.pageSize, 'Valeur maximale : 100.');
    // Coercition des paramètres d'URL et valeurs par défaut.
    const ok = await u.client.get('/api/orders?page=1');
    assert.equal(ok.status, 200);
    assert.equal(ok.body.pageSize, 20);
  });
});
