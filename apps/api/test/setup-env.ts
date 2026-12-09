/**
 * Environnement de test : chargé AVANT tout module applicatif (--import).
 * Base en mémoire, stockage temporaire, clés éphémères, codes exposés.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = ':memory:';
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'kolis-test-storage-'));
process.env.BACKUP_DIR = mkdtempSync(join(tmpdir(), 'kolis-test-backup-'));
process.env.DEV_EXPOSE_CODES = 'true';
process.env.KOLIS_NETWORKS = '';
