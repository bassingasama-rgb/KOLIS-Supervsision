/** Applique les migrations SQL en attente puis les données de référence. */
import { config } from '../src/config.ts';
import { Database, migrate, openDatabase } from '../src/db/database.ts';
import { seedReferenceData } from '../src/db/seed.ts';

const probe = new Database(config.databasePath);
const applied = migrate(probe);
probe.close();
openDatabase(config.databasePath);
seedReferenceData();
console.log(applied.length ? `✔ Migrations appliquées : ${applied.join(', ')}` : '✔ Base à jour (aucune migration en attente).');
console.log(`  Base : ${config.databasePath}`);
