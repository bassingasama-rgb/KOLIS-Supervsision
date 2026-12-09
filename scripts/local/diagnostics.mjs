/**
 * KOLIS — fonctions pures du diagnostic local (sans effet de bord, testées par
 * diagnostics.test.mjs) :
 *  - script de vérification RÉELLE des dépendances natives (chargement effectif des
 *    binaires propres à Windows / Linux / macOS, pas seulement leur présence) ;
 *  - masquage des données sensibles avant d'écrire un rapport destiné à être partagé ;
 *  - analyse des variables du fichier .env sans en révéler les secrets ;
 *  - déduction des causes probables à partir des constats.
 */

/**
 * Script exécuté par un processus Node séparé (dossier du projet dans KOLIS_ROOT).
 * Il CHARGE chaque module natif : un binaire manquant pour la plateforme (cas des
 * dépendances optionnelles mal installées par npm) est ainsi détecté avant le démarrage.
 * Affiche un objet JSON { nom: { ok, detail } }.
 */
export const NATIVE_PROBE = String.raw`
const { createRequire } = require('node:module');
const { readFileSync, existsSync } = require('node:fs');
const path = require('node:path');
const root = process.env.KOLIS_ROOT;
const req = createRequire(path.join(root, 'package.json'));
const version = (name) => {
  const p = path.join(root, 'node_modules', ...name.split('/'), 'package.json');
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')).version : '?';
};
const r = {};
const t = (name, fn) => {
  try { fn(); r[name] = { ok: true, detail: version(name) }; }
  catch (e) { r[name] = { ok: false, detail: String((e && e.message) || e).split('\n')[0].slice(0, 300) }; }
};
t('vite', () => req.resolve('vite'));
t('rollup', () => req('rollup/dist/native.js'));
t('esbuild', () => req('esbuild').transformSync('let a = 1'));
t('lightningcss', () => req('lightningcss'));
t('@tailwindcss/oxide', () => req('@tailwindcss/oxide'));
t('@vitejs/plugin-react', () => req.resolve('@vitejs/plugin-react'));
t('@tailwindcss/vite', () => req.resolve('@tailwindcss/vite'));
t('tsx', () => req.resolve('tsx'));
t('hardhat', () => req('@nomicfoundation/edr'));
process.stdout.write(JSON.stringify(r));
`;

/** Masque e-mails, codes de vérification, mots de passe, jetons et clés dans un texte. */
export function maskSecrets(text) {
  return String(text)
    .replace(/0x[0-9a-fA-F]{64}\b/g, '0x[clé ou empreinte masquée]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[e-mail masqué]')
    .replace(/("?(?:code|password|motDePasse|mot de passe|secret|token|totp)[^"\n:=]{0,20}"?\s*[:=]\s*"?)[^\s",}]+/gi, '$1[masqué]')
    .replace(/\b(?:Demo|Kolis|Rec|Nouveau)-[A-Za-z0-9_+-]{8,}/g, '[mot de passe masqué]')
    // Jetons longs (clés, secrets base64url…) ; les chemins de fichiers (« / », « \\ »)
    // et les adresses publiques de contrats (0x + 40 hexadécimaux) restent lisibles.
    .replace(/(?<![\w/\\.-])(?!0x[0-9a-fA-F]{40}\b)[A-Za-z0-9+_-]{40,}={0,2}(?![\w/\\])/g, '[valeur longue masquée]');
}

/** Supprime les codes couleur ANSI d'un texte de journal. */
export function stripAnsi(text) {
  // eslint-disable-next-line no-control-regex
  return String(text).replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
}

/** Partie d'un journal de service correspondant à son DERNIER démarrage. */
export function lastRun(logText) {
  const text = stripAnsi(logText);
  const i = text.lastIndexOf('\n===== ');
  return i >= 0 ? text.slice(i + 1) : text;
}

/** Variables de apps/api/.env dont la valeur peut figurer dans un rapport. */
const PUBLIC_ENV_KEYS = new Set([
  'NODE_ENV',
  'PORT',
  'HOST',
  'WEB_ORIGIN',
  'ADMIN_ORIGIN',
  'KOLIS_NETWORKS',
  'DEV_EXPOSE_CODES',
  'DATABASE_PATH',
  'STORAGE_DIR',
  'LOCAL_RPC_URL',
  'TRUST_PROXY',
  'USER_SESSION_TTL_HOURS',
  'ADMIN_SESSION_TTL_HOURS',
  'ADMIN_IDLE_MINUTES',
  'RECEIVING_ADDRESS_COOLDOWN_HOURS',
  'PAYMENT_WINDOW_HOURS',
  'PROTECTION_WINDOW_HOURS',
  'LOG_LEVEL',
  'BACKUP_DIR',
  'CHAIN_POLL_INTERVAL_MS',
  'WORKER_INTERVAL_MS'
]);

/** Décrit les variables d'environnement : valeurs publiques affichées, les autres « définie » / « vide ». */
export function describeEnv(env) {
  return Object.keys(env)
    .sort()
    .map((k) => {
      const v = String(env[k] ?? '').trim();
      if (PUBLIC_ENV_KEYS.has(k)) return `${k}=${v}`;
      return `${k}=${v ? '(définie, valeur non affichée)' : '(vide)'}`;
    });
}

/** Caractères qui posent problème à cmd.exe dans un chemin (les espaces et accents sont pris en charge). */
export function riskyPathChars(path) {
  return [...new Set([...String(path)].filter((ch) => '&%!^()'.includes(ch)))];
}

/**
 * Causes probables à partir des constats du diagnostic. Chaque entrée : { cause, action }.
 * `f` : { nodeOk, depsInstalled, native: {nom:{ok,detail}}, envExists, networks,
 *         services: { id: { processes, portOpen, health:{ok,detail}, owner } },
 *         webVariants: { 'localhost'|'127.0.0.1'|'[::1]': status|null }, logs: { id: text } }
 */
export function probableCauses(f) {
  const causes = [];
  const add = (cause, action) => causes.push({ cause, action });
  if (!f.nodeOk) add('Version de Node.js trop ancienne.', 'Installer Node.js 22 LTS ou 24 LTS (https://nodejs.org), puis INSTALL-KOLIS.');
  if (!f.depsInstalled) add('Dépendances npm absentes (node_modules).', 'Lancer windows\\INSTALL-KOLIS.cmd.');
  const brokenNative = Object.entries(f.native ?? {}).filter(([, v]) => !v.ok);
  if (f.depsInstalled && brokenNative.length) {
    add(
      `Dépendances présentes mais inutilisables sur cette machine : ${brokenNative.map(([k]) => k).join(', ')} (binaire natif manquant ou incompatible). Vite ne peut alors pas démarrer KOLIS-BF ni l'ADMIN.`,
      'Lancer windows\\INSTALL-KOLIS.cmd --deps (réinstallation des dépendances ; aucune donnée touchée).'
    );
  }
  if (!f.envExists) add('Fichier apps\\api\\.env absent.', 'Lancer windows\\INSTALL-KOLIS.cmd (il le crée sans toucher aux données).');
  else if (!String(f.networks ?? '').split(',').map((s) => s.trim()).includes('local'))
    add('KOLIS_NETWORKS ne contient pas « local » : l\'API n\'utilise pas la blockchain locale.', 'Ajouter « local » à KOLIS_NETWORKS dans apps\\api\\.env (sans toucher aux autres lignes).');
  for (const [id, s] of Object.entries(f.services ?? {})) {
    if (s.portOpen && !s.processes && s.owner) add(`Le port du service « ${id} » est occupé par un autre programme (${s.owner}).`, 'Fermer ce programme, puis START-KOLIS.');
    if (s.processes && !s.health?.ok) add(`Le service « ${id} » est lancé mais ne répond pas correctement (${s.health?.detail ?? '?'}).`, `Lire kolis-local\\logs\\${id}.log, puis STOP-KOLIS et START-KOLIS.`);
    if (!s.processes && !s.portOpen) {
      const log = lastRun(f.logs?.[id] ?? '');
      const lastError = log
        .split(/\r?\n/)
        .reverse()
        .find((l) => /error|erreur|cannot find|introuvable|EADDRINUSE|EACCES|ENOENT|✖/i.test(l));
      add(`Le service « ${id} » n'est pas démarré${lastError ? ` ; dernière erreur de son journal : ${lastError.trim().slice(0, 240)}` : ''}.`, 'Lancer START-KOLIS et lire le message affiché.');
    }
  }
  const v = f.webVariants ?? {};
  if (v['localhost'] == null && (v['127.0.0.1'] != null || v['[::1]'] != null))
    add('KOLIS-BF répond sur une adresse IP mais pas sur « localhost » (résolution de localhost sur ce PC).', 'Vérifier C:\\Windows\\System32\\drivers\\etc\\hosts ; KOLIS fixe désormais l\'écoute sur 127.0.0.1.');
  return causes;
}
