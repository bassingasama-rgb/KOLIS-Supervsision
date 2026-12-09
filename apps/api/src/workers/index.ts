/**
 * Tâches de fond du backend central.
 *
 *  - indexeur de chaîne : lit les événements du séquestre de chaque réseau chargé
 *    (BSC : par blocs confirmés ; TRON : événements confirmés de TronGrid) et les
 *    applique via le module de règlement (idempotent) — c'est la reprise automatique
 *    si un utilisateur ne soumet jamais son hash ;
 *  - distribution des événements métier (outbox transactionnelle) avec reprise ;
 *  - maintenance : expiration des commandes impayées, activation des adresses de
 *    réception arrivées au terme de leur délai.
 *
 * Chaque tâche est isolée : une erreur (RPC indisponible…) est journalisée et la
 * tâche est retentée au tour suivant, sans arrêter les autres.
 */
import { db, nowIso } from '../db/database.ts';
import { config } from '../config.ts';
import { allNetworks, type NetworkRuntime } from '../chains/registry.ts';
import { fetchEscrowLogs, latestBlock } from '../chains/bsc/client.ts';
import { fetchEscrowEventsTron } from '../chains/tron/client.ts';
import { ingestEscrowLogs, processPendingEscrowEvents } from '../modules/orders/settlement.ts';
import { expireUnpaidOrders } from '../modules/orders/routes.ts';
import { activateDueAddresses } from '../modules/wallets/routes.ts';
import { dispatchDomainEvents } from './dispatcher.ts';

/** Taille maximale d'une plage de blocs par requête getLogs (limite usuelle des RPC publics). */
const BSC_BLOCK_RANGE = 2_000n;

interface TaskState {
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  runs: number;
}

const state = new Map<string, TaskState>();
const timers: NodeJS.Timeout[] = [];
const running = new Set<string>();

async function run(name: string, fn: () => Promise<unknown> | unknown): Promise<void> {
  if (running.has(name)) return; // pas de chevauchement d'une même tâche
  running.add(name);
  const s = state.get(name) ?? { lastRunAt: null, lastSuccessAt: null, lastError: null, runs: 0 };
  s.lastRunAt = nowIso();
  s.runs++;
  try {
    await fn();
    s.lastSuccessAt = s.lastRunAt;
    s.lastError = null;
  } catch (e) {
    s.lastError = (e as Error).message.slice(0, 500);
    if (!config.isTest) console.error(`[worker:${name}] ${s.lastError}`);
  } finally {
    state.set(name, s);
    running.delete(name);
  }
}

function saveCursor(networkId: string, last: bigint | number, error: string | null) {
  db().run(
    'INSERT INTO indexer_cursors (network_id, last_block, updated_at, last_error) VALUES (?, ?, ?, ?) ON CONFLICT(network_id) DO UPDATE SET last_block = excluded.last_block, updated_at = excluded.updated_at, last_error = excluded.last_error',
    networkId,
    Number(last),
    nowIso(),
    error
  );
}

function cursorOf(networkId: string): number | null {
  return db().one<{ last_block: number }>('SELECT last_block FROM indexer_cursors WHERE network_id = ?', networkId)?.last_block ?? null;
}

/**
 * BSC : indexe jusqu'au dernier bloc CONFIRMÉ (tête − confirmations + 1).
 * Retourne le nombre de nouveaux journaux enregistrés.
 */
export async function indexBscNetwork(n: NetworkRuntime): Promise<number> {
  const head = await latestBlock(n);
  const safe = head - BigInt(n.confirmations) + 1n;
  let from = BigInt(cursorOf(n.id) ?? Math.max(0, n.escrowDeployBlock - 1)) + 1n;
  if (from > head + 1n) {
    // Chaîne plus courte que le dernier bloc indexé : elle a été réinitialisée. On ne
    // devine rien : l'erreur est visible dans la supervision technique.
    throw new Error(`Curseur d'indexation (bloc ${from - 1n}) au-delà de la tête de la chaîne (bloc ${head}) : la chaîne « ${n.id} » a été réinitialisée. Redéployez les contrats ou restaurez l'état de la chaîne.`);
  }
  let added = 0;
  try {
    while (from <= safe) {
      const to = from + BSC_BLOCK_RANGE - 1n < safe ? from + BSC_BLOCK_RANGE - 1n : safe;
      const logs = await fetchEscrowLogs(n, from, to);
      added += ingestEscrowLogs(n, logs);
      saveCursor(n.id, to, null);
      from = to + 1n;
    }
  } catch (e) {
    saveCursor(n.id, from - 1n, (e as Error).message.slice(0, 500));
    throw e;
  }
  processPendingEscrowEvents(n); // reprise des événements dont l'application avait échoué
  return added;
}

/**
 * TRON : le curseur conserve l'horodatage (ms) du dernier événement confirmé lu
 * (TronGrid pagine par horodatage). Les doublons de la borne sont neutralisés par
 * l'unicité (réseau, transaction, index).
 */
export async function indexTronNetwork(n: NetworkRuntime): Promise<number> {
  const since = cursorOf(n.id) ?? 0;
  try {
    const { logs, lastTimestamp } = await fetchEscrowEventsTron(n, since);
    const added = ingestEscrowLogs(n, logs);
    saveCursor(n.id, lastTimestamp, null);
    processPendingEscrowEvents(n);
    return added;
  } catch (e) {
    saveCursor(n.id, since, (e as Error).message.slice(0, 500));
    throw e;
  }
}

export async function indexAllNetworks(): Promise<void> {
  for (const n of allNetworks()) {
    if (!n.escrowAddress) continue;
    await run(`indexer:${n.id}`, () => (n.family === 'BSC' ? indexBscNetwork(n) : indexTronNetwork(n)));
  }
}

export function runMaintenance(): { expired: number; activated: number } {
  return { expired: expireUnpaidOrders(), activated: activateDueAddresses() };
}

export function startWorkers(): void {
  if (timers.length) return;
  timers.push(setInterval(() => void run('events', dispatchDomainEvents), config.workerIntervalMs));
  timers.push(setInterval(() => void run('maintenance', runMaintenance), 60_000));
  timers.push(setInterval(() => void indexAllNetworks(), config.chainPollIntervalMs));
  for (const t of timers) t.unref();
  void run('maintenance', runMaintenance);
  void indexAllNetworks();
}

export function stopWorkers(): void {
  for (const t of timers.splice(0)) clearInterval(t);
}

export function workerStatus() {
  return {
    started: timers.length > 0,
    tasks: [...state.entries()].map(([name, s]) => ({ name, ...s }))
  };
}
