#!/usr/bin/env node
/**
 * CHAÎNE LOCALE PERSISTANTE (Hardhat, chainId 31337) — développement uniquement.
 *
 * Problème : le nœud Hardhat garde tout en mémoire ; à l'arrêt, contrats, soldes,
 * blocs et transactions disparaissent alors que la base KOLIS (SQLite) les référence.
 *
 * Solution : ce serveur répond avec le MÊME traitement JSON-RPC que `hardhat node`, mais
 * chaque opération qui modifie l'état (transaction, minage, réglage de compte) est
 * ajoutée à un journal (journal.jsonl, écrit et synchronisé sur disque AVANT que la
 * réponse ne soit renvoyée). Au démarrage suivant, le journal est rejoué dans l'ordre,
 * avec l'horodatage exact de chaque bloc et la même date de genèse : la chaîne obtenue
 * est identique. L'empreinte (hash) de CHAQUE bloc rejoué est comparée à celle qui a
 * été enregistrée ; au moindre écart, le démarrage est refusé et rien n'est modifié
 * (aucune perte silencieuse, aucun redéploiement automatique).
 *
 * Après le rejeu, un bloc vide de « reprise » est miné à l'heure courante pour que le
 * temps de la chaîne rattrape le temps réel écoulé pendant l'arrêt.
 *
 * Opérations refusées (incompatibles avec un journal linéaire) : evm_snapshot,
 * evm_revert, hardhat_reset, evm_setAutomine, evm_setIntervalMining,
 * hardhat_dropTransaction.
 *
 * Usage : node scripts/persistent-chain.cjs --state-dir <dossier> [--port 8545] [--host 127.0.0.1]
 * Aucune valeur réelle : comptes et clés de test PUBLICS de Hardhat.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const CONTRACTS_ROOT = path.resolve(__dirname, '..');
const JOURNAL_VERSION = 1;
const CHAIN_ID = 31337;

// ---------------------------------------------------------------- arguments
function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const STATE_DIR = path.resolve(arg('state-dir', path.join(CONTRACTS_ROOT, '..', 'kolis-local', 'chain')));
const PORT = Number(arg('port', '8545'));
const HOST = arg('host', '127.0.0.1');
const META_FILE = path.join(STATE_DIR, 'meta.json');
const JOURNAL_FILE = path.join(STATE_DIR, 'journal.jsonl');

const log = (msg) => console.log(`[${new Date().toISOString()}] ${msg}`);
function fatal(msg) {
  console.error(`[${new Date().toISOString()}] ✖ ${msg}`);
  process.exit(1);
}

// ---------------------------------------------------------------- verrou = port réservé
// Le serveur HTTP écoute AVANT toute lecture du journal : un second exemplaire ne peut
// pas obtenir le port et s'arrête sans rien écrire. Le système libère le port à la mort
// du processus, quelle qu'en soit la cause (arrêt brutal, coupure de courant) : aucun
// verrou périmé, aucune confusion avec un PID réattribué après un redémarrage.
const http = require('node:http');
fs.mkdirSync(STATE_DIR, { recursive: true });
let rpcHandler = null; // branché une fois le rejeu vérifié
const httpServer = http.createServer((req, res) => {
  if (rpcHandler) return rpcHandler.handleHttp(req, res);
  res.writeHead(503, { 'content-type': 'application/json', 'retry-after': '2' });
  res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Chaîne locale KOLIS en cours de rejeu du journal, réessayez dans un instant.' } }));
});
const portReserved = new Promise((resolve) => {
  httpServer.once('error', (e) =>
    fatal(
      e.code === 'EADDRINUSE'
        ? `le port ${HOST}:${PORT} est déjà utilisé (une autre chaîne locale est-elle démarrée ? STOP-KOLIS). Le journal n'a pas été touché.`
        : `impossible d'écouter sur ${HOST}:${PORT} : ${e.message}`
    )
  );
  httpServer.listen(PORT, HOST, () => resolve(httpServer.address()));
});
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
  process.on(sig, () => {
    log(`Arrêt demandé (${sig}).`);
    process.exit(0);
  });
}

// ---------------------------------------------------------------- métadonnées et journal
let meta;
function installedHardhatVersion() {
  return require(path.join(path.dirname(require.resolve('hardhat/package.json', { paths: [CONTRACTS_ROOT] })), 'package.json')).version;
}

function loadOrCreateMeta() {
if (fs.existsSync(META_FILE)) {
  meta = JSON.parse(fs.readFileSync(META_FILE, 'utf8'));
  if (meta.version !== JOURNAL_VERSION || meta.chainId !== CHAIN_ID) fatal(`meta.json incompatible (${META_FILE}).`);
  const current = installedHardhatVersion();
  if (meta.hardhatVersion && meta.hardhatVersion !== current) {
    log(`⚠ Hardhat ${current} installé, chaîne créée avec Hardhat ${meta.hardhatVersion} : chaque bloc rejoué sera vérifié ; en cas d'écart, rien ne sera modifié (voir docs/WINDOWS_LOCAL_SETUP.md).`);
  }
} else {
  if (fs.existsSync(JOURNAL_FILE) && fs.statSync(JOURNAL_FILE).size > 0) fatal(`journal présent sans meta.json (${STATE_DIR}) : état incohérent, rien n'est modifié.`);
  // Date de genèse arrondie à la seconde : c'est elle qui rend la chaîne reproductible.
  meta = {
    version: JOURNAL_VERSION,
    chainId: CHAIN_ID,
    initialDate: new Date(Math.floor(Date.now() / 1000) * 1000).toISOString(),
    createdAt: new Date().toISOString(),
    hardhatVersion: installedHardhatVersion(),
    _avertissement: 'Chaîne LOCALE de développement — comptes et jetons de TEST, sans valeur réelle.'
  };
  fs.writeFileSync(META_FILE, JSON.stringify(meta, null, 2));
  log(`Nouvelle chaîne locale persistante créée dans ${STATE_DIR}`);
}
}

function readJournal() {
  if (!fs.existsSync(JOURNAL_FILE)) return [];
  const raw = fs.readFileSync(JOURNAL_FILE, 'utf8');
  const lines = raw.split('\n');
  const entries = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    try {
      entries.push(JSON.parse(line));
    } catch {
      const isLast = lines.slice(i + 1).every((l) => !l.trim());
      if (!isLast) fatal(`journal corrompu à la ligne ${i + 1} (${JOURNAL_FILE}). Restaurez une sauvegarde (RESTORE-KOLIS).`);
      // Dernière ligne tronquée (arrêt brutal pendant l'écriture) : la réponse n'avait
      // jamais été renvoyée. On la met de côté, sans la supprimer.
      const aside = path.join(STATE_DIR, `journal-ligne-tronquee-${Date.now()}.txt`);
      fs.writeFileSync(aside, line);
      const kept = lines.slice(0, i).filter((l) => l.trim()).join('\n') + '\n';
      fs.copyFileSync(JOURNAL_FILE, path.join(STATE_DIR, `journal-avant-reparation-${Date.now()}.jsonl`));
      fs.writeFileSync(JOURNAL_FILE, kept);
      log(`⚠ Dernière ligne du journal tronquée (arrêt brutal) : mise de côté dans ${aside}.`);
    }
  }
  return entries;
}

let journalFd = null;
function appendEntry(entry) {
  if (journalFd === null) journalFd = fs.openSync(JOURNAL_FILE, 'a');
  fs.writeSync(journalFd, JSON.stringify(entry) + '\n');
  fs.fsyncSync(journalFd);
}

// ---------------------------------------------------------------- Hardhat en processus
let base = null; // fournisseur Hardhat en processus, créé après lecture de meta.json
function loadHardhat() {
  process.env.KOLIS_CHAIN_INITIAL_DATE = meta.initialDate;
  process.chdir(CONTRACTS_ROOT);
  const hre = require('hardhat');
  base = hre.network.provider;
}

/** Opérations journalisées : elles minent des blocs ou modifient l'état. */
const RECORDED = new Set([
  'eth_sendTransaction',
  'eth_sendRawTransaction',
  'evm_mine',
  'hardhat_mine',
  'hardhat_setBalance',
  'hardhat_setCode',
  'hardhat_setNonce',
  'hardhat_setStorageAt',
  'hardhat_impersonateAccount',
  'hardhat_stopImpersonatingAccount',
  'hardhat_setCoinbase',
  'hardhat_setNextBlockBaseFeePerGas',
  'hardhat_setPrevRandao',
  'hardhat_setMinGasPrice',
  'evm_setBlockGasLimit'
]);
/** Opérations refusées : elles réécrivent l'historique ou changent le mode de minage. */
const REFUSED = new Set(['evm_snapshot', 'evm_revert', 'hardhat_reset', 'evm_setAutomine', 'evm_setIntervalMining', 'hardhat_dropTransaction']);

const hexToNum = (h) => Number(BigInt(h));
const toHex = (n) => '0x' + BigInt(n).toString(16);
async function blockNumber() {
  return hexToNum(await base.request({ method: 'eth_blockNumber' }));
}
async function blockInfo(n) {
  const b = await base.request({ method: 'eth_getBlockByNumber', params: [toHex(n), false] });
  return { number: n, timestamp: hexToNum(b.timestamp), hash: b.hash };
}

// Exécution séquentielle des opérations d'écriture (une seule à la fois).
let queue = Promise.resolve();
function serialized(fn) {
  const run = queue.then(fn, fn);
  queue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

let seq = 0;
let lastHead = null;
const startedAt = new Date().toISOString();

/** Exécute une opération d'écriture et l'ajoute au journal si elle a modifié l'état. */
function recordedRequest(args) {
  return serialized(async () => {
    const before = await blockNumber();
    // Copie : Hardhat complète les paramètres reçus (ex. gas) ; on journalise l'original.
    const params = JSON.parse(JSON.stringify(args.params ?? []));
    let result;
    let error = null;
    try {
      result = await base.request({ method: args.method, params: JSON.parse(JSON.stringify(params)) });
    } catch (e) {
      error = e;
    }
    const after = await blockNumber();
    const blocks = [];
    for (let n = before + 1; n <= after; n++) blocks.push(await blockInfo(n));
    const isSetter = !['eth_sendTransaction', 'eth_sendRawTransaction', 'evm_mine', 'hardhat_mine'].includes(args.method);
    if (blocks.length > 0 || (isSetter && !error)) {
      seq += 1;
      appendEntry({ seq, method: args.method, params, blocks, at: new Date().toISOString() });
      if (blocks.length) lastHead = blocks[blocks.length - 1];
    }
    if (error) throw error;
    return result;
  });
}

const recordingProvider = new Proxy({}, {
  get(_unused, prop) {
    const target = base;
    if (prop === 'request') {
      return async (args) => {
        if (REFUSED.has(args.method)) {
          const e = new Error(`${args.method} est désactivé sur la chaîne locale persistante de KOLIS (l'historique ne peut pas être réécrit).`);
          e.code = -32601;
          throw e;
        }
        if (args.method === 'kolis_chainStatus') {
          return { persistent: true, stateDir: STATE_DIR, entries: seq, head: lastHead, initialDate: meta.initialDate, startedAt, pid: process.pid };
        }
        if (RECORDED.has(args.method)) return recordedRequest(args);
        return target.request(args);
      };
    }
    const v = Reflect.get(target, prop);
    return typeof v === 'function' ? v.bind(target) : v;
  }
});

// ---------------------------------------------------------------- rejeu vérifié
async function replay(entries) {
  if (!entries.length) return;
  log(`Rejeu du journal : ${entries.length} opération(s)…`);
  const t0 = Date.now();
  for (const entry of entries) {
    if (entry.seq !== seq + 1) fatal(`journal discontinu (attendu ${seq + 1}, lu ${entry.seq}). Rien n'a été modifié ; restaurez une sauvegarde.`);
    const before = await blockNumber();
    if (entry.blocks.length) {
      // Horodatage exact du premier bloc produit par l'opération.
      await base.request({ method: 'evm_setNextBlockTimestamp', params: [entry.blocks[0].timestamp] });
    }
    try {
      await base.request({ method: entry.method, params: JSON.parse(JSON.stringify(entry.params)) });
    } catch {
      /* une transaction annulée l'était déjà lors de l'enregistrement : le bloc est vérifié ci-dessous */
    }
    const after = await blockNumber();
    if (after - before !== entry.blocks.length) {
      fatal(`rejeu non reproductible à l'opération ${entry.seq} (${entry.method}) : ${after - before} bloc(s) au lieu de ${entry.blocks.length}. Rien n'a été modifié.`);
    }
    for (const expected of entry.blocks) {
      const got = await blockInfo(expected.number);
      if (got.hash !== expected.hash || got.timestamp !== expected.timestamp) {
        fatal(
          `rejeu non reproductible au bloc ${expected.number} (opération ${entry.seq}, ${entry.method}) : empreinte ${got.hash} au lieu de ${expected.hash}. ` +
            `Le journal et la base KOLIS sont conservés intacts ; voir docs/WINDOWS_LOCAL_SETUP.md, « Chaîne locale non reproductible ».`
        );
      }
    }
    seq = entry.seq;
    if (entry.blocks.length) lastHead = entry.blocks[entry.blocks.length - 1];
  }
  log(`✔ Rejeu vérifié en ${((Date.now() - t0) / 1000).toFixed(1)} s : ${seq} opération(s), bloc ${lastHead ? lastHead.number : 0} (${lastHead ? lastHead.hash : '—'}).`);
}

async function main() {
  await portReserved;
  loadOrCreateMeta();
  loadHardhat();
  const chainId = hexToNum(await base.request({ method: 'eth_chainId' }));
  if (chainId !== CHAIN_ID) fatal(`chainId ${chainId} inattendu.`);
  const genesis = await blockInfo(0);
  if (meta.genesisHash && meta.genesisHash !== genesis.hash) {
    fatal(`bloc de genèse différent (${genesis.hash} au lieu de ${meta.genesisHash}) : version de Hardhat ou configuration modifiée. Rien n'a été modifié.`);
  }
  if (!meta.genesisHash) {
    meta.genesisHash = genesis.hash;
    fs.writeFileSync(META_FILE, JSON.stringify(meta, null, 2));
  }

  await replay(readJournal());

  // Bloc de reprise : le temps de la chaîne rattrape le temps réel écoulé pendant l'arrêt.
  const head = await blockInfo(await blockNumber());
  const now = Math.floor(Date.now() / 1000);
  if (head.timestamp < now) {
    await recordingProvider.request({ method: 'evm_mine', params: [now] });
    log(`Bloc de reprise miné à l'heure courante (bloc ${lastHead.number}).`);
  }

  const { JsonRpcHandler } = require('hardhat/internal/hardhat-network/jsonrpc/handler');
  rpcHandler = new JsonRpcHandler(recordingProvider);
  log(`✔ Chaîne locale persistante prête sur http://${HOST}:${PORT} (chainId ${CHAIN_ID}) — journal : ${JOURNAL_FILE}`);
}

main().catch((e) => fatal(e && e.stack ? e.stack : String(e)));
