/**
 * Affiche la boîte d'envoi locale (e-mails/SMS non expédiés faute de fournisseur
 * configuré). Utile en développement pour lire les codes de vérification.
 */
import { config } from '../src/config.ts';
import { openDatabase } from '../src/db/database.ts';

const d = openDatabase(config.databasePath);
const rows = d.all<{ channel: string; recipient: string; subject: string | null; body: string; status: string; created_at: string }>(
  'SELECT channel, recipient, subject, body, status, created_at FROM outbox_messages ORDER BY created_at DESC LIMIT 20'
);
if (!rows.length) console.log('Boîte d\'envoi vide.');
for (const r of rows) {
  console.log(`— ${r.created_at} [${r.channel} → ${r.recipient}] (${r.status})${r.subject ? ` ${r.subject}` : ''}\n${r.body}\n`);
}
