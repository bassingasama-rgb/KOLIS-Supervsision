/**
 * Accès à la base commune (SQLite intégré à Node : `node:sqlite`).
 *
 * - Une seule connexion par processus (le backend central est le SEUL à ouvrir la
 *   base ; les frontends n'y ont jamais accès).
 * - WAL + clés étrangères activées.
 * - Migrations SQL versionnées, appliquées dans l'ordre et tracées avec leur
 *   empreinte : une migration déjà appliquée et modifiée ensuite bloque le démarrage.
 */
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';

export type Param = SQLInputValue;
export type Row = Record<string, unknown>;

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), 'migrations');

let current: Database | null = null;

export class Database {
  readonly raw: DatabaseSync;
  private depth = 0;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.raw = new DatabaseSync(path);
    this.raw.exec('PRAGMA foreign_keys = ON;');
    this.raw.exec('PRAGMA busy_timeout = 5000;');
    if (path !== ':memory:') this.raw.exec('PRAGMA journal_mode = WAL;');
  }

  one<T = Row>(sql: string, ...params: Param[]): T | undefined {
    return this.raw.prepare(sql).get(...params) as T | undefined;
  }

  all<T = Row>(sql: string, ...params: Param[]): T[] {
    return this.raw.prepare(sql).all(...params) as T[];
  }

  run(sql: string, ...params: Param[]): { changes: number; lastInsertRowid: number } {
    const r = this.raw.prepare(sql).run(...params);
    return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
  }

  /** Insère un objet (clés = colonnes). Les valeurs `undefined` sont ignorées. */
  insert(table: string, values: Record<string, Param | undefined>): void {
    const entries = Object.entries(values).filter(([, v]) => v !== undefined) as [string, Param][];
    const cols = entries.map(([k]) => k).join(', ');
    const marks = entries.map(() => '?').join(', ');
    this.run(`INSERT INTO ${table} (${cols}) VALUES (${marks})`, ...entries.map(([, v]) => v));
  }

  /** Met à jour les colonnes données de la ligne `where`. */
  update(table: string, values: Record<string, Param | undefined>, where: string, ...whereParams: Param[]): number {
    const entries = Object.entries(values).filter(([, v]) => v !== undefined) as [string, Param][];
    if (entries.length === 0) return 0;
    const set = entries.map(([k]) => `${k} = ?`).join(', ');
    return this.run(`UPDATE ${table} SET ${set} WHERE ${where}`, ...entries.map(([, v]) => v), ...whereParams).changes;
  }

  /**
   * Exécute `fn` dans une transaction (BEGIN IMMEDIATE). Les appels imbriqués
   * utilisent des points de sauvegarde. Toute exception annule l'ensemble.
   */
  tx<T>(fn: () => T): T {
    const savepoint = `sp_${this.depth}`;
    if (this.depth === 0) this.raw.exec('BEGIN IMMEDIATE');
    else this.raw.exec(`SAVEPOINT ${savepoint}`);
    this.depth++;
    try {
      const result = fn();
      this.depth--;
      if (this.depth === 0) this.raw.exec('COMMIT');
      else this.raw.exec(`RELEASE ${savepoint}`);
      return result;
    } catch (err) {
      this.depth--;
      if (this.depth === 0) this.raw.exec('ROLLBACK');
      else this.raw.exec(`ROLLBACK TO ${savepoint}; RELEASE ${savepoint}`);
      throw err;
    }
  }

  close(): void {
    this.raw.close();
  }
}

export function migrate(db: Database): string[] {
  db.raw.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)`);
  const applied = new Map(db.all<{ name: string; checksum: string }>('SELECT name, checksum FROM schema_migrations').map((r) => [r.name, r.checksum]));
  const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
  const newlyApplied: string[] = [];
  for (const file of files) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    const known = applied.get(file);
    if (known) {
      if (known !== checksum) throw new Error(`Migration ${file} modifiée après application : créez une nouvelle migration.`);
      continue;
    }
    db.tx(() => {
      db.raw.exec(sql);
      db.run('INSERT INTO schema_migrations (name, checksum, applied_at) VALUES (?, ?, ?)', file, checksum, nowIso());
    });
    newlyApplied.push(file);
  }
  return newlyApplied;
}

export function openDatabase(path: string): Database {
  if (current) current.close();
  current = new Database(path);
  migrate(current);
  return current;
}

export function db(): Database {
  if (!current) throw new Error('Base non initialisée : appelez openDatabase() au démarrage.');
  return current;
}

export function nowIso(date: Date = new Date()): string {
  return date.toISOString();
}

export function addHours(hours: number, from: Date = new Date()): string {
  return new Date(from.getTime() + hours * 3_600_000).toISOString();
}

export function addMinutes(minutes: number, from: Date = new Date()): string {
  return new Date(from.getTime() + minutes * 60_000).toISOString();
}

export function newId(): string {
  return randomUUID();
}
