/**
 * Point d'entrée du backend central : base, données de référence, HTTP.
 */
import { config } from './config.ts';
import { openDatabase } from './db/database.ts';
import { seedReferenceData } from './db/seed.ts';
import { createApp } from './app.ts';
import { loadConfiguredNetworks } from './chains/registry.ts';
import { verifyBscTokenDecimals } from './chains/bsc/client.ts';
import { startWorkers, stopWorkers } from './workers/index.ts';

openDatabase(config.databasePath);
seedReferenceData();

// Réseaux de TEST uniquement (le chargement refuse toute configuration mainnet).
const networks = loadConfiguredNetworks();
for (const n of networks) console.log(`[kolis-api] réseau ${n.id} (${n.label}) — séquestre ${n.escrowAddress ?? 'non déployé'}${n.signerKey ? '' : ' — signataire absent : paiements désactivés'}`);
for (const n of networks) {
  // TRON : contrôle non encore implémenté (statut NOT_CHECKED affiché en supervision technique).
  if (n.family !== 'BSC') {
    for (const t of Object.values(n.tokens)) if (t) t.decimalsCheck = { status: 'NOT_CHECKED', onchain: null, detail: 'Contrôle des décimales TRON non implémenté.' };
    continue;
  }
  await verifyBscTokenDecimals(n);
  for (const t of Object.values(n.tokens)) {
    if (t?.decimalsCheck && t.decimalsCheck.status !== 'OK') console.error(`[kolis-api] ${n.id} — ${t.decimalsCheck.status} — ${t.decimalsCheck.detail}${t.decimalsCheck.status === 'MISMATCH' ? ' Paiements suspendus pour ce jeton.' : ''}`);
  }
}
if (!networks.length) console.log('[kolis-api] aucun réseau blockchain chargé (KOLIS_NETWORKS vide) : paiements stablecoin indisponibles.');

const app = createApp();
const server = app.listen(config.port, config.host, () => {
  console.log(`[kolis-api] ${config.env} — http://${config.host}:${config.port}`);
  console.log(`[kolis-api] origines autorisées : web ${config.webOrigin}, admin ${config.adminOrigin}`);
  startWorkers();
});

function shutdown(signal: string) {
  console.log(`[kolis-api] arrêt (${signal})`);
  stopWorkers();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
