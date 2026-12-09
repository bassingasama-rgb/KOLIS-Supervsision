/**
 * Reconnaissance des processus et des ports de KOLIS — fonctions PURES, testées sous
 * Linux avec des sorties Windows réelles (scripts/local/process-match.test.mjs).
 */

/** Ligne de commande normalisée : sous Windows, casse et séparateurs indifférents. */
export function normalizeCmd(cmd, isWin) {
  return isWin ? String(cmd ?? '').toLowerCase().replace(/\//g, '\\') : String(cmd ?? '');
}

/** Le repère doit apparaître comme argument complet (apps\web ne reconnaît pas apps\web2). */
export function containsArg(cmd, marker) {
  if (!marker) return false;
  for (let i = cmd.indexOf(marker); i >= 0; i = cmd.indexOf(marker, i + 1)) {
    const next = cmd[i + marker.length];
    if (next === undefined || next === '"' || next === ' ' || next === "'") return true;
  }
  return false;
}

/** Vrai si la ligne de commande contient TOUS les repères du service. */
export function matchesMarkers(cmd, markers, isWin) {
  const n = normalizeCmd(cmd, isWin);
  return markers.every((m) => containsArg(n, normalizeCmd(m, isWin)));
}

/** Sortie de `Get-CimInstance Win32_Process | Select ProcessId,ParentProcessId,CommandLine | ConvertTo-Json`. */
export function parseWindowsProcessJson(stdout) {
  const text = String(stdout ?? '').replace(/^﻿/, '').trim();
  if (!text) return [];
  const parsed = JSON.parse(text);
  return (Array.isArray(parsed) ? parsed : [parsed])
    .filter((p) => p && typeof p.ProcessId === 'number')
    .map((p) => ({ pid: p.ProcessId, ppid: p.ParentProcessId ?? 0, cmd: p.CommandLine ?? '' }));
}

/** Sortie de `ps -axo pid=,ppid=,args=` (Linux, macOS). */
export function parsePsOutput(stdout) {
  return String(stdout ?? '')
    .split('\n')
    .map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/))
    .filter(Boolean)
    .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), cmd: m[3] }));
}

/** PID qui écoute sur un port, d'après `netstat -ano` (Windows, IPv4 et IPv6). */
export function parseNetstatListener(stdout, port) {
  const re = new RegExp(`^\\s*TCP\\s+\\S*:${port}\\s+\\S+\\s+\\S+\\s+(\\d+)\\s*$`, 'i');
  for (const line of String(stdout ?? '').split(/\r?\n/)) {
    const m = line.match(re);
    // L'état est traduit selon la langue de Windows (LISTENING, ABHÖREN, ÉCOUTE…) :
    // on retient la ligne dont l'adresse distante est vide (0.0.0.0:0 ou [::]:0).
    if (m && /\s(0\.0\.0\.0:0|\[::\]:0|\*:\*)\s/.test(line)) return Number(m[1]);
  }
  return null;
}

/** Garde les processus racines d'un service (un enfant dont le parent est du service est ignoré). */
export function rootProcesses(found) {
  const pids = new Set(found.map((p) => p.pid));
  return found.filter((p) => !pids.has(p.ppid));
}
