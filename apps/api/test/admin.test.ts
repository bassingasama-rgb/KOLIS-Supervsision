import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Client, createAdminWithRoles, setupOwner, startServer, type TestServer } from './helpers.ts';
import { db } from '../src/db/database.ts';
import { createOwner } from '../src/modules/admin/ownerSetup.ts';
import { verifyAuditChain } from '../src/lib/audit.ts';

let srv: TestServer;
let owner: Awaited<ReturnType<typeof setupOwner>>;
before(async () => {
  srv = await startServer();
  owner = await setupOwner(srv.base);
});
after(() => srv.close());

const createAdmin = (roleKeys: string[]) => createAdminWithRoles(srv.base, owner, roleKeys);

describe('KOLIS SUPERVISION ADMIN — propriétaire et administrateurs', () => {
  test('aucune inscription administrateur publique', async () => {
    const c = new Client(srv.base, 'admin');
    for (const path of ['/admin-api/auth/register', '/admin-api/auth/signup', '/admin-api/register']) {
      const r = await c.post(path, { email: 'x@y.z', password: 'Abcdefgh12345' });
      assert.equal(r.status, 404, path);
    }
    // Création d'administrateur sans session : refusée.
    const r = await c.post('/admin-api/team/admins', { email: 'pirate@x.test', fullName: 'Pirate', roleIds: ['x'] });
    assert.equal(r.status, 401);
  });

  test('un seul propriétaire possible (procédure d\'installation)', () => {
    assert.throws(() => createOwner({ email: 'second@kolis.test', fullName: 'Second Owner', password: 'ProprietaireSur2026' }), /existe déjà/);
  });

  test('connexion propriétaire : mot de passe puis TOTP obligatoire', async () => {
    const c = new Client(srv.base, 'admin');
    const login = await c.post('/admin-api/auth/login', { email: owner.email, password: owner.password });
    assert.equal(login.body.next, 'MFA_VERIFY');
    const beforeMfa = await c.get('/admin-api/team/admins');
    assert.equal(beforeMfa.status, 403);
    assert.equal(beforeMfa.body.error.code, 'MFA_REQUIRED');
    const bad = await c.post('/admin-api/auth/mfa/verify', { code: '000000' });
    assert.equal(bad.status, 401);
    const ok = await c.post('/admin-api/auth/mfa/verify', { recoveryCode: owner.recoveryCodes[0] });
    assert.equal(ok.status, 200);
    const reuse = await new Client(srv.base, 'admin');
    await reuse.post('/admin-api/auth/login', { email: owner.email, password: owner.password });
    const again = await reuse.post('/admin-api/auth/mfa/verify', { recoveryCode: owner.recoveryCodes[0] });
    assert.equal(again.status, 401, 'un code de secours ne sert qu\'une fois');
    assert.equal((await c.get('/admin-api/team/admins')).status, 200);
  });

  test('opérations sensibles : mode élevé requis', async () => {
    const c = new Client(srv.base, 'admin');
    await c.post('/admin-api/auth/login', { email: owner.email, password: owner.password });
    await c.post('/admin-api/auth/mfa/verify', { recoveryCode: owner.recoveryCodes[1] });
    const roles = (await c.get('/admin-api/team/roles')).body.roles;
    const r = await c.post('/admin-api/team/admins', { email: 'sansstepup@kolis.test', fullName: 'Sans Step', roleIds: [roles[0].id] });
    assert.equal(r.status, 400);
    assert.equal(r.body.error.code, 'STEP_UP_REQUIRED');
  });

  test('création d\'un administrateur KYC et cloisonnement des permissions', async () => {
    const kyc = await createAdmin(['kyc']);
    assert.equal((await kyc.client.get('/admin-api/kyc')).status, 200);
    // Un administrateur ne peut pas gérer l'équipe ni créer d'autres administrateurs.
    const team = await kyc.client.get('/admin-api/team/admins');
    assert.equal(team.status, 403);
    assert.equal(team.body.error.code, 'OWNER_ONLY');
    const create = await kyc.client.post('/admin-api/team/admins', { email: 'x@kolis.test', fullName: 'Escalade', roleIds: [] });
    assert.equal(create.status, 403);
    // Ni modifier ses propres privilèges.
    const self = await kyc.client.patch(`/admin-api/team/admins/${kyc.id}`, { roleIds: [], reason: 'auto-promotion' });
    assert.equal(self.status, 403);
  });

  test('permissions réservées au propriétaire non attribuables à un rôle', async () => {
    const res = await owner.client.post('/admin-api/team/roles', { key: 'superpouvoir', name: 'Super pouvoir', permissions: ['admins.manage'] });
    assert.equal(res.status, 400, JSON.stringify(res.body));
    assert.throws(() => {
      const role = db().one<{ id: string }>('SELECT id FROM admin_roles LIMIT 1')!;
      db().insert('admin_role_permissions', { role_id: role.id, permission_key: 'admins.manage' });
    }, /OWNER_ONLY_PERMISSION/);
  });

  test('désactivation : les sessions de l\'administrateur sont révoquées', async () => {
    const sup = await createAdmin(['support']);
    assert.equal((await sup.client.get('/admin-api/auth/me')).status, 200);
    const off = await owner.client.patch(`/admin-api/team/admins/${sup.id}`, { status: 'DISABLED', reason: 'Fin de mission' });
    assert.equal(off.status, 200, JSON.stringify(off.body));
    assert.equal((await sup.client.get('/admin-api/auth/me')).status, 401);
    const relog = await new Client(srv.base, 'admin').post('/admin-api/auth/login', { email: sup.email, password: sup.password });
    assert.equal(relog.status, 401);
  });

  test('le compte propriétaire est protégé', async () => {
    const r = await owner.client.patch(`/admin-api/team/admins/${owner.id}`, { status: 'DISABLED', reason: 'test' });
    assert.equal(r.status, 403);
    assert.equal(r.body.error.code, 'OWNER_PROTECTED');
  });

  test('journal d\'audit chaîné, immuable et vérifiable', async () => {
    const v = await owner.client.get('/admin-api/audit/verify');
    assert.equal(v.status, 200);
    assert.equal(v.body.ok, true, JSON.stringify(v.body));
    assert.ok(v.body.checked > 3);
    assert.throws(() => db().run("UPDATE audit_logs SET action = 'FALSIFIE' WHERE seq = 1"), /IMMUTABLE/);
    assert.throws(() => db().run('DELETE FROM audit_logs WHERE seq = 1'), /IMMUTABLE/);
    assert.equal(verifyAuditChain().ok, true);
  });
});
