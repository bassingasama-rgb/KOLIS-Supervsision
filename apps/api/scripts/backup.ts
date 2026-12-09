/**
 * Sauvegarde cohérente de la base (VACUUM INTO, à chaud) dans BACKUP_DIR.
 * Les fichiers privés (KYC, pièces jointes) sont déjà chiffrés : sauvegardez aussi
 * STORAGE_DIR et conservez les clés (DATA_ENCRYPTION_KEY, HMAC_KEY) À PART.
 * Restauration : arrêter l'API, remplacer le fichier de base par la sauvegarde.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../src/config.ts';
import { openDatabase } from '../src/db/database.ts';

mkdirSync(config.backupDir, { recursive: true });
const d = openDatabase(config.databasePath);
const target = join(config.backupDir, `kolis-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
d.raw.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
d.close();
console.log(`✔ Sauvegarde : ${target}`);
