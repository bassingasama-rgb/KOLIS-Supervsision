// Tests du module de diagnostic local : node --test scripts/local/diagnostics.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { NATIVE_PROBE, describeEnv, lastRun, maskSecrets, probableCauses, riskyPathChars, stripAnsi } from './diagnostics.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

test('maskSecrets : e-mails, codes, mots de passe, clés et jetons masqués', () => {
  const raw = [
    'Administrateur KYC : demo.admin-kyc.3146@demo.kolis.local / mot de passe PROVISOIRE Kolis-Ca0vgpZEd0Q5mP3w-9',
    '{"code":"482913","email":"x@y.bf"}',
    'orderSignerPrivateKey 0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d',
    'DATA_ENCRYPTION_KEY=q8Zr3vX1yK9pL2mN5bV7cX0zA4sD6fG8hJ1kL3qW5eR7tY9u',
    'password=Demo-abcdefgh12'
  ].join('\n');
  const m = maskSecrets(raw);
  for (const secret of ['demo.admin-kyc', 'Kolis-Ca0vgpZEd0Q5mP3w-9', '482913', 'x@y.bf', '59c6995e998f', 'q8Zr3vX1yK9pL2mN5bV7', 'Demo-abcdefgh12']) {
    assert.ok(!m.includes(secret), `non masqué : ${secret}\n${m}`);
  }
  // Les informations utiles au diagnostic restent lisibles.
  assert.match(maskSecrets('[vite] Error: Cannot find module @rollup/rollup-win32-x64-msvc'), /Cannot find module @rollup\/rollup-win32-x64-msvc/);
  assert.match(maskSecrets('listen EADDRINUSE: address already in use 127.0.0.1:5173'), /EADDRINUSE.*5173/);
  const path = '/tmp/claude-0/s/532731664233/scratchpad/Mes Projets/KOLIS BF/kolis-local/chain/journal.jsonl';
  assert.equal(maskSecrets(path), path);
  const winPath = 'C:\\Users\\Aurelie\\Documents\\Projets-professionnels-2026\\KOLIS BF\\node_modules\\vite\\bin\\vite.js';
  assert.equal(maskSecrets(winPath), winPath);
  assert.equal(maskSecrets('séquestre 0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0'), 'séquestre 0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0');
});

test('journaux : couleurs ANSI retirées, seule la dernière exécution est analysée', () => {
  assert.equal(stripAnsi('\x1b[32m\x1b[1mVITE\x1b[22m v7\x1b[39m'), 'VITE v7');
  const log = '===== 1 — démarrage =====\nError: vieux problème\n\n===== 2 — démarrage =====\n\x1b[32mVITE\x1b[39m ready\n';
  assert.equal(lastRun(log), '===== 2 — démarrage =====\nVITE ready\n');
  const causes = probableCauses({ nodeOk: true, depsInstalled: true, native: {}, envExists: true, networks: 'local', services: { web: { processes: 0, portOpen: false } }, logs: { web: log } });
  assert.equal(causes.length, 1);
  assert.doesNotMatch(causes[0].cause, /vieux problème/);
});

test('describeEnv : valeurs publiques affichées, secrets jamais', () => {
  const lines = describeEnv({ KOLIS_NETWORKS: 'local', DATA_ENCRYPTION_KEY: 'tres-secret', HMAC_KEY: '', SMTP_URL: 'smtp://u:p@h' });
  assert.deepEqual(lines, ['DATA_ENCRYPTION_KEY=(définie, valeur non affichée)', 'HMAC_KEY=(vide)', 'KOLIS_NETWORKS=local', 'SMTP_URL=(définie, valeur non affichée)']);
});

test('riskyPathChars : espaces et accents acceptés, caractères spéciaux de cmd.exe signalés', () => {
  assert.deepEqual(riskyPathChars('C:\\Users\\Aurélie\\Mes Projets\\KOLIS BF'), []);
  assert.deepEqual(riskyPathChars('C:\\R&D\\KOLIS (copie) 100%'), ['&', '(', ')', '%']);
});

test('probableCauses : dépendance native cassée, port occupé, service non démarré avec erreur du journal', () => {
  const causes = probableCauses({
    nodeOk: true,
    depsInstalled: true,
    native: { rollup: { ok: false, detail: 'Cannot find module @rollup/rollup-win32-x64-msvc' }, vite: { ok: true, detail: '7' } },
    envExists: true,
    networks: 'local',
    services: {
      api: { processes: 0, portOpen: true, owner: 'node.exe (PID 42)', health: { ok: false, detail: 'injoignable' } },
      web: { processes: 0, portOpen: false, health: { ok: false, detail: 'injoignable' } }
    },
    logs: { web: 'VITE v7\nError: Cannot find module @rollup/rollup-win32-x64-msvc\n' },
    webVariants: {}
  });
  const text = causes.map((c) => c.cause).join('\n');
  assert.match(text, /rollup.*binaire natif/);
  assert.match(text, /port du service « api » est occupé par un autre programme \(node\.exe \(PID 42\)\)/);
  assert.match(text, /« web » n'est pas démarré ; dernière erreur de son journal : Error: Cannot find module/);
  assert.ok(causes.every((c) => c.action));
  assert.deepEqual(probableCauses({ nodeOk: true, depsInstalled: true, native: {}, envExists: true, networks: 'local', services: { web: { processes: 1, portOpen: true, health: { ok: true } } } }), []);
});

test('NATIVE_PROBE : charge réellement les modules natifs de ce projet', () => {
  const r = spawnSync(process.execPath, ['-e', NATIVE_PROBE], { env: { ...process.env, KOLIS_ROOT: ROOT }, encoding: 'utf8' });
  const res = JSON.parse(r.stdout);
  for (const k of ['vite', 'rollup', 'esbuild', 'lightningcss', '@tailwindcss/oxide', 'hardhat']) assert.equal(res[k]?.ok, true, `${k} : ${res[k]?.detail}`);
  // Dossier sans dépendances : échec signalé (et non une exception).
  const empty = spawnSync(process.execPath, ['-e', NATIVE_PROBE], { env: { ...process.env, KOLIS_ROOT: dirname(ROOT) }, encoding: 'utf8' });
  assert.equal(JSON.parse(empty.stdout).rollup.ok, false);
});
