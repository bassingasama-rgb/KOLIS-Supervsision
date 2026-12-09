/**
 * Chaîne locale recréée : l'indexation ne doit ni ignorer en silence les événements
 * du nouveau séquestre, ni reprendre au-delà de la tête de la nouvelle chaîne.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type TestServer } from './helpers.ts';
import { setupLocalBsc } from './chain.ts';
import { registerNetwork, unregisterAllNetworks } from '../src/chains/registry.ts';
import { indexBscNetwork } from '../src/workers/index.ts';
import { db } from '../src/db/database.ts';

let srv: TestServer;
before(async () => {
  srv = await startServer();
  unregisterAllNetworks();
});
after(() => srv.close());

const cursor = (id: string) => db().one<{ last_block: number; last_error: string | null }>('SELECT last_block, last_error FROM indexer_cursors WHERE network_id = ?', id);

test('nouveau contrat de séquestre : le curseur repart du bloc de déploiement', async () => {
  const net = await setupLocalBsc();
  await indexBscNetwork(net);
  db().run('UPDATE indexer_cursors SET last_block = 500 WHERE network_id = ?', net.id);
  // Même réseau, séquestre différent (chaîne locale recréée puis redéployée).
  registerNetwork({ ...net, escrowAddress: '0x' + '42'.repeat(20), escrowDeployBlock: 7 });
  const c = cursor(net.id)!;
  assert.equal(c.last_block, 6);
  assert.match(c.last_error ?? '', /Contrat de séquestre remplacé/);
  // Le réseau d'origine est réenregistré pour ne pas perturber la suite.
  registerNetwork(net);
});

test('curseur au-delà de la tête (chaîne réinitialisée, même adresse) : erreur explicite, aucune lecture', async () => {
  const net = await setupLocalBsc();
  db().run(
    'INSERT INTO indexer_cursors (network_id, last_block, updated_at) VALUES (?, 1000000, ?) ON CONFLICT(network_id) DO UPDATE SET last_block = 1000000',
    net.id,
    new Date().toISOString()
  );
  await assert.rejects(indexBscNetwork(net), /au-delà de la tête de la chaîne/);
});
