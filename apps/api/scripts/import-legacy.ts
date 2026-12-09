/**
 * Reprise des données de l'ancienne version (kolis_web.db).
 *
 *   npm run db:import-legacy -- --source <chemin/kolis_web.db>            (simulation)
 *   npm run db:import-legacy -- --source <chemin/kolis_web.db> --apply    (écriture)
 *
 * La source est ouverte en lecture seule. Avant toute écriture, une sauvegarde de
 * la base cible est faite dans BACKUP_DIR. L'import est idempotent : il peut être
 * relancé sans créer de doublons. Règles détaillées : src/legacy/importLegacy.ts.
 */
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { config } from '../src/config.ts';
import { openDatabase } from '../src/db/database.ts';
import { seedReferenceData } from '../src/db/seed.ts';
import { importLegacy } from '../src/legacy/importLegacy.ts';

const { values } = parseArgs({ options: { source: { type: 'string' }, apply: { type: 'boolean', default: false } } });
const source = values.source ?? process.env.LEGACY_DB_PATH;
if (!source) {
  console.error('✖ Indiquez la base source : --source <chemin/kolis_web.db> (ou LEGACY_DB_PATH).');
  process.exit(1);
}

const d = openDatabase(config.databasePath);
seedReferenceData();
if (values.apply && config.databasePath !== ':memory:') {
  mkdirSync(config.backupDir, { recursive: true });
  const target = join(config.backupDir, `kolis-avant-import-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  d.raw.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  console.log(`✔ Sauvegarde préalable : ${target}`);
}

try {
  const r = importLegacy(resolve(source), { apply: !!values.apply });
  console.log(`\n${r.applied ? 'IMPORT EFFECTUÉ' : 'SIMULATION (aucune écriture) — relancez avec --apply pour importer'}`);
  console.log(`Source (lecture seule) : ${r.source}`);
  console.log('Lignes par table :', Object.entries(r.tables).filter(([, n]) => n > 0).map(([t, n]) => `${t}=${n}`).join(', ') || 'aucune');
  for (const l of r.lines) console.log(`  [${l.outcome}] ${l.table}/${l.sourceId}${l.target ? ` → ${l.target.type} ${l.target.id}` : ''} — ${l.note}`);
  console.log('Résumé :', r.summary);
} catch (e) {
  console.error(`✖ ${(e as Error).message}`);
  process.exit(1);
} finally {
  d.close();
}
