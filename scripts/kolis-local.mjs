#!/usr/bin/env node
/**
 * KOLIS — gestionnaire de l'environnement LOCAL permanent (Windows 10/11, Linux, macOS).
 *
 * Appelé par les fichiers windows\*.cmd (double-clic) ou directement :
 *   node scripts/kolis-local.mjs <commande> [options]
 *
 * Commandes : install · start · stop · restart · status · test · backup · restore ·
 *             create-owner · demo-users · demo-admins · advance-time · help
 *
 * Principes :
 *  - aucune donnée n'est supprimée : la base SQLite, les fichiers privés, les clés de
 *    développement et l'état de la chaîne locale sont conservés d'un démarrage à l'autre ;
 *  - seuls les processus lancés par KOLIS (reconnus à leur ligne de commande, qui
 *    contient le chemin du projet) sont arrêtés ;
 *  - chaîne locale de TEST uniquement (chainId 31337) : aucun Mainnet, aucun fonds réel.
 *
 * Aucune dépendance en dehors de Node.js (≥ 22.13) et des modules du projet.
 */
import { execFile, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync,
  copyFileSync,
  cpSync,
  createReadStream,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  writeFileSync,
  writeSync
} from 'node:fs';
import { connect } from 'node:net';
import { arch, release, type as osType, version as osVersion } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseEnv, promisify } from 'node:util';
import { NATIVE_PROBE, describeEnv, maskSecrets, probableCauses, riskyPathChars, stripAnsi } from './local/diagnostics.mjs';
import { matchesMarkers, parseNetstatListener, parsePsOutput, parseWindowsProcessJson, rootProcesses } from './local/process-match.mjs';

const execFileP = promisify(execFile);

// node:sqlite est stable dans les faits mais signalé « expérimental » par Node 22 : avertissement masqué.
const NODE_FLAGS = ['--disable-warning=ExperimentalWarning'];
const emitWarning = process.emitWarning.bind(process);
process.emitWarning = (w, ...rest) => {
  const type = typeof rest[0] === 'string' ? rest[0] : rest[0]?.type;
  if (type === 'ExperimentalWarning' || w?.name === 'ExperimentalWarning') return;
  emitWarning(w, ...rest);
};

// ------------------------------------------------------------------ chemins
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const IS_WIN = process.platform === 'win32';
const LOCAL = join(ROOT, 'kolis-local');
const DIRS = {
  chain: join(LOCAL, 'chain'),
  logs: join(LOCAL, 'logs'),
  run: join(LOCAL, 'run'),
  reports: join(LOCAL, 'reports'),
  backups: join(LOCAL, 'backups'),
  archives: join(LOCAL, 'archives'),
  tools: join(LOCAL, 'tools')
};
const API_DIR = join(ROOT, 'apps', 'api');
const WEB_DIR = join(ROOT, 'apps', 'web');
const ADMIN_DIR = join(ROOT, 'apps', 'admin');
const CONTRACTS_DIR = join(ROOT, 'contracts');
const ENV_FILE = join(API_DIR, '.env');
const ENV_EXAMPLE = join(API_DIR, '.env.example');
const DEPLOYED_FILE = join(ROOT, 'config', 'networks', 'local.deployed.json');
const STATE_FILE = join(DIRS.run, 'services.json');
const CHAIN_SCRIPT = join(CONTRACTS_DIR, 'scripts', 'persistent-chain.cjs');
const API_SERVER = join(API_DIR, 'src', 'server.ts');
const VITE = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
const MIN_NODE = [22, 13, 0];

const PORTS = { chain: 8545, api: 4000, web: 5173, admin: 5174 };
const URLS = {
  chain: `http://127.0.0.1:${PORTS.chain}`,
  api: `http://127.0.0.1:${PORTS.api}`,
  web: `http://localhost:${PORTS.web}`,
  admin: `http://localhost:${PORTS.admin}`
};
// Les deux interfaces écoutent explicitement sur 127.0.0.1 (et non sur « localhost »,
// que Windows résout souvent en ::1 seulement) : adresse fixe, contrôlée directement.
// Le navigateur ouvre http://localhost:… (origine autorisée par l'API), qu'il résout
// vers 127.0.0.1 au besoin.
const VITE_HOST = '127.0.0.1';
const PROBE = { web: `http://${VITE_HOST}:${PORTS.web}`, admin: `http://${VITE_HOST}:${PORTS.admin}` };

// ------------------------------------------------------------------ affichage
const supportsColor = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code, s) => (supportsColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const out = {
  title: (s) => console.log(`\n${c('1;36', `══ ${s} ══`)}`),
  step: (s) => console.log(`\n${c('1', `▶ ${s}`)}`),
  ok: (s) => console.log(`  ${c('32', '✔')} ${s}`),
  info: (s) => console.log(`  ${c('90', '•')} ${s}`),
  warn: (s) => console.log(`  ${c('33', '⚠')} ${s}`),
  err: (s) => console.log(`  ${c('31', '✖')} ${s}`)
};
class KolisError extends Error {}
const fail = (msg) => {
  throw new KolisError(msg);
};

// ------------------------------------------------------------------ arguments
const argv = process.argv.slice(2);
const command = argv[0] ?? 'help';
const flags = new Set(argv.filter((a) => a.startsWith('--') && !a.includes('=')));
const opt = (name) => {
  const i = argv.indexOf(`--${name}`);
  if (i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--')) return argv[i + 1];
  const eq = argv.find((a) => a.startsWith(`--${name}=`));
  return eq ? eq.slice(name.length + 3) : undefined;
};
const VALUE_OPTIONS = new Set(['--backup', '--confirm', '--label', '--days']);
const positional = argv.slice(1).filter((a, i, arr) => !a.startsWith('--') && !(i > 0 && VALUE_OPTIONS.has(arr[i - 1])));

// ------------------------------------------------------------------ utilitaires
const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ensureDirs = () => Object.values(DIRS).forEach((d) => mkdirSync(d, { recursive: true }));
const rel = (p) => relative(ROOT, p) || '.';
const fmtSize = (n) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} Mo` : n > 1024 ? `${(n / 1024).toFixed(1)} Ko` : `${n} o`);

function nodeVersionOk() {
  const v = process.versions.node.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (v[i] > MIN_NODE[i]) return true;
    if (v[i] < MIN_NODE[i]) return false;
  }
  return true;
}

async function ask(question) {
  if (!process.stdin.isTTY) return '';
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}
/** Confirmation explicite : le mot exact doit être saisi (ou passé par --confirm). */
async function confirmWord(word, question) {
  if (opt('confirm') !== undefined) return opt('confirm') === word;
  if (!process.stdin.isTTY) return false;
  return (await ask(`${question}\n  Tapez ${c('1', word)} pour confirmer (toute autre réponse annule) : `)) === word;
}
async function yesNo(question, def = false) {
  if (flags.has('--yes')) return true;
  if (!process.stdin.isTTY) return false; // sans terminal : jamais d'action implicite
  const a = (await ask(`${question} [${def ? 'O/n' : 'o/N'}] `)).toLowerCase();
  return a ? a === 'o' || a === 'oui' || a === 'y' || a === 'yes' : def;
}

function readApiEnv() {
  if (!existsSync(ENV_FILE)) return {};
  try {
    return parseEnv(readFileSync(ENV_FILE, 'utf8'));
  } catch {
    return {};
  }
}
function dataPaths() {
  const env = readApiEnv();
  const v = (k, d) => (env[k] && env[k].trim() ? env[k].trim() : d);
  const db = resolve(API_DIR, v('DATABASE_PATH', 'data/kolis.db'));
  return {
    db,
    dataDir: dirname(db),
    storage: resolve(API_DIR, v('STORAGE_DIR', 'storage')),
    secrets: join(API_DIR, 'data', '.dev-secrets.json'),
    env
  };
}

/** npm lancé via node + npm-cli.js : pas de shell, chemins avec espaces sans risque. */
function npmCli() {
  const base = dirname(process.execPath);
  const candidates = [join(base, 'node_modules', 'npm', 'bin', 'npm-cli.js'), join(base, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')];
  return candidates.find((p) => existsSync(p)) ?? null;
}

/** Exécute une commande au premier plan ; sortie affichée et copiée dans un journal. */
function runCmd(cmd, args, { cwd = ROOT, env = {}, logFile = null, silent = false, shell = false, inherit = false } = {}) {
  if (inherit) {
    // Commande interactive (saisie masquée de mots de passe) : terminal transmis tel quel.
    return new Promise((resolveP) => {
      const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: 'inherit', windowsHide: false, shell });
      child.on('error', () => resolveP(127));
      child.on('close', (code) => resolveP(code ?? 1));
    });
  }
  return new Promise((resolveP) => {
    const fd = logFile ? openSync(logFile, 'a') : null;
    if (fd !== null) writeSync(fd, `\n=== ${new Date().toISOString()} — ${[cmd, ...args].join(' ')} (dans ${cwd})\n`);
    const child = spawn(cmd, args, { cwd, env: { ...process.env, FORCE_COLOR: '0', ...env }, stdio: ['inherit', 'pipe', 'pipe'], windowsHide: true, shell });
    const write = (chunk, stream) => {
      if (!silent) stream.write(chunk);
      if (fd !== null) writeSync(fd, chunk);
    };
    child.stdout.on('data', (d) => write(d, process.stdout));
    child.stderr.on('data', (d) => write(d, process.stderr));
    child.on('error', (e) => {
      write(Buffer.from(`\n${e.message}\n`), process.stderr);
      if (fd !== null) closeSync(fd);
      resolveP(127);
    });
    child.on('close', (code) => {
      if (fd !== null) closeSync(fd);
      resolveP(code ?? 1);
    });
  });
}
function npm(args, o = {}) {
  const cli = npmCli();
  return cli ? runCmd(process.execPath, [cli, ...args], o) : runCmd(IS_WIN ? 'npm.cmd' : 'npm', args, { ...o, shell: IS_WIN });
}
/** Script TypeScript du projet exécuté par Node avec le chargeur tsx. */
function tsxScript(script, args = [], o = {}) {
  return runCmd(process.execPath, [...NODE_FLAGS, '--import', 'tsx', script, ...args], o);
}

// ------------------------------------------------------------------ réseau
function portOpen(port, host) {
  return new Promise((r) => {
    const s = connect({ port, host });
    const done = (v) => {
      s.destroy();
      r(v);
    };
    s.setTimeout(800, () => done(false));
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
}
async function portInUse(port) {
  return (await portOpen(port, '127.0.0.1')) || (await portOpen(port, '::1'));
}
/** Processus qui écoute sur un port (information pour l'utilisateur, au mieux). */
async function portPid(port) {
  try {
    if (IS_WIN) {
      const { stdout } = await execFileP('netstat', ['-ano', '-p', 'TCP'], { windowsHide: true });
      return parseNetstatListener(stdout, port) ?? parseNetstatListener((await execFileP('netstat', ['-ano', '-p', 'TCPv6'], { windowsHide: true })).stdout, port);
    }
    try {
      const { stdout } = await execFileP('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t']);
      return Number(stdout.trim().split('\n')[0]) || null;
    } catch {
      const { stdout } = await execFileP('ss', ['-ltnpH']);
      const m = stdout.split('\n').find((l) => new RegExp(`:${port}\\s`).test(l))?.match(/pid=(\d+)/);
      return m ? Number(m[1]) : null;
    }
  } catch {
    return null;
  }
}
async function portOwner(port) {
  const pid = await portPid(port);
  if (!pid) return null;
  try {
    if (IS_WIN) {
      const { stdout } = await execFileP('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { windowsHide: true });
      return `PID ${pid} (${stdout.split(',')[0]?.replace(/"/g, '') || 'inconnu'})`;
    }
    const { stdout } = await execFileP('ps', ['-o', 'comm=', '-p', String(pid)]);
    return `PID ${pid} (${stdout.trim() || 'inconnu'})`;
  } catch {
    return `PID ${pid}`;
  }
}
async function rpc(method, params = [], timeoutMs = 3000) {
  const res = await fetch(URLS.chain, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(timeoutMs)
  });
  const j = await res.json();
  if (j.error) throw new Error(j.error.message);
  return j.result;
}
async function httpGet(url, timeoutMs = 3000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: 'manual' });
  return { status: res.status, text: await res.text() };
}
/** Page d'une interface Vite : HTTP 200 et point de montage React présent. */
async function pageHealth(url) {
  const r = await httpGet(url, 5000);
  return r.status === 200 && /id="root"/.test(r.text) ? { ok: true, detail: `HTTP 200, page servie (${url})` } : { ok: false, detail: `HTTP ${r.status} (${url})` };
}

/**
 * Charge réellement les modules natifs (Vite/rollup, esbuild, lightningcss, Tailwind,
 * Hardhat) dans un processus séparé. Renvoie { nom: { ok, detail } }, ou null si la
 * vérification elle-même n'a pas pu s'exécuter.
 */
function checkNativeDeps() {
  const r = spawnSync(process.execPath, ['-e', NATIVE_PROBE], { cwd: ROOT, env: { ...process.env, KOLIS_ROOT: ROOT }, encoding: 'utf8', windowsHide: true, timeout: 60_000 });
  try {
    return JSON.parse(r.stdout);
  } catch {
    return null;
  }
}
const brokenDeps = (res) => (res ? Object.entries(res).filter(([, v]) => !v.ok) : [['vérification', { detail: 'impossible d\'exécuter le contrôle des dépendances' }]]);

// ------------------------------------------------------------------ processus
/**
 * Processus node.exe avec leur ligne de commande, ou null si la liste est indisponible
 * (PowerShell bloqué par une stratégie d'entreprise, par exemple).
 */
async function listNodeProcesses() {
  try {
    if (IS_WIN) {
      const ps =
        "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Select-Object ProcessId,ParentProcessId,CommandLine | ConvertTo-Json -Compress";
      // -EncodedCommand (UTF-16LE en base64) : aucun problème de guillemets ; stratégie d'exécution limitée à ce processus.
      const { stdout } = await execFileP(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')],
        { windowsHide: true, maxBuffer: 16 * 1024 * 1024 }
      );
      return parseWindowsProcessJson(stdout);
    }
    const { stdout } = await execFileP('ps', ['-axo', 'pid=,ppid=,args='], { maxBuffer: 16 * 1024 * 1024 });
    return parsePsOutput(stdout);
  } catch {
    if (!listNodeProcesses.warned) out.warn('liste des processus indisponible : identification des services KOLIS par leur port et le PID enregistré au démarrage.');
    listNodeProcesses.warned = true;
    return null;
  }
}
function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}
async function killTree(pid) {
  if (IS_WIN) {
    await execFileP('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }).catch(() => {});
  } else {
    try {
      process.kill(-pid, 'SIGTERM');
    } catch {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {
        /* déjà arrêté */
      }
    }
    for (let i = 0; i < 50 && pidAlive(pid); i++) await sleep(100);
    if (pidAlive(pid)) {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          /* déjà arrêté */
        }
      }
    }
  }
  for (let i = 0; i < 50 && pidAlive(pid); i++) await sleep(100);
  return !pidAlive(pid);
}

function readState() {
  try {
    return JSON.parse(readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return {};
  }
}
function writeState(s) {
  mkdirSync(DIRS.run, { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(s, null, 2));
}

// ------------------------------------------------------------------ services
const SERVICES = [
  {
    id: 'chain',
    label: 'Blockchain locale de TEST (Hardhat persistante)',
    port: PORTS.chain,
    url: URLS.chain,
    cwd: CONTRACTS_DIR,
    args: [CHAIN_SCRIPT, '--state-dir', DIRS.chain, '--port', String(PORTS.chain), '--host', '127.0.0.1'],
    markers: [CHAIN_SCRIPT],
    timeoutMs: 15 * 60_000, // le rejeu d'un long journal peut prendre du temps
    async health() {
      const chainId = Number(await rpc('eth_chainId'));
      if (chainId !== 31337) return { ok: false, detail: `chainId ${chainId} inattendu` };
      const s = await rpc('kolis_chainStatus').catch(() => null);
      if (!s?.persistent) return { ok: false, detail: 'nœud non persistant (pas lancé par KOLIS)' };
      return { ok: true, detail: `chainId 31337, bloc ${s.head?.number ?? 0}, ${s.entries} opération(s) journalisée(s)` };
    }
  },
  {
    id: 'api',
    label: 'Backend central (API)',
    port: PORTS.api,
    url: URLS.api,
    cwd: API_DIR,
    args: ['--import', 'tsx', API_SERVER],
    markers: [API_SERVER],
    timeoutMs: 120_000,
    async health() {
      const r = await httpGet(`${URLS.api}/health`);
      const j = JSON.parse(r.text);
      return j.service === 'kolis-api' && j.status === 'ok' ? { ok: true, detail: `/health OK (${j.env})` } : { ok: false, detail: `réponse inattendue (${r.status})` };
    }
  },
  {
    id: 'web',
    label: 'KOLIS-BF (application publique)',
    port: PORTS.web,
    url: URLS.web,
    cwd: WEB_DIR,
    args: [VITE, WEB_DIR, '--host', VITE_HOST, '--port', String(PORTS.web), '--strictPort'],
    markers: [VITE, WEB_DIR],
    timeoutMs: 120_000,
    async health() {
      return pageHealth(PROBE.web);
    }
  },
  {
    id: 'admin',
    label: 'KOLIS SUPERVISION ADMIN',
    port: PORTS.admin,
    url: URLS.admin,
    cwd: ADMIN_DIR,
    args: [VITE, ADMIN_DIR, '--host', VITE_HOST, '--port', String(PORTS.admin), '--strictPort'],
    markers: [VITE, ADMIN_DIR],
    timeoutMs: 120_000,
    async health() {
      return pageHealth(PROBE.admin);
    }
  }
];
const svcById = (id) => SERVICES.find((s) => s.id === id);
const logFileOf = (svc) => join(DIRS.logs, `${svc.id}.log`);

/** Processus KOLIS d'un service (reconnus à leur ligne de commande). */
/** Processus KOLIS d'un service, reconnus à leur ligne de commande (chemin du projet). */
async function kolisProcesses(svc, procs) {
  if (procs) return rootProcesses(procs.filter((p) => p.pid !== process.pid && matchesMarkers(p.cmd, svc.markers, IS_WIN)));
  // Repli : PID enregistré par START-KOLIS ET qui écoute bien sur le port du service.
  const known = readState()[svc.id]?.pid;
  return known && pidAlive(known) && (await portPid(svc.port)) === known ? [{ pid: known, ppid: 0, cmd: '' }] : [];
}
async function healthOf(svc) {
  try {
    return await svc.health();
  } catch (e) {
    return { ok: false, detail: e.name === 'TimeoutError' ? 'pas de réponse' : 'injoignable' };
  }
}
function tail(file, lines = 25) {
  if (!existsSync(file)) return '';
  const text = stripAnsi(readFileSync(file, 'utf8'));
  return text.split(/\r?\n/).slice(-lines).join('\n');
}
function startService(svc) {
  mkdirSync(DIRS.logs, { recursive: true });
  const fd = openSync(logFileOf(svc), 'a');
  writeSync(fd, `\n===== ${new Date().toISOString()} — démarrage de ${svc.label} =====\n`);
  // NO_COLOR : journaux lisibles (Vite considère toute valeur de FORCE_COLOR, même 0, comme « couleurs activées »).
  const env = { ...process.env, NO_COLOR: '1', BROWSER: 'none' };
  delete env.FORCE_COLOR;
  delete env.NODE_ENV; // la configuration de l'API (apps/api/.env) décide
  const child = spawn(process.execPath, [...NODE_FLAGS, ...svc.args], { cwd: svc.cwd, env, detached: true, stdio: ['ignore', fd, fd], windowsHide: true });
  closeSync(fd);
  child.unref();
  return child;
}
async function waitHealthy(svc, child) {
  let exited = null;
  child?.once('exit', (code) => {
    exited = code ?? 1;
  });
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < svc.timeoutMs) {
    if (exited !== null) return { ok: false, detail: `le processus s'est arrêté (code ${exited})` };
    last = await healthOf(svc);
    if (last.ok) return last;
    await sleep(700);
  }
  return { ok: false, detail: `délai dépassé (${Math.round(svc.timeoutMs / 1000)} s) — ${last?.detail ?? ''}` };
}

// ------------------------------------------------------------------ base de données
async function openDb(path, readOnly = true) {
  const { DatabaseSync } = await import('node:sqlite');
  return new DatabaseSync(path, readOnly ? { readOnly: true } : {});
}
async function dbSummary() {
  const { db } = dataPaths();
  if (!existsSync(db)) return { exists: false, path: db };
  try {
    const d = await openDb(db);
    const count = (t) => {
      try {
        return d.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
      } catch {
        return null;
      }
    };
    const check = d.prepare('PRAGMA quick_check').get();
    const r = {
      exists: true,
      path: db,
      size: statSync(db).size + (existsSync(`${db}-wal`) ? statSync(`${db}-wal`).size : 0),
      integrity: Object.values(check)[0],
      migrations: count('schema_migrations'),
      owner: (() => {
        try {
          return d.prepare('SELECT email FROM administrators WHERE is_owner = 1').get()?.email ?? null;
        } catch {
          return null;
        }
      })(),
      counts: { utilisateurs: count('users'), administrateurs: count('administrators'), annonces: count('listings'), commandes: count('orders'), litiges: count('disputes'), 'entrées d\'audit': count('audit_logs') }
    };
    d.close();
    return r;
  } catch (e) {
    return { exists: true, path: db, error: e.message };
  }
}

// ------------------------------------------------------------------ chaîne et contrats
function journalInfo() {
  const j = join(DIRS.chain, 'journal.jsonl');
  const meta = join(DIRS.chain, 'meta.json');
  if (!existsSync(meta)) return { exists: false };
  const lines = existsSync(j) ? readFileSync(j, 'utf8').split('\n').filter((l) => l.trim()).length : 0;
  return { exists: true, entries: lines, size: existsSync(j) ? statSync(j).size : 0, meta: JSON.parse(readFileSync(meta, 'utf8')) };
}
async function contractsPresent(d) {
  const addrs = [d.escrow?.address, d.tokens?.USDT_BEP20?.address, d.tokens?.USDC_BEP20?.address].filter(Boolean);
  if (addrs.length < 3) return false;
  for (const a of addrs) {
    const code = await rpc('eth_getCode', [a, 'latest']);
    if (!code || code === '0x') return false;
  }
  return true;
}
async function deployContracts() {
  out.info('Déploiement des jetons de TEST (tUSDT, tUSDC BEP20 — sans valeur réelle) et du séquestre KolisEscrowBSC…');
  const code = await tsxScript(join(CONTRACTS_DIR, 'scripts', 'deploy-local.ts'), [], { cwd: CONTRACTS_DIR, env: { LOCAL_RPC_URL: URLS.chain }, logFile: join(DIRS.logs, 'deploy.log') });
  if (code !== 0) fail(`déploiement des contrats de test échoué (voir ${rel(join(DIRS.logs, 'deploy.log'))}).`);
  // Les adresses de déploiement sont déterministes : sur une chaîne recréée, le nouveau
  // séquestre peut avoir la MÊME adresse que l'ancien. Le curseur d'indexation (donnée
  // technique, pas une donnée métier) repart donc du bloc de déploiement.
  const { db } = dataPaths();
  if (existsSync(db)) {
    const deployBlock = JSON.parse(readFileSync(DEPLOYED_FILE, 'utf8')).escrow?.deployBlock ?? 0;
    const d = await openDb(db, false);
    try {
      const r = d
        .prepare("UPDATE indexer_cursors SET last_block = ?, updated_at = ?, last_error = ? WHERE network_id = 'local'")
        .run(Math.max(0, deployBlock - 1), new Date().toISOString(), `Contrats de test redéployés : indexation reprise au bloc ${deployBlock}.`);
      if (r.changes) out.info(`Indexation de la chaîne locale recalée sur le bloc de déploiement (${deployBlock}).`);
    } catch {
      /* base sans table d'indexation (avant migration) : rien à recaler */
    } finally {
      d.close();
    }
  }
}
function archive(file, label) {
  const dir = join(DIRS.archives, `${stamp()}-${label}`);
  mkdirSync(dir, { recursive: true });
  const target = join(dir, file.split(/[\\/]/).pop());
  renameSync(file, target);
  return target;
}
/** Vérifie que les contrats de test sont sur la chaîne ; ne redéploie JAMAIS en silence. */
async function ensureDeployment() {
  const journal = journalInfo();
  if (existsSync(DEPLOYED_FILE)) {
    const d = JSON.parse(readFileSync(DEPLOYED_FILE, 'utf8'));
    if (await contractsPresent(d)) {
      out.ok(`Contrats de test présents (séquestre ${d.escrow.address}) — aucun redéploiement.`);
      return;
    }
    out.warn('Les contrats décrits dans config/networks/local.deployed.json sont ABSENTS de la chaîne locale.');
    out.info('Cause habituelle : ils avaient été déployés sur l\'ancienne chaîne en mémoire (avant la chaîne persistante), perdue à son arrêt.');
    out.info('La base KOLIS (comptes, annonces, commandes…) n\'est PAS touchée. Les commandes déjà payées sur l\'ancienne chaîne');
    out.info('restent dans l\'historique mais ne pourront plus être réglées en chaîne.');
    const okReset = await confirmWord('REINITIALISER', `  Déployer de nouveaux contrats de test sur la chaîne persistante ? L'ancien fichier sera archivé dans ${rel(DIRS.archives)}.`);
    if (!okReset) fail('démarrage interrompu : aucun contrat redéployé. Restaurez une sauvegarde (RESTORE-KOLIS) ou relancez START-KOLIS et confirmez.');
    out.ok(`Ancien fichier archivé : ${rel(archive(DEPLOYED_FILE, 'ancienne-chaine'))}`);
    await deployContracts();
    return;
  }
  if (journal.exists && journal.entries > 1) {
    out.warn('La chaîne locale contient déjà un historique, mais config/networks/local.deployed.json est absent.');
    out.info('Si ce fichier a été supprimé par erreur, restaurez-le depuis une sauvegarde (RESTORE-KOLIS) plutôt que de redéployer.');
    const okDeploy = await confirmWord('DEPLOYER', '  Déployer un nouveau jeu de contrats de test sur cette chaîne ?');
    if (!okDeploy) fail('démarrage interrompu : aucun contrat déployé.');
  } else {
    out.info('Premier démarrage : déploiement initial des contrats de test.');
  }
  await deployContracts();
}

// ------------------------------------------------------------------ navigateur
function openUrl(url) {
  try {
    if (IS_WIN) spawn('rundll32', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    else if (process.platform === 'darwin') spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  } catch {
    /* navigateur non disponible : les adresses sont affichées */
  }
}

// ================================================================== COMMANDES

async function cmdStart() {
  out.title('KOLIS — démarrage de l\'environnement local');
  if (!nodeVersionOk()) fail(`Node.js ${process.versions.node} détecté : la version ${MIN_NODE.join('.')} ou supérieure est requise.`);
  if (!existsSync(join(ROOT, 'node_modules')) || !existsSync(VITE)) fail('dépendances absentes : lancez d\'abord INSTALL-KOLIS (windows\\INSTALL-KOLIS.cmd).');
  const broken = brokenDeps(checkNativeDeps());
  if (broken.length) {
    for (const [k, v] of broken) out.err(`${k} : ${v.detail}`);
    fail('dépendances incomplètes pour ce PC : KOLIS-BF et l\'ADMIN ne pourraient pas démarrer. Lancez windows\\INSTALL-KOLIS.cmd (réparation automatique, aucune donnée touchée).');
  }
  ensureDirs();
  ensureEnvFile({ quiet: true });
  if (!existsSync(join(CONTRACTS_DIR, 'artifacts', 'KolisEscrowBSC.json'))) {
    out.info('Compilation des contrats…');
    if ((await tsxScript(join(CONTRACTS_DIR, 'scripts', 'compile.ts'), [], { cwd: CONTRACTS_DIR, logFile: join(DIRS.logs, 'install.log') })) !== 0) fail('compilation des contrats échouée.');
  }
  const procs = await listNodeProcesses();
  const state = readState();
  let started = 0;
  const launched = []; // services lancés par CE démarrage : arrêtés si le démarrage échoue
  try {
    await startAll();
  } catch (e) {
    for (const { svc, pid } of launched.reverse()) {
      if (await killTree(pid)) out.info(`${svc.label} arrêté (démarrage interrompu).`);
      delete state[svc.id];
    }
    writeState(state);
    throw e;
  }

  async function startAll() {
  for (const svc of SERVICES) {
    out.step(svc.label);
    const running = await kolisProcesses(svc, procs);
    if (running.length > 1) out.warn(`${running.length} instances détectées (PID ${running.map((p) => p.pid).join(', ')}) : lancez STOP-KOLIS puis START-KOLIS.`);
    if (running.length) {
      const h = await waitHealthy({ ...svc, timeoutMs: Math.min(svc.timeoutMs, 30_000) }, null);
      if (h.ok) {
        out.ok(`déjà démarré (PID ${running[0].pid}) — ${h.detail}`);
        state[svc.id] = { pid: running[0].pid, port: svc.port, startedAt: state[svc.id]?.startedAt ?? null };
        writeState(state);
        if (svc.id === 'chain') await ensureDeployment();
        continue;
      }
      fail(`${svc.label} est lancé (PID ${running[0].pid}) mais ne répond pas (${h.detail}). Lancez STOP-KOLIS puis START-KOLIS ; journal : ${rel(logFileOf(svc))}`);
    }
    if (await portInUse(svc.port)) {
      const owner = await portOwner(svc.port);
      fail(`le port ${svc.port} est déjà utilisé par un autre programme${owner ? ` (${owner})` : ''}. Fermez-le, puis relancez START-KOLIS.`);
    }
    const child = startService(svc);
    launched.push({ svc, pid: child.pid });
    state[svc.id] = { pid: child.pid, port: svc.port, startedAt: new Date().toISOString() };
    writeState(state);
    out.info(`lancé (PID ${child.pid}) — attente de la disponibilité…`);
    const h = await waitHealthy(svc, child);
    if (!h.ok) {
      out.err(`${svc.label} : ${h.detail}`);
      console.log(c('90', tail(logFileOf(svc)).replace(/^/gm, '    │ ')));
      fail(`démarrage interrompu. Journal complet : ${rel(logFileOf(svc))}`);
    }
    out.ok(`opérationnel — ${h.detail}`);
    started++;
    if (svc.id === 'chain') await ensureDeployment();
  }
  }

  // Vérification finale : les quatre services doivent encore répondre quelques secondes
  // après le démarrage (un service qui s'arrête juste après son lancement est détecté).
  out.step('Vérification finale des quatre services');
  await sleep(started ? 3000 : 0);
  const finalProcs = await listNodeProcesses();
  const failed = [];
  for (const svc of SERVICES) {
    const h = await healthOf(svc);
    const alive = finalProcs ? (await kolisProcesses(svc, finalProcs)).length > 0 : true;
    if (h.ok && alive) out.ok(`${svc.label} — ${h.detail}`);
    else {
      out.err(`${svc.label} — ${alive ? h.detail : 'processus arrêté'}`);
      console.log(c('90', tail(logFileOf(svc)).replace(/^/gm, '    │ ')));
      failed.push(svc);
    }
  }
  if (failed.length) fail(`${failed.map((s) => s.label).join(', ')} ne répond pas. Le navigateur n'est pas ouvert. Lancez windows\\DIAGNOSTIC-KOLIS.cmd et lisez ${failed.map((s) => rel(logFileOf(s))).join(', ')}.`);

  const db = await dbSummary();
  out.title('KOLIS est prêt');
  console.log(`  KOLIS-BF ..................... ${c('1', URLS.web)}`);
  console.log(`  KOLIS SUPERVISION ADMIN ...... ${c('1', URLS.admin)}`);
  console.log(`  API .......................... ${URLS.api}`);
  console.log(`  Blockchain locale de TEST .... ${URLS.chain} (chainId 31337, jetons « TEST — sans valeur réelle »)`);
  console.log(`  Journaux ..................... ${join(LOCAL, 'logs')}`);
  if (db.exists && !db.owner) out.warn('Aucun compte propriétaire : lancez windows\\CREATE-OWNER-KOLIS.cmd pour le créer.');
  if (started === 0) out.info('Tous les services étaient déjà démarrés.');
  if (!flags.has('--no-browser')) {
    openUrl(URLS.web);
    openUrl(URLS.admin);
  }
  console.log(`\n  Pour arrêter : windows\\STOP-KOLIS.cmd (vos données sont conservées).`);
}

async function cmdStop({ backup = !flags.has('--no-backup') } = {}) {
  out.title('KOLIS — arrêt des services');
  const procs = await listNodeProcesses();
  const state = readState();
  let stopped = 0;
  for (const svc of [...SERVICES].reverse()) {
    const targets = await kolisProcesses(svc, procs);
    // PID enregistré au démarrage : arrêté seulement si sa ligne de commande est bien celle de KOLIS.
    const known = state[svc.id]?.pid;
    if (known && pidAlive(known) && !targets.some((p) => p.pid === known)) out.warn(`${svc.label} : PID ${known} enregistré mais ce n'est plus un processus KOLIS — ignoré.`);
    if (!targets.length) {
      out.info(`${svc.label} : non démarré.`);
    }
    for (const p of targets) {
      const done = await killTree(p.pid);
      if (done) {
        out.ok(`${svc.label} arrêté (PID ${p.pid}).`);
        stopped++;
      } else out.err(`${svc.label} : le PID ${p.pid} ne s'est pas arrêté.`);
    }
    // Le PID enregistré n'est oublié que si le processus est arrêté, ou s'il est établi
    // (liste complète des processus) qu'il n'appartient plus à KOLIS.
    const unidentified = known && pidAlive(known) && !targets.some((p) => p.pid === known);
    if (procs || !unidentified) delete state[svc.id];
    for (let i = 0; i < 30 && (await portInUse(svc.port)); i++) await sleep(200);
    if (targets.length && (await portInUse(svc.port))) out.warn(`le port ${svc.port} est encore occupé.`);
  }
  writeState(state);
  if (backup && stopped > 0 && existsSync(dataPaths().db)) {
    out.step('Sauvegarde automatique après l\'arrêt');
    await cmdBackup({ label: 'auto-arret', quiet: true });
  }
  out.ok(stopped ? 'Services KOLIS arrêtés. Vos données sont conservées.' : 'Aucun service KOLIS n\'était démarré.');
}

async function cmdStatus() {
  out.title('KOLIS — état de l\'environnement local');
  const procs = await listNodeProcesses();
  let problems = 0;
  for (const svc of SERVICES) {
    const p = await kolisProcesses(svc, procs);
    const h = await healthOf(svc);
    const portUsed = await portInUse(svc.port);
    let line;
    if (p.length && h.ok) line = `${c('32', 'EN MARCHE')}  PID ${p.map((x) => x.pid).join(',')} — ${h.detail}`;
    else if (p.length) {
      line = `${c('33', 'NE RÉPOND PAS')}  PID ${p[0].pid} — ${h.detail}`;
      problems++;
    } else if (portUsed) {
      line = `${c('31', 'PORT OCCUPÉ PAR UN AUTRE PROGRAMME')} ${(await portOwner(svc.port)) ?? ''}`;
      problems++;
    } else line = c('90', 'ARRÊTÉ');
    console.log(`  ${svc.label.padEnd(48, '.')} ${line}`);
    console.log(c('90', `      ${svc.url}  (port ${svc.port})`));
  }

  out.step('Base de données');
  const db = await dbSummary();
  if (!db.exists) out.warn(`absente (${db.path}) — elle sera créée par INSTALL-KOLIS ou au premier démarrage.`);
  else if (db.error) {
    out.err(`illisible : ${db.error}`);
    problems++;
  } else {
    out.info(`${db.path} — ${fmtSize(db.size)} — intégrité : ${db.integrity === 'ok' ? c('32', 'ok') : c('31', db.integrity)} — ${db.migrations} migration(s)`);
    out.info(Object.entries(db.counts).map(([k, v]) => `${v ?? '?'} ${k}`).join(' · '));
    out.info(db.owner ? `Propriétaire : ${db.owner}` : c('33', 'Aucun propriétaire (CREATE-OWNER-KOLIS)'));
  }
  const { secrets, storage } = dataPaths();
  out.info(`Clés de chiffrement de développement : ${existsSync(secrets) ? 'présentes (conservées)' : readApiEnv().DATA_ENCRYPTION_KEY ? 'définies dans apps/api/.env' : 'pas encore générées'}`);
  out.info(`Fichiers privés (KYC, pièces jointes) : ${existsSync(storage) ? storage : 'aucun pour l\'instant'}`);

  out.step('Blockchain locale');
  const j = journalInfo();
  if (!j.exists) out.info('pas encore créée (premier START-KOLIS).');
  else out.info(`journal : ${j.entries} opération(s), ${fmtSize(j.size)} — genèse ${j.meta.initialDate}`);
  if (existsSync(DEPLOYED_FILE)) {
    const d = JSON.parse(readFileSync(DEPLOYED_FILE, 'utf8'));
    out.info(`séquestre ${d.escrow?.address} · tUSDT ${d.tokens?.USDT_BEP20?.address} · tUSDC ${d.tokens?.USDC_BEP20?.address}`);
  } else out.info('contrats de test : pas encore déployés.');

  out.step('Sauvegardes');
  const b = listBackups();
  if (!b.length) out.info(`aucune (BACKUP-KOLIS) — dossier ${DIRS.backups}`);
  else {
    const mb = (dirSize(DIRS.backups) / 1_048_576).toFixed(1);
    out.info(`dernière : ${b[0].name} (${b[0].date}) — ${b.length} sauvegarde(s), ${mb} Mo, dans ${DIRS.backups}`);
    out.info('Aucune sauvegarde n\'est supprimée automatiquement : supprimez vous-même les plus anciennes si la place manque.');
  }

  out.step('Erreurs récentes dans les journaux');
  let any = false;
  for (const svc of SERVICES) {
    const lines = tail(logFileOf(svc), 200)
      .split(/\r?\n/)
      .filter((l) => /(error|erreur|✖|EADDRINUSE|ECONNREFUSED|exception)/i.test(l) && !/decimalsCheck/.test(l))
      .slice(-3);
    if (lines.length) {
      any = true;
      console.log(`  ${svc.id} (${rel(logFileOf(svc))}) :`);
      for (const l of lines) console.log(c('33', `    ${l.slice(0, 220)}`));
    }
  }
  if (!any) out.ok('aucune erreur dans les 200 dernières lignes.');
  console.log('');
  if (problems) process.exitCode = 2;
}

// ------------------------------------------------------------------ installation
function ensureEnvFile({ quiet = false } = {}) {
  if (!existsSync(ENV_FILE)) {
    let text = readFileSync(ENV_EXAMPLE, 'utf8');
    text = text.replace(/^KOLIS_NETWORKS=.*$/m, 'KOLIS_NETWORKS=local').replace(/^DEV_EXPOSE_CODES=.*$/m, 'DEV_EXPOSE_CODES=true');
    text =
      '# Généré par INSTALL-KOLIS à partir de .env.example (environnement LOCAL de test).\n' +
      '# Les clés de chiffrement vides sont générées UNE fois dans apps/api/data/.dev-secrets.json et conservées.\n' +
      text;
    writeFileSync(ENV_FILE, text);
    if (!quiet) out.ok('apps/api/.env créé (réseau « local », codes de vérification affichés en développement).');
    return;
  }
  const env = readApiEnv();
  if (!env.KOLIS_NETWORKS || !env.KOLIS_NETWORKS.trim()) {
    const text = readFileSync(ENV_FILE, 'utf8');
    const next = /^KOLIS_NETWORKS=.*$/m.test(text) ? text.replace(/^KOLIS_NETWORKS=.*$/m, 'KOLIS_NETWORKS=local') : `${text.trimEnd()}\nKOLIS_NETWORKS=local\n`;
    writeFileSync(ENV_FILE, next);
    if (!quiet) out.ok('apps/api/.env : KOLIS_NETWORKS était vide → « local » (seule valeur modifiée).');
  } else if (!env.KOLIS_NETWORKS.split(',').map((s) => s.trim()).includes('local')) {
    out.warn(`apps/api/.env : KOLIS_NETWORKS=${env.KOLIS_NETWORKS} (sans « local ») — non modifié ; la blockchain locale ne sera pas utilisée par l'API.`);
  } else if (!quiet) out.ok('apps/api/.env existant conservé (aucune clé modifiée).');
  for (const [k, v] of [
    ['PORT', String(PORTS.api)],
    ['WEB_ORIGIN', URLS.web],
    ['ADMIN_ORIGIN', URLS.admin]
  ]) {
    if (env[k] && env[k] !== v) out.warn(`apps/api/.env : ${k}=${env[k]} diffère de la valeur attendue par les scripts (${v}).`);
  }
}

async function cmdInstall() {
  out.title('KOLIS — installation locale (idempotente : aucune donnée n\'est effacée)');
  const problems = [];
  ensureDirs();
  const logFile = join(DIRS.logs, 'install.log');

  out.step('1. Prérequis');
  if (!nodeVersionOk()) fail(`Node.js ${process.versions.node} : la version ${MIN_NODE.join('.')} ou supérieure est requise (base SQLite intégrée de Node). Installez Node.js 22 LTS ou 24 LTS depuis https://nodejs.org puis relancez.`);
  out.ok(`Node.js ${process.versions.node} (${process.arch})`);
  const npmPath = npmCli();
  out.ok(`npm : ${npmPath ? 'trouvé' : 'via le PATH'}`);
  out.info(`Projet : ${ROOT}${ROOT.includes(' ') ? ' (chemin avec espaces : pris en charge)' : ''}`);

  out.step('2. Ports');
  const procs = await listNodeProcesses();
  for (const svc of SERVICES) {
    const mine = (await kolisProcesses(svc, procs)).length > 0;
    if (mine) out.ok(`${svc.port} utilisé par KOLIS (${svc.id}, déjà démarré)`);
    else if (await portInUse(svc.port)) {
      const o = await portOwner(svc.port);
      out.warn(`${svc.port} occupé par un autre programme${o ? ` (${o})` : ''} : à libérer avant START-KOLIS`);
      problems.push(`port ${svc.port} occupé`);
    } else out.ok(`${svc.port} libre`);
  }

  out.step('3. Dépendances (npm)');
  const lock = join(ROOT, 'package-lock.json');
  const installed = join(ROOT, 'node_modules', '.package-lock.json');
  if (!existsSync(installed)) {
    out.info('Installation des dépendances (npm ci) — quelques minutes la première fois…');
    if ((await npm(['ci', '--no-audit', '--no-fund'], { logFile })) !== 0) fail(`npm ci a échoué (journal : ${rel(logFile)}).`);
    out.ok('dépendances installées');
  } else if (statSync(lock).mtimeMs > statSync(installed).mtimeMs || flags.has('--deps')) {
    out.info('package-lock.json a changé : mise à jour des dépendances (npm install)…');
    if ((await npm(['install', '--no-audit', '--no-fund'], { logFile })) !== 0) fail(`npm install a échoué (journal : ${rel(logFile)}).`);
    out.ok('dépendances à jour');
  } else out.ok('déjà installées et à jour');
  let broken = brokenDeps(checkNativeDeps());
  if (broken.length) {
    for (const [k, v] of broken) out.warn(`${k} inutilisable : ${v.detail}`);
    out.info('Réparation des dépendances pour cette machine (npm install ; aucune donnée touchée)…');
    if ((await npm(['install', '--no-audit', '--no-fund'], { logFile })) !== 0) fail(`npm install a échoué (journal : ${rel(logFile)}).`);
    broken = brokenDeps(checkNativeDeps());
    if (broken.length) fail(`dépendances toujours inutilisables sur ce PC (${process.platform} ${process.arch}) : ${broken.map(([k, v]) => `${k} — ${v.detail}`).join(' ; ')}. Journal : ${rel(logFile)}`);
  }
  out.ok('modules natifs chargés (Vite, esbuild, lightningcss, Tailwind, Hardhat)');

  out.step('4. Configuration locale');
  ensureEnvFile();
  const { db, dataDir, storage, secrets } = dataPaths();
  for (const d of [dataDir, storage, join(API_DIR, 'backups')]) mkdirSync(d, { recursive: true });
  out.ok(`dossiers de données : ${rel(dataDir)}, ${rel(storage)} ; environnement local : ${rel(LOCAL)}`);
  if (existsSync(secrets)) out.ok('clés de chiffrement de développement existantes conservées (jamais régénérées).');

  out.step('5. Contrats (compilation Solidity, solc-js)');
  if ((await tsxScript(join(CONTRACTS_DIR, 'scripts', 'compile.ts'), [], { cwd: CONTRACTS_DIR, logFile })) !== 0) {
    problems.push('compilation des contrats');
    out.err('compilation échouée');
  } else out.ok('contrats compilés');

  out.step('6. Base de données (migrations)');
  const existed = existsSync(db);
  if ((await tsxScript(join(API_DIR, 'scripts', 'migrate.ts'), [], { cwd: API_DIR, logFile })) !== 0) {
    problems.push('migrations');
    out.err('migrations échouées');
  } else out.ok(existed ? 'base existante conservée et mise à jour' : 'base créée');

  if (!flags.has('--quick')) {
    out.step('7. Vérification de la compilation TypeScript');
    if ((await npm(['run', 'typecheck'], { logFile, silent: true })) !== 0) {
      problems.push('vérification TypeScript');
      out.err(`erreurs TypeScript (journal : ${rel(logFile)})`);
    } else out.ok('aucune erreur (6 projets)');
  }

  if (IS_WIN && !flags.has('--no-shortcut')) {
    out.step('8. Raccourcis sur le bureau');
    const ps1 = join(ROOT, 'windows', 'create-shortcuts.ps1');
    const code = await runCmd('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ps1, '-Root', ROOT], { logFile });
    if (code !== 0) {
      problems.push('raccourcis du bureau');
      out.warn('raccourcis non créés (voir le journal) — les scripts restent utilisables depuis le dossier windows\\.');
    }
  }

  out.step('9. Compte propriétaire (Super Admin)');
  const summary = await dbSummary();
  if (summary.owner) out.ok(`propriétaire existant : ${summary.owner}`);
  else if (await yesNo('  Aucun propriétaire. Le créer maintenant avec VOS identifiants ?', true)) {
    try {
      await cmdCreateOwner();
    } catch (e) {
      problems.push('compte propriétaire non créé');
      out.warn(`${e.message} Vous pourrez le créer avec windows\\CREATE-OWNER-KOLIS.cmd.`);
    }
  } else out.info('à faire plus tard : windows\\CREATE-OWNER-KOLIS.cmd');

  out.step('10. Tests de bout en bout (optionnel)');
  if (await playwrightAvailable()) out.ok('Playwright et Chromium disponibles.');
  else if (flags.has('--e2e') || (await yesNo('  Installer Playwright + Chromium (≈ 150 Mo) pour les tests e2e dans un vrai navigateur ?', false))) {
    await installPlaywright(logFile) ? out.ok('Playwright installé') : problems.push('installation de Playwright');
  } else out.info('non installé : TEST-KOLIS signalera les tests e2e comme « non exécutés ».');

  out.title(problems.length ? 'Installation terminée AVEC des problèmes' : 'Installation terminée');
  for (const p of problems) out.warn(p);
  console.log(`  Journal : ${logFile}`);
  console.log('  Étape suivante : windows\\START-KOLIS.cmd');
  if (problems.length) process.exitCode = 1;
}

// ------------------------------------------------------------------ Playwright (tests e2e)
const PW_NODE_PATH = join(DIRS.tools, 'node_modules');
async function playwrightAvailable() {
  const code = await runCmd(process.execPath, ['-e', "require('playwright')"], { env: { NODE_PATH: [PW_NODE_PATH, process.env.NODE_PATH].filter(Boolean).join(IS_WIN ? ';' : ':') }, silent: true });
  return code === 0;
}
async function installPlaywright(logFile) {
  mkdirSync(DIRS.tools, { recursive: true });
  if (!existsSync(join(DIRS.tools, 'package.json'))) writeFileSync(join(DIRS.tools, 'package.json'), JSON.stringify({ name: 'kolis-local-tools', private: true }, null, 2));
  if ((await npm(['install', '--prefix', DIRS.tools, '--no-audit', '--no-fund', 'playwright@1'], { logFile })) !== 0) return false;
  const cli = join(DIRS.tools, 'node_modules', 'playwright', 'cli.js');
  return (await runCmd(process.execPath, [cli, 'install', 'chromium'], { logFile })) === 0;
}

// ------------------------------------------------------------------ tests
async function cmdTest() {
  const reportDir = join(DIRS.reports, `tests-${stamp()}`);
  mkdirSync(reportDir, { recursive: true });
  out.title(`KOLIS — tests (rapport : ${reportDir})`);
  const nodePath = [PW_NODE_PATH, process.env.NODE_PATH].filter(Boolean).join(IS_WIN ? ';' : ':');
  const all = [
    { id: 'typecheck', label: 'Vérification TypeScript (6 projets)', run: (o) => npm(['run', 'typecheck'], o) },
    { id: 'scripts-locaux', label: 'Gestionnaire local (processus KOLIS, diagnostic, Windows et Linux)', run: (o) => runCmd(process.execPath, ['--test', join(ROOT, 'scripts', 'local', 'process-match.test.mjs'), join(ROOT, 'scripts', 'local', 'diagnostics.test.mjs')], o) },
    { id: 'contrats', label: 'Smart contracts (Hardhat, EVM locale)', run: (o) => npm(['run', 'test', '-w', '@kolis/contracts'], o) },
    { id: 'api', label: 'API et intégration (SQLite + chaîne Hardhat locale)', run: (o) => npm(['run', 'test', '-w', '@kolis/api'], o) },
    {
      id: 'e2e',
      label: 'Bout en bout dans un vrai navigateur (2 applications)',
      needs: playwrightAvailable,
      skipReason: 'Playwright absent — lancez « windows\\INSTALL-KOLIS.cmd --e2e »',
      run: (o) => runCmd(process.execPath, [join(ROOT, 'scripts', 'e2e.mjs')], { ...o, env: { NODE_PATH: nodePath } })
    },
    { id: 'build', label: 'Builds de production (KOLIS-BF, ADMIN)', run: (o) => npm(['run', 'build'], o) },
    { id: 'audit-prod', label: 'Contrôle de sécurité des dépendances livrées (npm audit --omit=dev)', run: (o) => npm(['audit', '--omit=dev'], o) },
    { id: 'audit-dev', label: 'Contrôle des outils de développement (npm audit, informatif)', informative: true, run: (o) => npm(['audit'], o) }
  ];
  const wanted = positional.length ? all.filter((t) => positional.includes(t.id)) : all;
  if (!wanted.length) fail(`tests inconnus : ${positional.join(', ')}. Disponibles : ${all.map((t) => t.id).join(', ')}`);
  const results = [];
  for (const t of wanted) {
    out.step(t.label);
    const logFile = join(reportDir, `${t.id}.log`);
    if (t.needs && !(await t.needs())) {
      out.warn(`NON EXÉCUTÉ — ${t.skipReason}`);
      results.push({ ...t, status: 'NON EXÉCUTÉ', seconds: 0, note: t.skipReason });
      continue;
    }
    const t0 = Date.now();
    const code = await t.run({ logFile, silent: !flags.has('--verbose') });
    const seconds = Math.round((Date.now() - t0) / 1000);
    const log = existsSync(logFile) ? readFileSync(logFile, 'utf8') : '';
    const note = summarizeTestLog(t.id, log);
    const status = code === 0 ? 'RÉUSSI' : t.informative ? 'ALERTES (informatif)' : 'ÉCHEC';
    (code === 0 ? out.ok : t.informative ? out.warn : out.err)(`${status} en ${seconds} s${note ? ` — ${note}` : ''}`);
    results.push({ ...t, status, seconds, note });
  }
  const failed = results.filter((r) => r.status === 'ÉCHEC');
  const md = [
    `# Rapport de tests KOLIS — ${new Date().toLocaleString('fr-FR')}`,
    '',
    `Machine : ${process.platform} ${process.arch}, Node.js ${process.versions.node}. Projet : \`${ROOT}\`.`,
    'Aucun fonds réel : chaîne locale et jetons « TEST — sans valeur réelle » uniquement.',
    '',
    '| Test | Statut | Durée | Détail | Journal |',
    '|---|---|---|---|---|',
    ...results.map((r) => `| ${r.label} | ${r.status} | ${r.seconds} s | ${r.note ?? ''} | \`${r.id}.log\` |`),
    '',
    failed.length ? `**${failed.length} échec(s).**` : '**Aucun échec.**'
  ].join('\n');
  writeFileSync(join(reportDir, 'RAPPORT.md'), md + '\n');
  writeFileSync(join(reportDir, 'rapport.json'), JSON.stringify(results.map(({ run, needs, ...r }) => r), null, 2));
  out.title(failed.length ? `${failed.length} échec(s)` : 'Tous les tests exécutés ont réussi');
  console.log(`  Rapport : ${join(reportDir, 'RAPPORT.md')}`);
  if (failed.length) process.exitCode = 1;
}
function summarizeTestLog(id, log) {
  const m = (re) => log.match(re);
  if (id === 'contrats' || id === 'api' || id === 'scripts-locaux') {
    const tests = [...log.matchAll(/^# tests (\d+)/gm)].pop();
    const pass = [...log.matchAll(/^# pass (\d+)/gm)].pop();
    const failN = [...log.matchAll(/^# fail (\d+)/gm)].pop();
    return tests ? `${pass?.[1]}/${tests[1]} réussis${failN && failN[1] !== '0' ? `, ${failN[1]} échec(s)` : ''}` : '';
  }
  if (id === 'e2e') return m(/(\d+) étapes réussies/) ? `${m(/(\d+) étapes réussies/)[1]} étapes réussies` : '';
  if (id.startsWith('audit')) return m(/found 0 vulnerabilities/) ? '0 vulnérabilité' : (m(/(\d+ vulnerabilities \([^)]*\))/)?.[1] ?? '');
  return '';
}

// ------------------------------------------------------------------ sauvegardes
function sha256(file) {
  return new Promise((r, j) => {
    const h = createHash('sha256');
    createReadStream(file)
      .on('data', (d) => h.update(d))
      .on('end', () => r(h.digest('hex')))
      .on('error', j);
  });
}
function walk(dir, base = dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? walk(p, base) : [relative(base, p)];
  });
}
function dirSize(dir) {
  let total = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) total += dirSize(p);
    else if (e.isFile()) total += statSync(p).size;
  }
  return total;
}

function listBackups() {
  if (!existsSync(DIRS.backups)) return [];
  return readdirSync(DIRS.backups, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(DIRS.backups, e.name, 'manifest.json')))
    .map((e) => {
      const m = JSON.parse(readFileSync(join(DIRS.backups, e.name, 'manifest.json'), 'utf8'));
      return { name: e.name, dir: join(DIRS.backups, e.name), date: new Date(m.createdAt).toLocaleString('fr-FR'), manifest: m };
    })
    .sort((a, b) => (a.manifest.createdAt < b.manifest.createdAt ? 1 : -1));
}

/**
 * Sauvegarde cohérente : base d'abord (VACUUM INTO, à chaud), puis journal de la chaîne
 * (ajout seul : il contient tout ce que la base référence), fichiers privés, clés,
 * configuration et déploiement. Les sauvegardes restent dans kolis-local/ (ignoré par Git).
 */
async function cmdBackup({ label = opt('label'), quiet = false } = {}) {
  if (!quiet) out.title('KOLIS — sauvegarde');
  ensureDirs();
  const { db, dataDir, storage } = dataPaths();
  const name = `kolis-${stamp()}${label ? `-${String(label).replace(/[^a-z0-9-]/gi, '')}` : ''}`;
  const tmp = join(DIRS.backups, `${name}.partiel`);
  mkdirSync(tmp, { recursive: true });
  const files = {};
  // 1. Base (copie cohérente même pendant le fonctionnement de l'API).
  if (existsSync(db)) {
    mkdirSync(join(tmp, 'database'), { recursive: true });
    const d = await openDb(db, false);
    d.exec(`VACUUM INTO '${join(tmp, 'database', 'kolis.db').replace(/'/g, "''")}'`);
    d.close();
  }
  // 2. Autres fichiers du dossier de données (clés de développement…), sans la base.
  if (existsSync(dataDir)) {
    for (const f of walk(dataDir)) {
      if (/^kolis\.db(-wal|-shm)?$/.test(f) || f === relative(dataDir, db) || f.startsWith(relative(dataDir, db))) continue;
      mkdirSync(dirname(join(tmp, 'data', f)), { recursive: true });
      copyFileSync(join(dataDir, f), join(tmp, 'data', f));
    }
  }
  // 3. Chaîne locale (après la base) et déploiement.
  if (existsSync(join(DIRS.chain, 'meta.json'))) {
    mkdirSync(join(tmp, 'chain'), { recursive: true });
    for (const f of ['meta.json', 'journal.jsonl']) if (existsSync(join(DIRS.chain, f))) copyFileSync(join(DIRS.chain, f), join(tmp, 'chain', f));
  }
  if (existsSync(DEPLOYED_FILE)) {
    mkdirSync(join(tmp, 'config'), { recursive: true });
    copyFileSync(DEPLOYED_FILE, join(tmp, 'config', 'local.deployed.json'));
  }
  // 4. Fichiers privés chiffrés (KYC, pièces jointes, preuves) et photos.
  if (existsSync(storage)) cpSync(storage, join(tmp, 'storage'), { recursive: true });
  // 5. Configuration de l'API (contient des secrets locaux : la sauvegarde reste locale).
  if (existsSync(ENV_FILE)) {
    mkdirSync(join(tmp, 'config'), { recursive: true });
    copyFileSync(ENV_FILE, join(tmp, 'config', 'api.env'));
  }
  for (const f of walk(tmp)) {
    files[f.split(sep).join('/')] = { size: statSync(join(tmp, f)).size, sha256: await sha256(join(tmp, f)) };
  }
  const j = journalInfo();
  const summary = await dbSummary();
  const manifest = {
    _avertissement: 'Sauvegarde LOCALE de KOLIS : contient les clés de chiffrement de développement et apps/api/.env. Ne jamais la publier ni la commiter.',
    createdAt: new Date().toISOString(),
    label: label ?? null,
    project: ROOT,
    node: process.versions.node,
    chain: j.exists ? { entries: j.entries, initialDate: j.meta.initialDate } : null,
    database: summary.exists && !summary.error ? summary.counts : null,
    files
  };
  writeFileSync(join(tmp, 'manifest.json'), JSON.stringify(manifest, null, 2));
  renameSync(tmp, join(DIRS.backups, name));
  const total = Object.values(files).reduce((a, f) => a + f.size, 0);
  out.ok(`Sauvegarde ${name} — ${Object.keys(files).length} fichier(s), ${fmtSize(total)} — ${join(DIRS.backups, name)}`);
  return name;
}

async function cmdRestore() {
  out.title('KOLIS — restauration d\'une sauvegarde');
  const backups = listBackups();
  if (!backups.length) fail(`aucune sauvegarde dans ${DIRS.backups}.`);
  let chosen = opt('backup') ? backups.find((b) => b.name === opt('backup')) : null;
  if (!chosen) {
    backups.slice(0, 20).forEach((b, i) => {
      const m = b.manifest;
      console.log(`  ${String(i + 1).padStart(2)}. ${b.name}  (${b.date})  ${m.database ? `${m.database.utilisateurs} utilisateur(s), ${m.database.commandes} commande(s)` : ''}${m.chain ? `, ${m.chain.entries} opération(s) de chaîne` : ''}`);
    });
    const n = Number(await ask('\n  Numéro de la sauvegarde à restaurer (Entrée = annuler) : '));
    chosen = backups[n - 1];
    if (!chosen) fail('restauration annulée.');
  }
  out.step(`Vérification de l'intégrité de ${chosen.name}`);
  for (const [f, meta] of Object.entries(chosen.manifest.files)) {
    const p = join(chosen.dir, ...f.split('/'));
    if (!existsSync(p) || (await sha256(p)) !== meta.sha256) fail(`sauvegarde altérée : ${f}. Restauration refusée.`);
  }
  out.ok(`${Object.keys(chosen.manifest.files).length} fichier(s) vérifiés (SHA-256).`);
  console.log(`\n  ${c('1;33', 'ATTENTION')} : la base, les fichiers privés, les clés de développement, apps/api/.env et l'état de la`);
  console.log('  blockchain locale vont être REMPLACÉS par ceux de cette sauvegarde. L\'état actuel est d\'abord sauvegardé');
  console.log(`  (« avant-restauration ») puis déplacé dans ${DIRS.archives} : rien n'est supprimé.`);
  if (!(await confirmWord('RESTAURER', ''))) fail('restauration annulée : aucune donnée modifiée.');

  await cmdStop({ backup: false });
  out.step('Sauvegarde de l\'état actuel');
  await cmdBackup({ label: 'avant-restauration', quiet: true });

  const { db, dataDir, storage } = dataPaths();
  const arch = join(DIRS.archives, `${stamp()}-remplace-par-restauration`);
  mkdirSync(arch, { recursive: true });
  const moveAside = (p, name) => existsSync(p) && renameSync(p, join(arch, name));
  // Base : le fichier ET ses journaux WAL/SHM (un WAL ancien corromprait la base restaurée).
  for (const suffix of ['', '-wal', '-shm']) moveAside(`${db}${suffix}`, `kolis.db${suffix}`);
  if (existsSync(join(chosen.dir, 'database', 'kolis.db'))) {
    mkdirSync(dirname(db), { recursive: true });
    copyFileSync(join(chosen.dir, 'database', 'kolis.db'), db);
  }
  if (existsSync(join(chosen.dir, 'data'))) {
    for (const f of walk(join(chosen.dir, 'data'))) {
      moveAside(join(dataDir, f), `data-${f.split(sep).join('_')}`);
      mkdirSync(dirname(join(dataDir, f)), { recursive: true });
      copyFileSync(join(chosen.dir, 'data', f), join(dataDir, f));
    }
  }
  moveAside(storage, 'storage');
  if (existsSync(join(chosen.dir, 'storage'))) cpSync(join(chosen.dir, 'storage'), storage, { recursive: true });
  moveAside(DIRS.chain, 'chain');
  mkdirSync(DIRS.chain, { recursive: true });
  if (existsSync(join(chosen.dir, 'chain'))) cpSync(join(chosen.dir, 'chain'), DIRS.chain, { recursive: true });
  moveAside(DEPLOYED_FILE, 'local.deployed.json');
  if (existsSync(join(chosen.dir, 'config', 'local.deployed.json'))) copyFileSync(join(chosen.dir, 'config', 'local.deployed.json'), DEPLOYED_FILE);
  if (existsSync(join(chosen.dir, 'config', 'api.env'))) {
    moveAside(ENV_FILE, 'api.env');
    copyFileSync(join(chosen.dir, 'config', 'api.env'), ENV_FILE);
  }
  out.ok(`Restauration de ${chosen.name} terminée. Ancien état conservé dans ${arch}.`);
  console.log('  Démarrez KOLIS : windows\\START-KOLIS.cmd (la blockchain locale est rejouée et vérifiée).');
}

// ------------------------------------------------------------------ comptes
async function cmdCreateOwner() {
  out.step('Création du propriétaire (procédure sécurisée existante : npm run admin:create-owner)');
  out.info('Choisissez VOS identifiants. Ils ne sont enregistrés nulle part ailleurs que dans la base (mot de passe haché).');
  const code = await runCmd(process.execPath, [...NODE_FLAGS, '--import', 'tsx', join(API_DIR, 'scripts', 'create-owner.ts')], { cwd: API_DIR, inherit: true });
  if (code !== 0) fail('création du propriétaire non effectuée.');
}
async function demoScript(name) {
  const code = await runCmd(process.execPath, [...NODE_FLAGS, '--import', 'tsx', join(ROOT, 'scripts', 'local', name), ...argv.slice(1)], { cwd: API_DIR, env: { KOLIS_LOCAL_DIR: LOCAL, KOLIS_API_URL: URLS.api, KOLIS_WEB_ORIGIN: URLS.web, KOLIS_ADMIN_ORIGIN: URLS.admin }, inherit: true });
  if (code !== 0) process.exitCode = code;
}

async function cmdAdvanceTime() {
  const days = Number(opt('days') ?? positional[0]);
  if (!Number.isFinite(days) || days <= 0 || days > 365) fail('indiquez un nombre de jours entre 0 et 365, ex. : advance-time 22');
  const s = await rpc('kolis_chainStatus').catch(() => null);
  if (!s?.persistent) fail('la blockchain locale persistante de KOLIS n\'est pas démarrée (START-KOLIS).');
  if (Number(await rpc('eth_chainId')) !== 31337) fail('refusé : ce n\'est pas la chaîne locale 31337.');
  await rpc('evm_increaseTime', [Math.round(days * 86_400)]);
  await rpc('evm_mine', []);
  const b = await rpc('eth_getBlockByNumber', ['latest', false]);
  out.ok(`Temps de la chaîne LOCALE avancé de ${days} jour(s) : bloc ${Number(b.number)}, ${new Date(Number(b.timestamp) * 1000).toLocaleString('fr-FR')}.`);
  out.info('Opération journalisée : elle est conservée après redémarrage. Le backend la prend en compte au prochain cycle de synchronisation.');
}

// ------------------------------------------------------------------ diagnostic
/**
 * Diagnostic complet en lecture seule : ne démarre, n'arrête, ne modifie et ne supprime
 * rien. Écrit un rapport (secrets masqués) dans kolis-local/reports/diagnostic-<date>.txt.
 */
async function cmdDiagnose() {
  ensureDirs();
  const lines = [];
  const say = (s = '') => {
    lines.push(s);
    console.log(s);
  };
  const section = (s) => say(`\n=== ${s} ===`);
  const facts = { services: {}, logs: {}, webVariants: {} };
  say(`KOLIS — diagnostic du ${new Date().toLocaleString('fr-FR')} (lecture seule : rien n'est modifié)`);

  section('1. Système et projet');
  say(`Système : ${osType()} ${release()}${typeof osVersion === 'function' ? ` — ${osVersion()}` : ''} (${arch()})`);
  say(`Dossier du projet : ${ROOT}`);
  const risky = riskyPathChars(ROOT);
  if (risky.length) say(`⚠ caractères délicats pour cmd.exe dans le chemin : ${risky.join(' ')}`);
  if (/onedrive/i.test(ROOT)) say('⚠ projet dans un dossier OneDrive : la synchronisation peut gêner la base SQLite.');
  try {
    const head = readFileSync(join(ROOT, '.git', 'HEAD'), 'utf8').trim();
    say(`Git : ${head.replace('ref: refs/heads/', 'branche ')}`);
  } catch {
    say('Git : pas de dépôt (copie ZIP ?)');
  }
  for (const f of ['windows/START-KOLIS.cmd', 'windows/_kolis.cmd', 'scripts/kolis-local.mjs', 'contracts/scripts/persistent-chain.cjs']) say(`${existsSync(join(ROOT, f)) ? 'présent ' : 'ABSENT  '} ${f}`);

  section('2. Node.js et npm');
  facts.nodeOk = nodeVersionOk();
  say(`Node.js ${process.versions.node} (${process.execPath}) — ${facts.nodeOk ? 'OK' : `TROP ANCIEN (minimum ${MIN_NODE.join('.')})`}`);
  const cli = npmCli();
  const npmV = cli ? spawnSync(process.execPath, [cli, '-v'], { encoding: 'utf8', windowsHide: true }) : null;
  say(`npm ${npmV?.stdout?.trim() || '(introuvable à côté de node)'}`);
  for (const k of ['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'NODE_OPTIONS']) if (process.env[k] ?? process.env[k.toLowerCase()]) say(`variable ${k} définie`);

  section('3. Dépendances (chargement réel des modules natifs)');
  facts.depsInstalled = existsSync(join(ROOT, 'node_modules', '.package-lock.json')) && existsSync(VITE);
  say(`node_modules : ${facts.depsInstalled ? 'installé' : 'ABSENT ou incomplet'}`);
  if (facts.depsInstalled && statSync(join(ROOT, 'package-lock.json')).mtimeMs > statSync(join(ROOT, 'node_modules', '.package-lock.json')).mtimeMs)
    say('⚠ package-lock.json plus récent que l\'installation : INSTALL-KOLIS mettra les dépendances à jour.');
  facts.native = checkNativeDeps() ?? { vérification: { ok: false, detail: 'contrôle impossible à exécuter' } };
  for (const [k, v] of Object.entries(facts.native)) say(`${v.ok ? 'OK     ' : 'ÉCHEC  '} ${k} ${v.detail}`);

  section('4. Configuration');
  const env = readApiEnv();
  facts.envExists = existsSync(ENV_FILE);
  facts.networks = env.KOLIS_NETWORKS;
  say(`apps/api/.env : ${facts.envExists ? 'présent' : 'ABSENT'}`);
  for (const l of describeEnv(env)) say(`  ${l}`);
  const { db, secrets } = dataPaths();
  say(`Clés de développement (.dev-secrets.json) : ${existsSync(secrets) ? 'présentes (contenu non lu)' : 'absentes'}`);
  for (const app of [WEB_DIR, ADMIN_DIR]) {
    const cfg = join(app, 'vite.config.ts');
    const t = existsSync(cfg) ? readFileSync(cfg, 'utf8') : '';
    say(`${rel(cfg)} : ${t ? `port ${t.match(/port:\s*(\d+)/)?.[1] ?? '?'}, strictPort ${/strictPort:\s*true/.test(t)}, relais API ${t.match(/KOLIS_API_URL \?\? '([^']+)'/)?.[1] ?? '?'}` : 'ABSENT'}`);
  }

  section('5. Processus et ports');
  const procs = await listNodeProcesses();
  say(`Liste des processus : ${procs ? `${procs.length} processus node` : 'indisponible (repli sur les PID enregistrés)'}`);
  const state = readState();
  for (const svc of SERVICES) {
    const mine = await kolisProcesses(svc, procs);
    const open4 = await portOpen(svc.port, '127.0.0.1');
    const open6 = await portOpen(svc.port, '::1');
    const owner = open4 || open6 ? await portOwner(svc.port) : null;
    const health = await healthOf(svc);
    facts.services[svc.id] = { processes: mine.length, portOpen: open4 || open6, owner: mine.length ? null : owner, health };
    say(`${svc.id.padEnd(6)} port ${svc.port} — 127.0.0.1 ${open4 ? 'ouvert' : 'fermé'}, ::1 ${open6 ? 'ouvert' : 'fermé'} — processus KOLIS : ${mine.map((p) => p.pid).join(', ') || 'aucun'}${state[svc.id]?.pid ? ` (enregistré : ${state[svc.id].pid})` : ''}${owner && !mine.length ? ` — occupé par ${owner}` : ''}`);
    say(`         réponse : ${health.ok ? 'OK' : 'ÉCHEC'} — ${health.detail}`);
  }

  section('6. Requêtes HTTP (Node) sur chaque adresse');
  for (const [id, port] of [['web', PORTS.web], ['admin', PORTS.admin]]) {
    for (const host of ['localhost', '127.0.0.1', '[::1]']) {
      let st = null;
      try {
        st = (await httpGet(`http://${host}:${port}/`, 3000)).status;
      } catch {
        st = null;
      }
      if (id === 'web') facts.webVariants[host] = st;
      say(`${`http://${host}:${port}/`.padEnd(28)} ${st ?? 'pas de réponse'}`);
    }
  }
  try {
    const r = await httpGet(`${URLS.api}/health`);
    say(`${URLS.api}/health  HTTP ${r.status} ${r.text.slice(0, 160)}`);
  } catch {
    say(`${URLS.api}/health  pas de réponse`);
  }
  // Relais Vite → API : sans session, l'API répond 401 (JSON). Un 5xx signale un relais cassé.
  for (const url of [`${PROBE.web}/api/auth/me`, `${PROBE.admin}/admin-api/auth/me`]) {
    try {
      const st = (await httpGet(url)).status;
      say(`${url.padEnd(44)} HTTP ${st} ${st === 401 ? '(attendu sans session : relais vers l\'API OK)' : st >= 500 ? '(relais vers l\'API en échec)' : ''}`);
    } catch {
      say(`${url.padEnd(44)} pas de réponse`);
    }
  }

  if (IS_WIN) {
    section('7. Requêtes HTTP (PowerShell Invoke-WebRequest)');
    const ps = [URLS.web, URLS.admin, `${URLS.api}/health`]
      .map((u) => `try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri '${u}'; '${u} -> ' + $r.StatusCode } catch { '${u} -> ECHEC : ' + $_.Exception.Message }`)
      .join('; ');
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
    say((r.stdout || r.stderr || `PowerShell indisponible (${r.error?.message ?? 'code ' + r.status})`).trim());
  }

  section('8. Blockchain locale et contrats');
  try {
    say(`eth_chainId : ${Number(await rpc('eth_chainId'))}`);
    const st = await rpc('kolis_chainStatus').catch(() => null);
    say(`chaîne persistante KOLIS : ${st?.persistent ? `oui — bloc ${st.head?.number}, ${st.entries} opération(s)` : 'non (autre nœud ou ancienne version)'}`);
  } catch {
    say('chaîne : pas de réponse sur 127.0.0.1:8545');
  }
  const j = journalInfo();
  say(`journal : ${j.exists ? `${j.entries} opération(s), ${fmtSize(j.size)}, créé avec Hardhat ${j.meta?.hardhatVersion}` : 'absent (aucune chaîne persistante encore créée)'}`);
  if (existsSync(DEPLOYED_FILE)) {
    const d = JSON.parse(readFileSync(DEPLOYED_FILE, 'utf8'));
    say(`déploiement local : séquestre ${d.escrow?.address}`);
    try {
      say(`contrats présents sur la chaîne : ${(await contractsPresent(d)) ? 'oui' : 'NON'}`);
    } catch {
      say('contrats : vérification impossible (chaîne arrêtée)');
    }
  } else say('déploiement local : aucun (config/networks/local.deployed.json absent)');

  section('9. Base de données et sauvegardes');
  const sum = await dbSummary();
  say(sum.exists ? `${rel(db)} : ${sum.error ? `ERREUR ${sum.error}` : `${fmtSize(sum.size)}, intégrité ${sum.integrity}, ${Object.entries(sum.counts).map(([k, v]) => `${k} ${v ?? '?'}`).join(', ')}, propriétaire ${sum.owner ? 'présent' : 'absent'}`}` : `${rel(db)} : absente`);
  const b = listBackups();
  say(`sauvegardes : ${b.length}${b[0] ? `, dernière ${b[0].name}` : ''}`);

  section('10. Journaux (dernières lignes, données sensibles masquées)');
  const logFiles = existsSync(DIRS.logs) ? readdirSync(DIRS.logs).filter((f) => f.endsWith('.log')) : [];
  if (!logFiles.length) say('aucun journal : START-KOLIS n\'a encore jamais été lancé depuis ce dossier.');
  for (const f of logFiles.sort()) {
    const text = tail(join(DIRS.logs, f), 30);
    facts.logs[f.replace(/\.log$/, '')] = text;
    say(`--- ${f} ---`);
    say(maskSecrets(text));
  }

  section('11. Causes probables');
  const causes = probableCauses(facts);
  if (!causes.length) say('Aucune anomalie détectée : les quatre services répondent.');
  causes.forEach((x, i) => say(`${i + 1}. ${x.cause}\n   → ${x.action}`));

  const file = join(DIRS.reports, `diagnostic-${stamp()}.txt`);
  writeFileSync(file, `${maskSecrets(lines.join('\n'))}\n`);
  console.log(`\nRapport écrit : ${file}\n(données sensibles masquées : il peut être transmis pour analyse)`);
  if (causes.length) process.exitCode = 2;
}

function cmdHelp() {
  console.log(`KOLIS — environnement local (node scripts/kolis-local.mjs <commande>, ou windows\\<COMMANDE>-KOLIS.cmd)
  install        installe/vérifie (idempotent)     [--quick] [--e2e] [--deps] [--no-shortcut] [--yes]
  start          démarre chaîne, API, KOLIS-BF, ADMIN  [--no-browser]
  stop           arrête les services KOLIS (+ sauvegarde auto)  [--no-backup]
  restart        stop puis start
  status         état des services, base, chaîne, sauvegardes
  test [ids]     tests : typecheck scripts-locaux contrats api e2e build audit-prod audit-dev  [--verbose]
  backup         sauvegarde complète  [--label nom]
  restore        restauration avec confirmation  [--backup nom] [--confirm RESTAURER]
  create-owner   création du propriétaire (procédure sécurisée)
  recover-owner  récupération d'accès du propriétaire (nouveau mot de passe, MFA à reconfigurer)
  demo-users     comptes acheteur/vendeur de DÉMONSTRATION (API démarrée)
  demo-admins    administrateurs de démonstration (authentification du propriétaire + MFA)
  diagnose      diagnostic complet en lecture seule (rapport sans secrets)
  advance-time N avance le temps de la chaîne LOCALE de N jours (tests de délais)`);
}

// ------------------------------------------------------------------ point d'entrée
const COMMANDS = {
  install: cmdInstall,
  start: cmdStart,
  stop: () => cmdStop(),
  restart: async () => {
    await cmdStop();
    await cmdStart();
  },
  status: cmdStatus,
  test: cmdTest,
  backup: () => cmdBackup(),
  restore: cmdRestore,
  'create-owner': async () => {
    const s = await dbSummary();
    if (s.owner) fail(`un propriétaire existe déjà (${s.owner}). Perte d'accès : windows\\RECOVER-OWNER-KOLIS.cmd`);
    await cmdCreateOwner();
  },
  'recover-owner': async () => {
    const code = await runCmd(process.execPath, [...NODE_FLAGS, '--import', 'tsx', join(API_DIR, 'scripts', 'recover-owner.ts')], { cwd: API_DIR, inherit: true });
    if (code !== 0) process.exitCode = code;
  },
  'demo-users': () => demoScript('demo-users.ts'),
  'demo-admins': () => demoScript('demo-admins.ts'),
  'advance-time': cmdAdvanceTime,
  diagnose: cmdDiagnose,
  help: cmdHelp
};

const fn = COMMANDS[command];
if (!fn) {
  cmdHelp();
  process.exit(1);
}
try {
  await fn();
} catch (e) {
  if (e instanceof KolisError) {
    out.err(e.message);
    process.exitCode = 1;
  } else {
    console.error(e);
    process.exitCode = 1;
  }
}
