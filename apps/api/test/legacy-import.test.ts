/**
 * Reprise des données de l'ancienne version : base source synthétique reprenant la
 * structure de kolis_web.db, avec cas limites (administrateurs, doublons, données
 * invalides, champs secrets, table inconnue).
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Client, registerUser, startServer, type TestServer } from './helpers.ts';
import { db } from '../src/db/database.ts';
import { importLegacy, redact } from '../src/legacy/importLegacy.ts';
import { verifyAuditChain } from '../src/lib/audit.ts';

let srv: TestServer;
let source: string;
let existingEmail: string;

const T = 1793296872533;

function buildLegacyDb(path: string) {
  const d = new DatabaseSync(path);
  d.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, fullName TEXT NOT NULL, phone TEXT NOT NULL, role TEXT NOT NULL, kycStatus TEXT NOT NULL,
      accountStatus TEXT NOT NULL, mfaEnabled INTEGER NOT NULL DEFAULT 0, mfaSecret TEXT, mfaRecoveryCodes TEXT, walletAddress TEXT, createdAt INTEGER NOT NULL, passwordHash TEXT);
    CREATE TABLE products (id TEXT PRIMARY KEY, sellerId TEXT NOT NULL, sellerName TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL, category TEXT NOT NULL,
      priceFcfa INTEGER NOT NULL, priceUsdt REAL NOT NULL, quantity INTEGER NOT NULL, locationCity TEXT NOT NULL, imageUrl TEXT NOT NULL DEFAULT '');
    CREATE TABLE escrow_orders (id TEXT PRIMARY KEY, orderNumber TEXT NOT NULL, buyerId TEXT NOT NULL, sellerId TEXT NOT NULL, amountFcfa INTEGER NOT NULL, amountUsdt REAL NOT NULL,
      escrowStatus TEXT NOT NULL, deliveryOtpHash TEXT);
    CREATE TABLE audit_logs (id TEXT PRIMARY KEY, timestamp INTEGER NOT NULL, eventType TEXT NOT NULL, integrityHash TEXT NOT NULL);
    CREATE TABLE kyc_sessions (token TEXT, userId TEXT);
    CREATE TABLE disputes (id TEXT PRIMARY KEY, reason TEXT);
  `);
  const u = d.prepare('INSERT INTO users VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  u.run('user-buyer-001', 'acheteur.demo@kolisbf.com', 'Aminata Sawadogo', '+226 70 00 00 03', 'BUYER_SELLER', 'APPROVED', 'ACTIVE', 0, null, null, '0xAbCdEf0123456789AbCdEf0123456789AbCdEf01', T, null);
  u.run('user-seller-001', 'vendeur.demo@kolisbf.com', 'Moussa Kabore (Vendeur Vérifié)', '+226 78 12 34 56', 'SELLER', 'APPROVED', 'ACTIVE', 1, 'JBSWY3DPEHPK3PXP', '["a","b"]', null, T, '$scrypt$secret');
  u.run('user-admin-001', 'superviseur@kolisbf.com', 'Fatoumata Traore (Admin Certifié)', '+226 76 00 00 02', 'ADMIN', 'APPROVED', 'ACTIVE', 0, null, null, null, T, null);
  u.run('user-owner-001', 'fondateur@kolisbf.com', 'Boureima Ouedraogo', '+226 70 00 00 01', 'OWNER', 'APPROVED', 'ACTIVE', 0, null, null, null, T, null);
  u.run('user-dup-001', existingEmail, 'Doublon Existant', '+226 70 11 11 11', 'BUYER_SELLER', 'APPROVED', 'ACTIVE', 0, null, null, null, T, null);
  u.run('user-bad-001', 'pas-un-email', 'Sans Email', '12', 'BUYER_SELLER', 'NOT_STARTED', 'ACTIVE', 0, null, null, null, T, null);
  const p = d.prepare('INSERT INTO products VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  p.run('prod-001', 'user-seller-001', 'Moussa', 'Lot Faso Dan Fani Tissé Main', 'Véritable Faso Dan Fani artisanal de Koudougou, coton bio.', 'Mode & Artisanat', 45000, 75.0, 12, 'Koudougou', 'https://images.example/x.jpg');
  p.run('prod-002', 'user-seller-001', 'Moussa', 'Objet de catégorie inconnue', 'Description suffisamment longue pour être valide.', 'Catégorie disparue', 20000, 33.33, 1, 'Ouagadougou', '');
  p.run('prod-003', 'user-seller-001', 'Moussa', 'Prix trop bas', 'Description suffisamment longue pour être valide.', 'Autres', 500, 0.83, 1, 'Ouagadougou', '');
  p.run('prod-004', 'user-admin-001', 'Admin', 'Annonce d\'un admin', 'Description suffisamment longue pour être valide.', 'Autres', 5000, 8.3, 1, 'Ouagadougou', '');
  d.prepare('INSERT INTO escrow_orders VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run('order-demo-001', 'KB-2026-0042', 'user-buyer-001', 'user-seller-001', 45000, 75.0, 'PENDING_CONFIRMATIONS', 'abc123');
  d.prepare('INSERT INTO audit_logs VALUES (?, ?, ?, ?)').run('audit-1', T, 'SYSTEM_INITIALIZED', '03e20de9');
  d.prepare('INSERT INTO kyc_sessions VALUES (?, ?)').run('jeton-secret', 'user-buyer-001');
  d.close();
}

const sha = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex');
const count = (sql: string) => db().one<{ n: number }>(sql)!.n;

before(async () => {
  srv = await startServer();
  existingEmail = (await registerUser(srv.base)).email;
  source = join(mkdtempSync(join(tmpdir(), 'kolis-legacy-')), 'kolis_web.db');
  buildLegacyDb(source);
});
after(() => srv.close());

describe('Import des anciennes données (kolis_web.db)', () => {
  test('simulation : rapport complet, aucune écriture, source intacte', () => {
    const before = sha(source);
    const users = count('SELECT COUNT(*) n FROM users');
    const r = importLegacy(source, { apply: false });
    assert.equal(r.applied, false);
    assert.equal(r.summary.IMPORTED, 4, '2 utilisateurs + 2 annonces');
    assert.equal(count('SELECT COUNT(*) n FROM legacy_records'), 0);
    assert.equal(count('SELECT COUNT(*) n FROM users'), users);
    assert.equal(count("SELECT COUNT(*) n FROM audit_logs WHERE action = 'LEGACY_IMPORT'"), 0);
    assert.equal(sha(source), before, 'la base source n\'est jamais modifiée');
  });

  test('import : règles de reprise, démonstration uniquement, rien de fabriqué', async () => {
    const before = sha(source);
    const admins = count('SELECT COUNT(*) n FROM administrators');
    const orders = count('SELECT COUNT(*) n FROM orders');
    const r = importLegacy(source, { apply: true });
    assert.equal(sha(source), before);
    const by = (t: string, id: string) => r.lines.find((l) => l.table === t && l.sourceId === id)!;

    // Utilisateurs repris : démo, sans mot de passe ni KYC, restreints, nom nettoyé.
    const buyer = by('users', 'user-buyer-001');
    assert.equal(buyer.outcome, 'IMPORTED');
    const row = db().one<{ password_hash: string | null; kyc_status: string; account_status: string; is_demo: number; phone: string; last_name: string }>('SELECT * FROM users WHERE id = ?', buyer.target!.id)!;
    assert.deepEqual([row.password_hash, row.kyc_status, row.account_status, row.is_demo, row.phone], [null, 'NOT_STARTED', 'RESTRICTED', 1, '+22670000003']);
    const seller = by('users', 'user-seller-001');
    assert.equal(db().one<{ display_name: string }>('SELECT display_name FROM user_profiles WHERE user_id = ?', seller.target!.id)!.display_name, 'Moussa Kabore', 'mention « Vendeur Vérifié » retirée');
    assert.equal(count(`SELECT COUNT(*) n FROM wallet_addresses WHERE user_id = '${buyer.target!.id}'`), 0, 'adresse non prouvée non reprise');
    // Connexion impossible pour un compte importé.
    const login = await new Client(srv.base).post('/api/auth/login', { identifier: 'acheteur.demo@kolisbf.com', password: 'nimportequoi' });
    assert.equal(login.status, 401);

    // Administrateurs jamais recréés ; doublons et données invalides ignorés.
    assert.equal(by('users', 'user-admin-001').outcome, 'ARCHIVED_ONLY');
    assert.equal(by('users', 'user-owner-001').outcome, 'ARCHIVED_ONLY');
    assert.equal(count('SELECT COUNT(*) n FROM administrators'), admins);
    assert.equal(count("SELECT COUNT(*) n FROM users WHERE email = 'superviseur@kolisbf.com'"), 0);
    assert.equal(by('users', 'user-dup-001').outcome, 'SKIPPED');
    assert.equal(by('users', 'user-bad-001').outcome, 'SKIPPED');

    // Annonces : brouillon de démonstration, prix entier recalculé, catégorie de repli.
    const l1 = by('products', 'prod-001');
    const listing = db().one<{ status: string; is_demo: number; price_xof: number; price_usd_cents: number; category_id: string }>('SELECT * FROM listings WHERE id = ?', l1.target!.id)!;
    assert.equal(listing.status, 'DRAFT');
    assert.equal(listing.is_demo, 1);
    assert.equal(listing.price_xof, 45000);
    assert.ok(Number.isSafeInteger(listing.price_usd_cents) && listing.price_usd_cents > 0);
    assert.equal(db().one<{ slug: string }>('SELECT slug FROM categories WHERE id = ?', listing.category_id)!.slug, 'mode-artisanat');
    const l2 = db().one<{ category_id: string }>('SELECT category_id FROM listings WHERE id = ?', by('products', 'prod-002').target!.id)!;
    assert.equal(db().one<{ slug: string }>('SELECT slug FROM categories WHERE id = ?', l2.category_id)!.slug, 'autres');
    assert.equal(by('products', 'prod-003').outcome, 'SKIPPED', 'prix sous le minimum');
    assert.equal(by('products', 'prod-004').outcome, 'SKIPPED', 'vendeur (admin) non repris');
    const pub = await new Client(srv.base).get('/api/listings?pageSize=50');
    assert.ok(!JSON.stringify(pub.body).includes('Faso Dan Fani'), 'aucune annonce importée n\'est publiée');

    // Commande, journaux, tables inconnues : archivés, jamais transformés en transactions.
    assert.equal(by('escrow_orders', 'order-demo-001').outcome, 'ARCHIVED_ONLY');
    assert.equal(count('SELECT COUNT(*) n FROM orders'), orders);
    assert.equal(by('audit_logs', 'audit-1').outcome, 'ARCHIVED_ONLY');
    assert.equal(by('kyc_sessions', 'rowid:1').outcome, 'ARCHIVED_ONLY');
    assert.equal(r.tables.disputes, 0);

    // Secrets masqués dans l'archive.
    const archived = db().all<{ payload: string }>('SELECT payload FROM legacy_records').map((x) => x.payload).join('\n');
    for (const secret of ['JBSWY3DPEHPK3PXP', '$scrypt$secret', 'jeton-secret', 'abc123']) assert.ok(!archived.includes(secret), secret);
    assert.ok(archived.includes('[MASQUÉ]'));
    assert.deepEqual(redact({ mfaSecret: null, title: 'x' }), { mfaSecret: null, title: 'x' });

    // Archive immuable, audit chaîné intact.
    assert.throws(() => db().run("UPDATE legacy_records SET note = 'x'"), /IMMUTABLE_LEGACY_RECORD/);
    assert.throws(() => db().run('DELETE FROM legacy_records'), /IMMUTABLE_LEGACY_RECORD/);
    assert.equal(count("SELECT COUNT(*) n FROM audit_logs WHERE action = 'LEGACY_IMPORT'"), 1);
    assert.equal(verifyAuditChain().ok, true);
  });

  test('idempotence : une nouvelle exécution ne crée aucun doublon', () => {
    const snapshot = ['users', 'listings', 'legacy_records', 'audit_logs'].map((t) => count(`SELECT COUNT(*) n FROM ${t}`));
    const r = importLegacy(source, { apply: true });
    assert.equal(r.summary.IMPORTED + r.summary.ARCHIVED_ONLY + r.summary.SKIPPED, 0);
    assert.ok(r.summary.ALREADY_DONE > 0);
    assert.deepEqual(['users', 'listings', 'legacy_records', 'audit_logs'].map((t) => count(`SELECT COUNT(*) n FROM ${t}`)), snapshot);
  });

  test('refuse un fichier absent ou qui n\'est pas une base kolis_web.db', () => {
    assert.throws(() => importLegacy('/chemin/inexistant.db', { apply: false }), /introuvable/);
    const other = join(mkdtempSync(join(tmpdir(), 'kolis-legacy-')), 'autre.db');
    const d = new DatabaseSync(other);
    d.exec('CREATE TABLE t (x)');
    d.close();
    assert.throws(() => importLegacy(other, { apply: false }), /table users absente/);
  });
});
