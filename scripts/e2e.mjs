#!/usr/bin/env node
/**
 * Test de bout en bout KOLIS-BF + KOLIS SUPERVISION ADMIN sur une chaîne LOCALE.
 *
 *   npm run test:e2e
 *
 * Démarre dans un environnement isolé (ports et fichiers dédiés, rien n'est écrit
 * dans data/ ni dans config/networks/local.deployed.json) :
 *   - un nœud Hardhat (chainId 31337) + déploiement des jetons de TEST et du séquestre BSC ;
 *   - l'API (base SQLite temporaire, réseau « local ») ;
 *   - les deux frontends Vite.
 * Puis pilote un vrai navigateur (Playwright) :
 *   inscription, KYC, validation KYC par l'administration, annonce, commande,
 *   paiement dans le séquestre (wallet injecté relié au nœud Hardhat, signatures
 *   réelles des comptes de test), expédition, litige enregistré en chaîne, décision
 *   à deux administrateurs, signatures d'arbitres (quorum 2/3), délai d'appel,
 *   exécution par le contrat, contrôle des soldes et du journal d'audit.
 *
 * Les comptes utilisés sont les comptes PUBLICS de test Hardhat : aucune clé réelle.
 * Prérequis : Playwright + Chromium (npm i -D playwright && npx playwright install chromium).
 */
import { spawn } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, formatUnits, http, parseAbi } from 'viem';
import { mnemonicToAccount } from 'viem/accounts';
import { hardhat } from 'viem/chains';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.error('✖ Playwright introuvable. Installez-le : npm i -D playwright && npx playwright install chromium');
  process.exit(1);
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORTS = { chain: 8645, api: 4100, web: 5273, admin: 5274 };
const RPC = `http://127.0.0.1:${PORTS.chain}`;
const API = `http://127.0.0.1:${PORTS.api}`;
const WEB = `http://localhost:${PORTS.web}`;
const ADMIN = `http://localhost:${PORTS.admin}`;
const TMP = mkdtempSync(join(tmpdir(), 'kolis-e2e-'));
const NETWORK_FILE = join(TMP, 'local.deployed.json');
const HEADLESS = process.env.E2E_HEADED !== '1';
const SHOTS = process.env.E2E_SCREENSHOTS ?? null;

// Phrase PUBLIQUE des comptes de test Hardhat (documentée par Hardhat) — local uniquement.
const MNEMONIC = 'test test test test test test test test test test test junk';
const acct = (i) => mnemonicToAccount(MNEMONIC, { addressIndex: i });
const BUYER = acct(1);
const SELLER = acct(2);
const ARB_A = acct(4);
const ARB_B = acct(5);
const ANYONE = acct(7);

/* ------------------------------------------------------------------ Outils */

const IS_WIN = process.platform === 'win32';
const children = [];
const results = [];
let failed = false;

function step(name) {
  const t0 = Date.now();
  process.stdout.write(`• ${name} … `);
  return {
    ok(extra = '') {
      results.push({ name, ok: true, ms: Date.now() - t0 });
      console.log(`OK (${((Date.now() - t0) / 1000).toFixed(1)} s)${extra ? ` — ${extra}` : ''}`);
    }
  };
}

function start(name, cmd, args, opts) {
  const child = spawn(cmd, args, { ...opts, env: { ...process.env, ...opts.env }, stdio: ['ignore', 'pipe', 'pipe'], detached: !IS_WIN, shell: IS_WIN });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  children.push({ name, child, log: () => log });
  return child;
}

function run(cmd, args, opts) {
  return new Promise((ok, ko) => {
    const child = spawn(cmd, args, { ...opts, env: { ...process.env, ...opts.env }, stdio: ['ignore', 'pipe', 'pipe'], shell: IS_WIN });
    let log = '';
    child.stdout.on('data', (d) => (log += d));
    child.stderr.on('data', (d) => (log += d));
    child.on('exit', (code) => (code === 0 ? ok(log) : ko(new Error(`${cmd} ${args.join(' ')} → code ${code}\n${log}`))));
  });
}

async function waitFor(what, fn, { timeout = 60_000, interval = 500 } = {}) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) {
      last = e;
    }
    await new Promise((r) => setTimeout(r, interval));
  }
  throw new Error(`Délai dépassé : ${what}${last ? ` (${last.message})` : ''}`);
}

const up = (url) => waitFor(url, async () => (await fetch(url)).status < 500, { timeout: 90_000 });

/* ------------------------------------------------------------------- TOTP */

function b32(s) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of s.replace(/=+$/, '').toUpperCase()) bits += A.indexOf(c).toString(2).padStart(5, '0');
  const out = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}
function totp(secret, counter) {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const h = createHmac('sha1', b32(secret)).update(buf).digest();
  const o = h[h.length - 1] & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
const lastStep = new Map();
/** Code jamais réutilisé : le serveur refuse le rejeu d'un pas de 30 s déjà consommé. */
async function freshCode(secret) {
  for (;;) {
    const s = Math.floor(Date.now() / 30_000);
    if ((lastStep.get(secret) ?? -1) < s) {
      lastStep.set(secret, s);
      return totp(secret, s);
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

/* -------------------------------------------------------- Chaîne (viem) */

const pub = createPublicClient({ chain: hardhat, transport: http(RPC) });
const ERC20 = parseAbi(['function balanceOf(address) view returns (uint256)']);
const ESCROW = parseAbi(['function approveRuling(bytes32 orderRef, uint16 buyerBps, bytes32 rulingHash)']);

async function rpc(method, params) {
  const r = await fetch(RPC, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw Object.assign(new Error(j.error.message), { rpc: j.error });
  return j.result;
}

/* --------------------------------------------------------- Navigateur */

let browser;
const consoleErrors = [];
const openPages = [];

/** Contexte navigateur avec un wallet EIP-1193 injecté, relié au nœud Hardhat (compte déverrouillé). */
async function newContext(label, account) {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, locale: 'fr-FR' });
  if (account) {
    await ctx.exposeBinding('__kolisRpc', async (_src, method, params) => {
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [account.address];
      if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') return null;
      // Erreurs relayées comme un wallet EIP-1193 (code + données de revert), pas comme une exception opaque.
      return rpc(method, params ?? []).then(
        (result) => ({ result }),
        (e) => ({ error: e.rpc ?? { code: -32603, message: e.message } })
      );
    });
    await ctx.addInitScript(() => {
      window.ethereum = {
        isMetaMask: true,
        request: async ({ method, params }) => {
          const r = await window.__kolisRpc(method, params);
          if (r && typeof r === 'object' && 'error' in r) throw r.error;
          return r && typeof r === 'object' && 'result' in r ? r.result : r;
        },
        on() {},
        removeListener() {}
      };
    });
  }
  ctx.on('page', (p) => {
    p.on('pageerror', (e) => consoleErrors.push(`[${label}] ${e.message}`));
    p.on('console', (m) => m.type() === 'error' && !/401|403|Failed to load resource/.test(m.text()) && consoleErrors.push(`[${label}] ${m.text()}`));
  });
  const page = await ctx.newPage();
  openPages.push({ label, page });
  return { ctx, page };
}

/** Appel d'API avec la session (cookies) du contexte navigateur. */
function apiOf(ctx, base, client) {
  const call = async (method, path, data) => {
    const r = await ctx.request.fetch(`${base}${path}`, { method, data, headers: { 'X-Kolis-Client': client, Origin: base } });
    const body = await r.json().catch(() => ({}));
    if (!r.ok()) throw new Error(`${method} ${path} → ${r.status()} ${JSON.stringify(body)}`);
    return body;
  };
  return { get: (p) => call('GET', p), post: (p, d = {}) => call('POST', p, d), patch: (p, d = {}) => call('PATCH', p, d) };
}

async function shot(page, name) {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
}

/** Attend l'apparition d'un élément (locator.isVisible n'attend pas). */
const appears = (locator, timeout) => locator.waitFor({ state: 'visible', timeout }).then(() => true, () => false);

/** Si le serveur exige la validation renforcée, saisit un code MFA frais. */
async function stepUpIfAsked(page, secret) {
  const dialog = page.locator('dialog[open]').filter({ hasText: 'Validation renforcée' });
  if (await appears(dialog, 4000)) {
    await dialog.getByLabel('Code à 6 chiffres').fill(await freshCode(secret));
    await dialog.getByRole('button', { name: 'Valider' }).click();
    await dialog.waitFor({ state: 'hidden' });
  }
}

async function adminFirstLogin(page, email, password) {
  await page.goto(`${ADMIN}/login`);
  await page.getByLabel('E-mail professionnel').fill(email);
  await page.getByLabel('Mot de passe').fill(password);
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: /Générer ma clé/ }).click();
  const secret = (await page.locator('p.font-mono').first().textContent()).trim();
  await page.getByLabel("Code affiché par l'application").fill(await freshCode(secret));
  await page.getByRole('button', { name: 'Activer' }).click();
  await page.getByRole('button', { name: "J'ai conservé mes codes" }).click();
  return secret;
}

/** PNG minimal distinct (signature binaire valide) pour les pièces KYC de test. */
const fakePng = () => `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(256)]).toString('base64')}`;

async function registerUser(ctx, who) {
  const api = apiOf(ctx, WEB, 'web');
  const password = `Kolis${randomBytes(4).toString('hex')}2026`;
  const r = await api.post('/api/auth/register', {
    firstName: who.firstName,
    lastName: who.lastName,
    email: who.email,
    phone: who.phone,
    password,
    passwordConfirm: password,
    acceptTerms: true
  });
  if (!r.devCodes) throw new Error('DEV_EXPOSE_CODES inactif : codes de vérification indisponibles.');
  await api.post('/api/auth/verify', { channel: 'EMAIL', code: r.devCodes.email });
  await api.post('/api/auth/verify', { channel: 'PHONE', code: r.devCodes.phone });
  await api.post('/api/kyc/submissions', {
    firstName: who.firstName,
    lastName: who.lastName,
    birthDate: '1990-05-14',
    countryCode: 'BF',
    address: 'Secteur 15, Ouagadougou',
    documentType: 'PASSPORT',
    documentNumber: `B${randomBytes(4).toString('hex').toUpperCase()}`,
    front: fakePng(),
    selfie: fakePng()
  });
  return { api, password, user: r.user };
}

/* ------------------------------------------------------------- Scénario */

async function main() {
  console.log(`KOLIS — test de bout en bout (dossier temporaire ${TMP})\n`);

  let s = step('Nœud Hardhat local');
  start('chain', 'npx', ['hardhat', 'node', '--hostname', '127.0.0.1', '--port', String(PORTS.chain)], { cwd: join(ROOT, 'contracts') });
  await waitFor('nœud Hardhat', () => rpc('eth_chainId', []), { timeout: 90_000 });
  s.ok();

  s = step('Déploiement des jetons de TEST et du séquestre BSC');
  await run('npm', ['run', 'compile'], { cwd: join(ROOT, 'contracts') });
  await run('npx', ['tsx', 'scripts/deploy-local.ts'], { cwd: join(ROOT, 'contracts'), env: { LOCAL_RPC_URL: RPC, LOCAL_DEPLOY_OUT: NETWORK_FILE } });
  const net = JSON.parse(readFileSync(NETWORK_FILE, 'utf8'));
  s.ok(`séquestre ${net.escrow.address}`);

  const apiEnv = {
    NODE_ENV: 'development',
    PORT: String(PORTS.api),
    DATABASE_PATH: join(TMP, 'kolis.db'),
    STORAGE_DIR: join(TMP, 'storage'),
    BACKUP_DIR: join(TMP, 'backups'),
    WEB_ORIGIN: WEB,
    ADMIN_ORIGIN: ADMIN,
    KOLIS_NETWORKS: 'local',
    LOCAL_NETWORK_FILE: NETWORK_FILE,
    DEV_EXPOSE_CODES: 'true',
    CHAIN_POLL_INTERVAL_MS: '1500',
    WORKER_INTERVAL_MS: '500'
  };

  s = step('Création contrôlée du propriétaire (CLI)');
  const ownerPassword = `Owner${randomBytes(8).toString('hex')}9`;
  await run('npx', ['tsx', 'scripts/create-owner.ts'], {
    cwd: join(ROOT, 'apps/api'),
    env: { ...apiEnv, KOLIS_OWNER_EMAIL: 'owner@e2e.kolis.test', KOLIS_OWNER_NAME: 'Propriétaire E2E', KOLIS_OWNER_PASSWORD: ownerPassword }
  });
  s.ok();

  s = step('Démarrage API + KOLIS-BF + KOLIS SUPERVISION ADMIN');
  start('api', 'npx', ['tsx', 'src/server.ts'], { cwd: join(ROOT, 'apps/api'), env: apiEnv });
  start('web', 'npx', ['vite', '--port', String(PORTS.web), '--strictPort'], { cwd: join(ROOT, 'apps/web'), env: { KOLIS_API_URL: API } });
  start('admin', 'npx', ['vite', '--port', String(PORTS.admin), '--strictPort'], { cwd: join(ROOT, 'apps/admin'), env: { KOLIS_API_URL: API } });
  await up(`${API}/health`);
  await up(`${WEB}/`);
  await up(`${ADMIN}/login`);
  s.ok();

  browser = await chromium.launch({ headless: HEADLESS });

  /* ---- Inscriptions + KYC */
  s = step('Inscription, vérification et dépôt KYC (acheteur, vendeur)');
  const buyer = await newContext('acheteur', BUYER);
  const seller = await newContext('vendeur', SELLER);
  const b = await registerUser(buyer.ctx, { firstName: 'Awa', lastName: 'Ouédraogo', email: 'awa.e2e@kolis.test', phone: '+22670000001' });
  const v = await registerUser(seller.ctx, { firstName: 'Issa', lastName: 'Sawadogo', email: 'issa.e2e@kolis.test', phone: '+22670000002' });
  s.ok();

  /* ---- Propriétaire : MFA, validation KYC */
  s = step('Propriétaire : connexion + configuration MFA');
  const owner = await newContext('propriétaire', ANYONE);
  const ownerSecret = await adminFirstLogin(owner.page, 'owner@e2e.kolis.test', ownerPassword);
  await owner.page.getByText('Espace propriétaire').waitFor();
  const ownerApi = apiOf(owner.ctx, ADMIN, 'admin');
  s.ok();

  s = step('Validation des deux KYC depuis l\'administration');
  const pending = await ownerApi.get('/admin-api/kyc?status=PENDING');
  if (pending.items.length !== 2) throw new Error(`2 demandes KYC attendues, ${pending.items.length} trouvée(s).`);
  for (const k of pending.items) {
    await owner.page.goto(`${ADMIN}/kyc/${k.id}`);
    await owner.page.getByRole('button', { name: 'Approuver' }).click();
    await owner.page.getByRole('button', { name: 'Confirmer' }).click();
    await stepUpIfAsked(owner.page, ownerSecret);
    await waitFor('KYC approuvé', async () => (await ownerApi.get(`/admin-api/kyc/${k.id}`)).submission.status === 'APPROVED', { timeout: 15_000 });
  }
  await shot(owner.page, '01-kyc-approuve');
  s.ok();

  /* ---- Vendeur : adresse de réception + annonce */
  s = step('Vendeur : adresse de réception prouvée par signature + annonce publiée');
  const ch = await v.api.post('/api/wallets/challenge', { family: 'BSC', address: SELLER.address, purpose: 'RECEIVING_ADDRESS' });
  await v.api.post('/api/wallets/receiving', { challengeId: ch.challengeId, signature: await SELLER.signMessage({ message: ch.message }), label: 'Wallet E2E' });
  const cats = await v.api.get('/api/categories');
  const categoryId = (cats.categories ?? cats.items ?? cats)[0].id;
  const created = await v.api.post('/api/my/listings', {
    title: 'Sac en cuir tressé (test E2E)',
    description: 'Sac artisanal en cuir tressé, fabriqué à Ouagadougou. Annonce créée par le test automatisé.',
    kind: 'PRODUCT',
    categoryId,
    priceXof: 6000,
    quantity: 3,
    city: 'Ouagadougou'
  });
  const listingId = created.listing.id;
  await v.api.post(`/api/my/listings/${listingId}/status`, { status: 'ACTIVE' });
  s.ok();

  /* ---- Acheteur : commande + paiement dans le séquestre via le navigateur */
  s = step('Acheteur : commande puis paiement USDT de TEST dans le séquestre (wallet injecté)');
  const token = net.tokens.USDT_BEP20.address;
  const balance = (a) => pub.readContract({ address: token, abi: ERC20, functionName: 'balanceOf', args: [a] });
  const before = { buyer: await balance(BUYER.address), seller: await balance(SELLER.address) };
  const order = (await b.api.post('/api/orders', { listingId, quantity: 1, shippingAddress: 'Secteur 15, Ouagadougou' })).order;
  const p = buyer.page;
  await p.goto(`${WEB}/app/orders/${order.id}`);
  await p.getByLabel('Moyen de paiement').selectOption('USDT_BEP20');
  await p.getByRole('button', { name: /Connecter mon wallet/ }).click();
  await p.getByRole('button', { name: 'Préparer le paiement' }).click();
  await shot(p, '02-paiement-recapitulatif');
  await p.getByRole('button', { name: /^Payer / }).click();
  await waitFor('fonds sécurisés', async () => (await b.api.get(`/api/orders/${order.id}`)).order.status === 'FUNDS_SECURED', { timeout: 90_000, interval: 1500 });
  const escrowBal = await balance(net.escrow.address);
  await shot(p, '03-fonds-securises');
  s.ok(`solde du séquestre ${formatUnits(escrowBal, 18)} tUSDT`);

  s = step('Vendeur : expédition déclarée');
  await v.api.post(`/api/orders/${order.id}/delivery`, { status: 'SHIPPED', carrier: 'Transporteur test', trackingNumber: 'E2E-0001' });
  s.ok();

  /* ---- Messagerie : accusé de lecture, signalement, consultation encadrée */
  s = step('Messagerie : « Lu », signalement d\'un message, consultation justifiée par l\'administration');
  const suspicious = 'Payez-moi plutôt hors plateforme, ce sera plus rapide.';
  await v.api.post(`/api/orders/${order.id}/messages`, { body: suspicious });
  await p.goto(`${WEB}/app/orders/${order.id}?tab=messages`);
  await p.getByText(suspicious).waitFor();
  await seller.page.goto(`${WEB}/app/orders/${order.id}?tab=messages`);
  await seller.page.getByText('Lu', { exact: true }).waitFor({ timeout: 20_000 });
  await p.getByRole('button', { name: 'Signaler ce message' }).click();
  const reportDialog = p.locator('dialog[open]').filter({ hasText: 'Signaler' });
  await reportDialog.getByLabel('Précisions').fill('Demande de paiement hors séquestre.');
  await reportDialog.getByRole('button', { name: 'Envoyer le signalement' }).click();
  await reportDialog.waitFor({ state: 'hidden' });
  await owner.page.goto(`${ADMIN}/reports?targetType=MESSAGE`);
  if (await owner.page.getByText(suspicious).isVisible()) throw new Error('Le contenu du message est visible sans consultation justifiée.');
  await owner.page.getByRole('button', { name: 'Consulter le message' }).first().click();
  const consultDialog = owner.page.locator('dialog[open]').filter({ hasText: 'Message signalé' });
  await consultDialog.getByLabel('Motif de la consultation').fill('Signalement de paiement hors séquestre (E2E).');
  await consultDialog.getByRole('button', { name: 'Consulter' }).click();
  await consultDialog.getByText(suspicious).waitFor();
  await shot(owner.page, '03b-message-signale');
  await consultDialog.getByRole('button', { name: 'Fermer', exact: true }).last().click();
  s.ok('« Lu » affiché, message révélé seulement après motif');

  /* ---- Litige ouvert par l'acheteur et enregistré par le contrat */
  s = step('Acheteur : litige déposé puis signé en chaîne (fonds bloqués dans le séquestre d\'origine)');
  await p.goto(`${WEB}/app/orders/${order.id}`);
  await p.getByRole('button', { name: /Ouvrir un litige/ }).click();
  await p.getByLabel('Description détaillée').fill('Le sac reçu présente une couture déchirée et ne correspond pas aux photos de l\'annonce.');
  await p.getByRole('button', { name: 'Déposer le dossier' }).click();
  await p.getByRole('button', { name: /Signer dans mon wallet/ }).click();
  await waitFor('litige enregistré en chaîne', async () => (await b.api.get(`/api/orders/${order.id}`)).order.transaction.escrowStatus === 'DISPUTED', { timeout: 90_000, interval: 1500 });
  if ((await balance(net.escrow.address)) !== escrowBal) throw new Error('Les fonds ont quitté le séquestre à l\'ouverture du litige.');
  s.ok('fonds toujours dans le séquestre');

  /* ---- Second administrateur (arbitre) créé par le propriétaire */
  s = step('Propriétaire : création d\'un administrateur « Litiges » arbitre (validation renforcée)');
  const roles = (await ownerApi.get('/admin-api/team/roles')).roles;
  const disputesRole = roles.find((r) => r.key === 'disputes');
  await owner.page.goto(`${ADMIN}/owner/team`);
  await owner.page.getByRole('button', { name: 'Nouvel administrateur' }).click();
  await owner.page.getByLabel('Nom complet').fill('Arbitre E2E');
  await owner.page.getByLabel('E-mail professionnel').fill('arbitre@e2e.kolis.test');
  await owner.page.locator('dialog[open] label', { hasText: disputesRole.name }).locator('input').check();
  await owner.page.locator('dialog[open] summary', { hasText: 'Adresses d\'arbitre' }).click();
  await owner.page.getByLabel('BNB Smart Chain (0x…)').fill(ARB_A.address);
  await owner.page.getByRole('button', { name: 'Créer le compte' }).click();
  await stepUpIfAsked(owner.page, ownerSecret);
  const tempPassword = (await owner.page.locator('dialog[open] code').textContent()).trim();
  await owner.page.getByRole('button', { name: "J'ai transmis le mot de passe" }).click();
  s.ok();

  s = step('Arbitre : première connexion (MFA + nouveau mot de passe)');
  const arb = await newContext('arbitre', ARB_A);
  const arbSecret = await adminFirstLogin(arb.page, 'arbitre@e2e.kolis.test', tempPassword);
  await arb.page.waitForURL(`${ADMIN}/password`);
  const arbPassword = `Arbitre${randomBytes(4).toString('hex')}2026`;
  await arb.page.getByLabel('Mot de passe actuel (provisoire)').fill(tempPassword);
  await arb.page.getByLabel('Nouveau mot de passe').fill(arbPassword);
  await arb.page.getByLabel('Confirmation').fill(arbPassword);
  await arb.page.getByRole('button', { name: 'Enregistrer' }).click();
  await arb.page.waitForURL((u) => !u.pathname.startsWith('/password'));
  if (await arb.page.getByText('Espace propriétaire').count()) throw new Error('Un administrateur ordinaire voit l\'espace propriétaire.');
  s.ok();

  /* ---- Décision à deux administrateurs */
  const disputeId = (await ownerApi.get('/admin-api/disputes?status=ACTIVE')).items[0].id;
  s = step('Propriétaire : consultation encadrée des preuves + proposition 70 % acheteur');
  await owner.page.goto(`${ADMIN}/disputes/${disputeId}`);
  await owner.page.getByRole('button', { name: 'Consulter' }).click();
  await owner.page.getByLabel('Motif de la consultation').fill('Instruction du litige avant décision.');
  await owner.page.locator('dialog[open]').getByRole('button', { name: 'Consulter' }).click();
  await owner.page.locator('dialog[open]').getByText(/Preuves \(\d+\)/).waitFor();
  await owner.page.keyboard.press('Escape');
  await owner.page.getByRole('button', { name: 'Proposer une décision' }).click();
  await owner.page.getByLabel('Part remboursée à l\'acheteur (%)').fill('70');
  await owner.page.getByLabel('Motivation').fill('Les photos de l\'acheteur montrent un défaut réel ; le vendeur a expédié dans les délais. Remboursement partiel de 70 %.');
  await owner.page.getByRole('button', { name: 'Proposer', exact: true }).click();
  await stepUpIfAsked(owner.page, ownerSecret);
  await owner.page.getByText('En attente de la validation d\'un second administrateur').waitFor();
  s.ok();

  s = step('Arbitre : validation (2ᵉ administrateur, validation renforcée) puis signature approveRuling depuis son wallet');
  await arb.page.goto(`${ADMIN}/disputes/${disputeId}`);
  await arb.page.getByRole('button', { name: /Valider \(2ᵉ administrateur\)/ }).click();
  await stepUpIfAsked(arb.page, arbSecret);
  await arb.page.getByRole('button', { name: /Signer comme arbitre/ }).click();
  await arb.page.getByText('Signature d\'arbitre enregistrée par le contrat.').waitFor({ timeout: 90_000 });
  await shot(arb.page, '04-signature-arbitre');
  s.ok();

  s = step('Second arbitre : signature hors plateforme puis synchronisation par l\'administration (quorum 2/3)');
  const detail = await ownerApi.get(`/admin-api/disputes/${disputeId}`);
  const approved = detail.decisions.find((d) => d.status === 'APPROVED');
  const arbB = createWalletClient({ chain: hardhat, transport: http(RPC), account: ARB_B });
  const hashB = await arbB.writeContract({ address: net.escrow.address, abi: ESCROW, functionName: 'approveRuling', args: [detail.chain.onchainRef, approved.buyerBps, approved.rulingHash] });
  await pub.waitForTransactionReceipt({ hash: hashB });
  await owner.page.goto(`${ADMIN}/disputes/${disputeId}`);
  await owner.page.getByRole('button', { name: /Synchroniser une transaction/ }).click();
  await owner.page.getByLabel('Hash de transaction').fill(hashB);
  await owner.page.getByRole('button', { name: 'Vérifier' }).click();
  await owner.page.getByText('Transaction vérifiée et appliquée.').waitFor({ timeout: 30_000 });
  s.ok();

  s = step('Délai d\'appel écoulé (temps de la chaîne locale avancé) puis exécution par le contrat');
  await owner.page.goto(`${ADMIN}/disputes/${disputeId}`);
  await owner.page.getByRole('button', { name: /Exécuter \(après le délai d'appel\)/ }).click();
  const refusal = owner.page.getByRole('alert').filter({ hasText: /TooEarly|annul|revert/i });
  const tooEarly = await appears(refusal.first(), 30_000);
  if (tooEarly) console.log(`\n    refus du contrat affiché : « ${(await refusal.first().textContent()).trim().slice(0, 120)} »`);
  if (!tooEarly) throw new Error('Le contrat aurait dû refuser l\'exécution avant la fin du délai d\'appel.');
  await rpc('evm_increaseTime', [4 * 86_400]);
  await rpc('evm_mine', []);
  await owner.page.reload();
  await owner.page.getByRole('button', { name: /Exécuter \(après le délai d'appel\)/ }).click();
  await owner.page.getByText('Décision exécutée par le contrat.').waitFor({ timeout: 90_000 });
  await waitFor('séquestre résolu', async () => (await ownerApi.get(`/admin-api/disputes/${disputeId}`)).dispute.status === 'CLOSED', { timeout: 60_000, interval: 1500 });
  await shot(owner.page, '05-decision-executee');
  s.ok('exécution refusée avant le délai, acceptée après');

  s = step('Contrôle des soldes (aucun fonds conservé par la plateforme)');
  const after = { buyer: await balance(BUYER.address), seller: await balance(SELLER.address), escrow: await balance(net.escrow.address) };
  const buyerNet = before.buyer - after.buyer; // ce que l'acheteur a finalement perdu
  const sellerGain = after.seller - before.seller;
  if (after.escrow !== 0n) throw new Error(`Le séquestre conserve ${after.escrow} unités.`);
  if (sellerGain <= 0n || buyerNet <= 0n || sellerGain >= buyerNet) throw new Error(`Répartition inattendue : vendeur +${sellerGain}, acheteur −${buyerNet}.`);
  s.ok(`acheteur −${formatUnits(buyerNet, 18)}, vendeur +${formatUnits(sellerGain, 18)} tUSDT`);

  s = step('Journal d\'audit chaîné intègre');
  const audit = await ownerApi.get('/admin-api/audit/verify');
  if (!audit.ok) throw new Error(`Chaîne d'audit rompue : ${audit.reason}`);
  s.ok(`${audit.checked} entrées vérifiées`);

  if (consoleErrors.length) {
    console.log('\nErreurs JavaScript relevées dans les navigateurs :');
    for (const e of consoleErrors) console.log(`  - ${e}`);
    throw new Error(`${consoleErrors.length} erreur(s) JavaScript.`);
  }
}

async function cleanup() {
  await browser?.close().catch(() => {});
  for (const c of children) {
    try {
      // Windows : pas de groupe de processus POSIX, on arrête l'arbre avec taskkill.
      if (IS_WIN) spawn('taskkill', ['/pid', String(c.child.pid), '/T', '/F'], { stdio: 'ignore' });
      else process.kill(-c.child.pid, 'SIGTERM');
    } catch {
      /* déjà arrêté */
    }
  }
  if (!failed && !process.env.E2E_KEEP) rmSync(TMP, { recursive: true, force: true });
}

try {
  await main();
  console.log(`\n✔ ${results.length} étapes réussies.`);
} catch (e) {
  failed = true;
  console.log('ÉCHEC');
  console.error(`\n✖ ${e.message}`);
  for (const c of children) console.error(`\n----- journal ${c.name} (fin) -----\n${c.log().slice(-3000)}`);
  for (const { label, page } of openPages) await page.screenshot({ path: join(TMP, `echec-${label}.png`), fullPage: true }).catch(() => {});
  console.error(`\nFichiers conservés pour analyse : ${TMP}`);
} finally {
  await cleanup();
  process.exit(failed ? 1 : 0);
}
