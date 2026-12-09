/**
 * Point d'entrée du backend central : base, données de référence, HTTP.
 */
import { config } from './config.ts';
import { openDatabase } from './db/database.ts';
import { seedReferenceData } from './db/seed.ts';
import { createApp } from './app.ts';

openDatabase(config.databasePath);
seedReferenceData();

const app = createApp();
const server = app.listen(config.port, config.host, () => {
  console.log(`[kolis-api] ${config.env} — http://${config.host}:${config.port}`);
  console.log(`[kolis-api] origines autorisées : web ${config.webOrigin}, admin ${config.adminOrigin}`);
});

function shutdown(signal: string) {
  console.log(`[kolis-api] arrêt (${signal})`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
