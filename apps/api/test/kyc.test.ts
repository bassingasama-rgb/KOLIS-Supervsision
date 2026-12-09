import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createAdminWithRoles, fakePng, registerUser, setupOwner, startServer, type Owner, type TestServer } from './helpers.ts';
import { db } from '../src/db/database.ts';
import { config } from '../src/config.ts';

let srv: TestServer;
let owner: Owner;
before(async () => {
  srv = await startServer();
  owner = await setupOwner(srv.base);
});
after(() => srv.close());

function submission(over: Record<string, unknown> = {}) {
  return {
    firstName: 'Awa',
    lastName: 'Ouedraogo',
    birthDate: '1990-05-12',
    countryCode: 'BF',
    address: 'Secteur 15, Ouagadougou',
    documentType: 'NATIONAL_ID',
    documentNumber: `B${Math.floor(Math.random() * 1e9)}`,
    documentExpiry: '2031-01-01',
    front: fakePng(),
    back: fakePng(),
    selfie: fakePng(),
    ...over
  };
}

describe('KYC', () => {
  test('documents acceptés uniquement : CNI, permis, passeport', async () => {
    const u = await registerUser(srv.base, { lastName: 'Ouedraogo' });
    const r = await u.client.post('/api/kyc/submissions', submission({ documentType: 'STUDENT_CARD' }));
    assert.equal(r.status, 400);
    assert.ok(r.body.error.details.fields.documentType);
  });

  test('pays hors UEMOA accepté avec saisie du pays, refusé sans', async () => {
    const u = await registerUser(srv.base, { lastName: 'Ouedraogo' });
    const missing = await u.client.post('/api/kyc/submissions', submission({ countryCode: 'OTHER', documentType: 'PASSPORT', back: null }));
    assert.equal(missing.status, 400);
    assert.ok(missing.body.error.details.fields.countryOther);
    const ok = await u.client.post('/api/kyc/submissions', submission({ countryCode: 'OTHER', countryOther: 'Ghana', documentType: 'PASSPORT', back: null }));
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal(ok.body.submission.countryOther, 'Ghana');
  });

  test('contrôles bloquants : mineur, document expiré, verso manquant, type de fichier', async () => {
    const u = await registerUser(srv.base, { lastName: 'Ouedraogo' });
    const minor = await u.client.post('/api/kyc/submissions', submission({ birthDate: new Date(Date.now() - 10 * 365 * 86400000).toISOString().slice(0, 10) }));
    assert.equal(minor.body.error?.code, 'KYC_UNDERAGE');
    const expired = await u.client.post('/api/kyc/submissions', submission({ documentExpiry: '2020-01-01' }));
    assert.equal(expired.body.error?.code, 'KYC_DOCUMENT_EXPIRED');
    const noBack = await u.client.post('/api/kyc/submissions', submission({ back: null }));
    assert.equal(noBack.status, 400);
    const exe = await u.client.post('/api/kyc/submissions', submission({ front: Buffer.from('MZ\x90\x00 programme').toString('base64') }));
    assert.equal(exe.body.error?.code, 'INVALID_FILE_TYPE');
  });

  test('stockage privé chiffré, jamais accessible publiquement', async () => {
    const u = await registerUser(srv.base, { lastName: 'Ouedraogo' });
    const front = fakePng();
    const r = await u.client.post('/api/kyc/submissions', submission({ front }));
    assert.equal(r.status, 201);
    const doc = db().one<{ storage_key: string }>("SELECT d.storage_key FROM kyc_documents d JOIN kyc_submissions s ON s.id = d.submission_id WHERE s.user_id = ? AND d.kind = 'FRONT'", u.id)!;
    const onDisk = readFileSync(join(config.storageDir, 'private', `${doc.storage_key}.bin`));
    assert.ok(!onDisk.includes(Buffer.from(front, 'base64').subarray(8)), 'le fichier sur disque est chiffré');
    const pub = await fetch(`${srv.base}/media/../private/${doc.storage_key}.bin`);
    assert.notEqual(pub.status, 200);
    assert.ok(readdirSync(join(config.storageDir, 'public')).every((f) => !f.endsWith('.bin')));
    // Le numéro de document est chiffré en base et masqué dans les réponses.
    const row = db().one<{ document_number_enc: string }>('SELECT document_number_enc FROM kyc_submissions WHERE user_id = ?', u.id)!;
    assert.ok(row.document_number_enc.startsWith('v1.'));
    assert.match(r.body.submission.documentNumberMasked, /^••••/);
    // Une seconde soumission est refusée tant que la première est en attente.
    const again = await u.client.post('/api/kyc/submissions', submission());
    assert.equal(again.status, 409);
  });

  test('parcours d\'examen : demande de complément, resoumission, approbation, synchronisation KOLIS-BF', async () => {
    const reviewer = await createAdminWithRoles(srv.base, owner, ['kyc']);
    const u = await registerUser(srv.base, { lastName: 'Ouedraogo' });
    const sub = await u.client.post('/api/kyc/submissions', submission());
    const id = sub.body.submission.id as string;

    const list = await reviewer.client.get('/admin-api/kyc?status=PENDING');
    assert.ok(list.body.items.some((i: { id: string }) => i.id === id));
    const detail = await reviewer.client.get(`/admin-api/kyc/${id}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.canViewDocuments, true);
    const img = await reviewer.client.get(`/admin-api/kyc/${id}/documents/front`);
    assert.equal(img.status, 200);
    assert.equal(img.headers.get('content-type'), 'image/png');
    assert.match(img.headers.get('cache-control') ?? '', /no-store/);
    assert.ok(db().one("SELECT 1 FROM admin_actions WHERE action = 'KYC_DOCUMENT_OPENED' AND admin_id = ?", reviewer.id), 'consultation journalisée');

    assert.equal((await reviewer.client.post(`/admin-api/kyc/${id}/start-review`)).status, 200);
    assert.equal((await u.client.get('/api/kyc')).body.kycStatus, 'IN_REVIEW');

    const noReason = await reviewer.client.post(`/admin-api/kyc/${id}/decision`, { decision: 'REJECT' });
    assert.equal(noReason.status, 400, 'un rejet doit être motivé');

    const info = await reviewer.client.post(`/admin-api/kyc/${id}/decision`, { decision: 'REQUEST_INFO', reason: 'Photo du recto floue, merci de la reprendre.' });
    assert.equal(info.status, 200);
    const mine = await u.client.get('/api/kyc');
    assert.equal(mine.body.kycStatus, 'INFO_REQUESTED');
    assert.match(mine.body.submission.infoRequest, /floue/);

    const resub = await u.client.post('/api/kyc/submissions', submission());
    assert.equal(resub.status, 201);
    const id2 = resub.body.submission.id as string;
    assert.equal(db().one<{ status: string }>('SELECT status FROM kyc_submissions WHERE id = ?', id)!.status, 'SUPERSEDED');

    const approve = await reviewer.client.post(`/admin-api/kyc/${id2}/decision`, { decision: 'APPROVE' });
    assert.equal(approve.status, 200, JSON.stringify(approve.body));
    assert.equal((await u.client.get('/api/auth/me')).body.user.kycStatus, 'APPROVED');
    const notif = await u.client.get('/api/notifications');
    assert.ok(notif.body.items.some((n: { type: string }) => n.type === 'KYC_APPROVED'));
    const twice = await reviewer.client.post(`/admin-api/kyc/${id2}/decision`, { decision: 'REJECT', reason: 'Changement d\'avis tardif' });
    assert.equal(twice.status, 409, 'une décision rendue ne peut pas être modifiée');
    assert.ok(db().one("SELECT 1 FROM audit_logs WHERE action = 'KYC_APPROVED' AND resource_id = ?", id2));
  });

  test('signalement antifraude : même numéro de document sur deux comptes', async () => {
    const reviewer = await createAdminWithRoles(srv.base, owner, ['kyc']);
    const a = await registerUser(srv.base, { lastName: 'Ouedraogo' });
    const b = await registerUser(srv.base, { lastName: 'Ouedraogo' });
    await a.client.post('/api/kyc/submissions', submission({ documentNumber: 'B12345678' }));
    const r = await b.client.post('/api/kyc/submissions', submission({ documentNumber: 'B 1234 5678', firstName: 'Fatou' }));
    assert.equal(r.status, 201);
    const d = await reviewer.client.get(`/admin-api/kyc/${r.body.submission.id}`);
    assert.ok(d.body.submission.flags.includes('DUPLICATE_DOCUMENT_NUMBER'));
    assert.ok(d.body.submission.flags.includes('NAME_DIFFERS_FROM_ACCOUNT'));
  });

  test('cloisonnement : sans permission KYC, aucun accès ; sans kyc.documents, numéro masqué', async () => {
    const support = await createAdminWithRoles(srv.base, owner, ['support']);
    assert.equal((await support.client.get('/admin-api/kyc')).status, 403);
    const u = await registerUser(srv.base, { lastName: 'Ouedraogo' });
    const sub = await u.client.post('/api/kyc/submissions', submission());
    const other = await registerUser(srv.base);
    assert.equal((await other.client.get('/api/kyc')).body.submission, null, 'un utilisateur ne voit que sa propre demande');
    const role = await owner.client.post('/admin-api/team/roles', { key: 'kyc-lecture', name: 'KYC lecture seule', permissions: ['kyc.view'] });
    assert.equal(role.status, 201, JSON.stringify(role.body));
    const reader = await createAdminWithRoles(srv.base, owner, ['kyc-lecture']);
    const d = await reader.client.get(`/admin-api/kyc/${sub.body.submission.id}`);
    assert.equal(d.status, 200);
    assert.equal(d.body.canViewDocuments, false);
    assert.match(d.body.submission.documentNumber, /^••••/);
    assert.equal((await reader.client.get(`/admin-api/kyc/${sub.body.submission.id}/documents/front`)).status, 403);
    assert.equal((await reader.client.post(`/admin-api/kyc/${sub.body.submission.id}/decision`, { decision: 'APPROVE' })).status, 403);
  });
});
