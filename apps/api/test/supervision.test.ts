import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Client, createAdminWithRoles, registerUser, setupOwner, startServer, verifiedUser, type Owner, type TestServer } from './helpers.ts';
import { db } from '../src/db/database.ts';
import { dispatchDomainEvents } from '../src/workers/dispatcher.ts';

let srv: TestServer;
let owner: Owner;

before(async () => {
  srv = await startServer();
  owner = await setupOwner(srv.base);
});
after(() => srv.close());

async function publishedListing() {
  const seller = await verifiedUser(srv.base, 'Vendeur');
  const cats = (await seller.client.get('/api/categories')).body.categories;
  const l = await seller.client.post('/api/my/listings', {
    title: 'Téléphone reconditionné',
    description: 'Smartphone reconditionné, batterie neuve, garanti six mois.',
    kind: 'PRODUCT',
    categoryId: cats[1].id,
    priceXof: 60000,
    quantity: 1,
    city: 'Ouagadougou',
    publish: true
  });
  assert.equal(l.status, 201, JSON.stringify(l.body));
  return { seller, listing: l.body.listing as { id: string } };
}

describe('Gestion des utilisateurs', () => {
  test('recherche, restriction, suspension (sessions révoquées), droits par rôle', async () => {
    const u = await verifiedUser(srv.base, 'Moussa');
    const support = await createAdminWithRoles(srv.base, owner, ['support']);
    const general = await createAdminWithRoles(srv.base, owner, ['general']);

    const found = await support.client.get(`/admin-api/users?search=${encodeURIComponent(u.email)}`);
    assert.equal(found.body.total, 1);
    const card = await support.client.get(`/admin-api/users/${u.id}`);
    assert.equal(card.status, 200);
    assert.match(card.body.wallets.notice, /ne prouve pas à elle seule l'identité/);
    assert.equal((await support.client.post(`/admin-api/users/${u.id}/status`, { status: 'SUSPENDED', reason: 'Fraude suspectée sur plusieurs commandes' })).status, 403, 'le support ne sanctionne pas');

    assert.equal((await general.client.post(`/admin-api/users/${u.id}/status`, { status: 'RESTRICTED', reason: 'court' })).status, 400, 'motif obligatoire');
    assert.equal((await general.client.post(`/admin-api/users/${u.id}/status`, { status: 'RESTRICTED', reason: 'Vérification d\'un signalement en cours' })).status, 200);
    const { listing } = await publishedListing();
    assert.equal((await u.client.post('/api/orders', { listingId: listing.id, quantity: 1, shippingAddress: 'Ouagadougou' })).body.error?.code, 'ACCOUNT_RESTRICTED');

    assert.equal((await general.client.post(`/admin-api/users/${u.id}/status`, { status: 'SUSPENDED', reason: 'Fraude confirmée après vérification' })).status, 200);
    assert.equal((await u.client.get('/api/account')).status, 401, 'sessions révoquées à la suspension');
    const relog = await new Client(srv.base).post('/api/auth/login', { identifier: u.email, password: u.password });
    assert.notEqual(relog.status, 200, 'un compte suspendu ne peut pas se reconnecter');

    const audit = await general.client.get(`/admin-api/audit?action=USER_STATUS_CHANGED&resourceId=${u.id}`);
    assert.equal(audit.body.total, 2);
    assert.equal(audit.body.items[0].justification, 'Fraude confirmée après vérification');
    assert.equal((await general.client.get('/admin-api/audit/verify')).body.ok, true);
    assert.equal((await support.client.get('/admin-api/audit')).status, 403);
    const access = await general.client.get('/admin-api/access-log?action=USER_STATUS_CHANGED');
    assert.ok(access.body.total >= 2);

    // Les événements métier partent en e-mail (boîte d'envoi locale, aucun envoi réel).
    dispatchDomainEvents();
    const mail = db().one<{ status: string }>("SELECT status FROM outbox_messages WHERE recipient = ? AND subject LIKE '%Statut de votre compte%'", u.email);
    assert.equal(mail?.status, 'LOCAL_ONLY');
    assert.equal(db().one<{ n: number }>("SELECT COUNT(*) AS n FROM domain_events WHERE type = 'USER_STATUS_CHANGED' AND aggregate_id = ? AND processed_at IS NULL", u.id)!.n, 0);
  });
});

describe('Modération de la marketplace', () => {
  test('signalement, suspension motivée, rétablissement en brouillon', async () => {
    const { seller, listing } = await publishedListing();
    const reporter = await registerUser(srv.base);
    const rep = await reporter.client.post('/api/reports', { targetType: 'LISTING', listingId: listing.id, reason: 'MISLEADING', details: 'Photos d\'un autre modèle.' });
    assert.equal(rep.status, 201, JSON.stringify(rep.body));
    const mod = await createAdminWithRoles(srv.base, owner, ['marketplace']);
    const kyc = await createAdminWithRoles(srv.base, owner, ['kyc']);
    assert.equal((await kyc.client.get('/admin-api/moderation/reports')).status, 403);

    const reported = await mod.client.get('/admin-api/moderation/listings?reported=1');
    assert.ok(reported.body.items.some((l: { id: string; openReports: number }) => l.id === listing.id && l.openReports === 1));
    const reports = (await mod.client.get('/admin-api/moderation/reports?status=OPEN')).body.items;
    const r = reports.find((x: { listing: { id: string } | null }) => x.listing?.id === listing.id);
    const resolved = await mod.client.post(`/admin-api/moderation/reports/${r.id}/resolve`, { outcome: 'ACTION_TAKEN', resolution: 'Annonce trompeuse : photos non conformes.', suspendListing: true });
    assert.equal(resolved.status, 200, JSON.stringify(resolved.body));
    assert.equal((await new Client(srv.base).get(`/api/listings/${listing.id}`)).status, 404, 'annonce suspendue invisible au public');
    assert.equal((await mod.client.post(`/admin-api/moderation/reports/${r.id}/resolve`, { outcome: 'DISMISSED', resolution: 'Deuxième traitement du même signalement.' })).body.error?.code, 'REPORT_HANDLED');
    const notifs = (await seller.client.get('/api/notifications')).body.items;
    assert.ok(notifs.some((n: { type: string; body: string }) => n.type === 'LISTING_SUSPENDED' && /photos non conformes/.test(n.body)));

    const restored = await mod.client.post(`/admin-api/moderation/listings/${listing.id}/restore`, { reason: 'Photos corrigées par le vendeur.' });
    assert.equal(restored.body.status, 'DRAFT');
    assert.ok(db().one('SELECT 1 FROM listings WHERE id = ?', listing.id), 'aucune suppression');
  });
});

describe('Tableau de bord et espace propriétaire', () => {
  test('indicateurs filtrés par permission', async () => {
    const kyc = await createAdminWithRoles(srv.base, owner, ['kyc']);
    const d = (await kyc.client.get('/admin-api/dashboard')).body.widgets;
    assert.ok(d.kyc && d.users);
    assert.equal(d.disputes, undefined);
    assert.equal(d.orders, undefined);
    assert.equal((await kyc.client.get('/admin-api/stats')).status, 403);
    const all = (await owner.client.get('/admin-api/dashboard')).body.widgets;
    assert.ok(all.disputes && all.orders && all.marketplace);
    const stats = await owner.client.get('/admin-api/stats?days=30');
    assert.equal(stats.status, 200);
    assert.ok(Array.isArray(stats.body.signups) && stats.body.signups.length >= 1);
  });

  test('paramètres : propriétaire seul, motif, invariant de frais, grille non modifiable', async () => {
    const general = await createAdminWithRoles(srv.base, owner, ['general']);
    assert.equal((await general.client.get('/admin-api/owner/settings')).body.error?.code, 'OWNER_ONLY');
    const s = (await owner.client.get('/admin-api/owner/settings')).body.items;
    assert.equal(s.find((x: { key: string }) => x.key === 'pricing.stablecoinFeeGrid').editable, false);
    assert.equal((await owner.client.patch('/admin-api/owner/settings/pricing.stablecoinFeeGrid', { value: [], reason: 'Essai de modification de la grille' })).body.error?.code, 'SETTING_READ_ONLY');
    const tooLow = await owner.client.patch('/admin-api/owner/settings/pricing.minOrderXof', { value: 100, reason: 'Baisse du minimum de commande' });
    assert.equal(tooLow.body.error?.code, 'FEE_LIMIT', 'le contrat refuserait des frais > 10 %');
    const ok = await owner.client.patch('/admin-api/owner/settings/pricing.xofPerUsd', { value: 610, reason: 'Mise à jour du taux indicatif hebdomadaire' });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const a = db().one<{ old_value: string; new_value: string }>("SELECT old_value, new_value FROM audit_logs WHERE action = 'SETTING_CHANGED' AND resource_id = 'pricing.xofPerUsd'")!;
    assert.match(a.old_value, /600/);
    assert.match(a.new_value, /610/);
    await owner.client.patch('/admin-api/owner/settings/pricing.xofPerUsd', { value: 600, reason: 'Retour au taux de référence des tests' });
  });

  test('supervision technique : aucun mainnet, Mobile Money non configuré', async () => {
    const sys = await owner.client.get('/admin-api/owner/system');
    assert.equal(sys.status, 200);
    assert.equal(sys.body.mainnetEnabled, false);
    assert.deepEqual(sys.body.mobileMoney.map((m: { id: string }) => m.id), ['ORANGE_MONEY', 'MOOV_MONEY', 'WAVE']);
    assert.ok(sys.body.mobileMoney.every((m: { configured: boolean }) => m.configured === false));
    assert.match(sys.body.networksNotice, /aucun réseau chargé/i);
  });
});
