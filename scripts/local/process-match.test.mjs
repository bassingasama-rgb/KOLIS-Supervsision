/**
 * Reconnaissance des services KOLIS à partir de sorties RÉELLES de Windows
 * (PowerShell Get-CimInstance, netstat) et de Linux (ps). Exécuté par TEST-KOLIS.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchesMarkers, parseNetstatListener, parsePsOutput, parseWindowsProcessJson, rootProcesses } from './process-match.mjs';

const ROOT = 'C:\\Users\\Awa Ouédraogo\\Documents\\Mes Projets\\KOLIS BF';
const VITE = `${ROOT}\\node_modules\\vite\\bin\\vite.js`;
const WEB = `${ROOT}\\apps\\web`;
const ADMIN = `${ROOT}\\apps\\admin`;
const CHAIN = `${ROOT}\\contracts\\scripts\\persistent-chain.cjs`;
const API = `${ROOT}\\apps\\api\\src\\server.ts`;

// Sortie PowerShell 5.1 (avec BOM éventuel), lignes de commande telles que Windows les rapporte.
const psJson =
  '\uFEFF' +
  JSON.stringify([
    { ProcessId: 4120, ParentProcessId: 900, CommandLine: `"C:\\Program Files\\nodejs\\node.exe" --disable-warning=ExperimentalWarning "${CHAIN}" --state-dir "${ROOT}\\kolis-local\\chain" --port 8545 --host 127.0.0.1` },
    { ProcessId: 4188, ParentProcessId: 900, CommandLine: `"C:\\Program Files\\nodejs\\node.exe" --disable-warning=ExperimentalWarning --import tsx "${API}"` },
    { ProcessId: 4200, ParentProcessId: 900, CommandLine: `"C:\\Program Files\\nodejs\\node.exe" --disable-warning=ExperimentalWarning "${VITE}" "${WEB}" --port 5173 --strictPort` },
    { ProcessId: 4260, ParentProcessId: 900, CommandLine: `"C:\\Program Files\\nodejs\\node.exe" --disable-warning=ExperimentalWarning "${VITE}" "${ADMIN}" --port 5174 --strictPort` },
    // Un autre projet Vite de l'utilisateur, à ne JAMAIS arrêter.
    { ProcessId: 5000, ParentProcessId: 901, CommandLine: '"C:\\Program Files\\nodejs\\node.exe" "C:\\dev\\autre\\node_modules\\vite\\bin\\vite.js"' },
    // Même projet, mais dossier « apps\web2 » : ne doit pas être pris pour KOLIS-BF.
    { ProcessId: 5001, ParentProcessId: 901, CommandLine: `"C:\\Program Files\\nodejs\\node.exe" "${VITE}" "${WEB}2"` },
    // Processus d'un autre utilisateur : ligne de commande inaccessible (null).
    { ProcessId: 6000, ParentProcessId: 4, CommandLine: null }
  ]);

test('liste des processus Windows (PowerShell, JSON) : services KOLIS reconnus, autres ignorés', () => {
  const procs = parseWindowsProcessJson(psJson);
  assert.equal(procs.length, 7);
  const find = (markers) => procs.filter((p) => matchesMarkers(p.cmd, markers, true)).map((p) => p.pid);
  assert.deepEqual(find([CHAIN]), [4120]);
  assert.deepEqual(find([API]), [4188]);
  assert.deepEqual(find([VITE, WEB]), [4200]);
  assert.deepEqual(find([VITE, ADMIN]), [4260]);
  // Casse et barres obliques indifférentes sous Windows.
  assert.deepEqual(find([CHAIN.toUpperCase().replace(/\\/g, '/')]), [4120]);
});

test('un seul processus Windows : PowerShell renvoie un objet, pas un tableau', () => {
  const one = parseWindowsProcessJson(JSON.stringify({ ProcessId: 12, ParentProcessId: 1, CommandLine: 'node x' }));
  assert.deepEqual(one, [{ pid: 12, ppid: 1, cmd: 'node x' }]);
  assert.deepEqual(parseWindowsProcessJson(''), []);
});

test('netstat -ano (Windows) : PID à l\'écoute, IPv4 et IPv6, toutes langues', () => {
  const out = [
    '',
    'Active Connections',
    '',
    '  Proto  Local Address          Foreign Address        State           PID',
    '  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING       1100',
    '  TCP    127.0.0.1:4000         0.0.0.0:0              LISTENING       4188',
    '  TCP    127.0.0.1:4000         127.0.0.1:51234        ESTABLISHED     4188',
    '  TCP    127.0.0.1:51234        127.0.0.1:4000         ESTABLISHED     7777',
    '  TCP    [::1]:5173             [::]:0                 ABHÖREN         4200',
    '  TCP    127.0.0.1:85450        0.0.0.0:0              LISTENING       9999'
  ].join('\r\n');
  assert.equal(parseNetstatListener(out, 4000), 4188);
  assert.equal(parseNetstatListener(out, 5173), 4200, 'IPv6 et état localisé');
  assert.equal(parseNetstatListener(out, 8545), null, 'le port 85450 n\'est pas le port 8545');
});

test('ps (Linux, macOS) et processus racines', () => {
  const procs = parsePsOutput('  10     1 node /srv/KOLIS BF/contracts/scripts/persistent-chain.cjs --port 8545\n  11    10 /usr/bin/esbuild --service\n');
  assert.equal(procs.length, 2);
  assert.ok(matchesMarkers(procs[0].cmd, ['/srv/KOLIS BF/contracts/scripts/persistent-chain.cjs'], false));
  assert.deepEqual(rootProcesses([{ pid: 10, ppid: 1 }, { pid: 11, ppid: 10 }]).map((p) => p.pid), [10]);
});
