/**
 * Récupération du compte propriétaire (Super Admin) : mot de passe oublié ou
 * téléphone de double authentification perdu.
 *
 *   npm run admin:recover-owner
 *
 * À exécuter SUR LE SERVEUR, par une personne disposant de l'accès à la base.
 * Effets : nouveau mot de passe, MFA réinitialisée (reconfiguration imposée à la
 * prochaine connexion), sessions révoquées, entrée « OWNER_ACCESS_RECOVERED »
 * dans le journal d'audit. Aucune route HTTP n'offre cette opération.
 *
 * Mode non interactif : KOLIS_OWNER_EMAIL, KOLIS_OWNER_PASSWORD et
 * KOLIS_RECOVERY_REASON fournis par l'environnement d'exécution (jamais dans le dépôt).
 */
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { config } from '../src/config.ts';
import { openDatabase } from '../src/db/database.ts';
import { recoverOwner } from '../src/modules/admin/ownerSetup.ts';
import { askHidden } from './prompt.ts';

async function main() {
  openDatabase(config.databasePath);
  let email = process.env.KOLIS_OWNER_EMAIL;
  let password = process.env.KOLIS_OWNER_PASSWORD;
  let reason = process.env.KOLIS_RECOVERY_REASON;
  if (!email || !password || !reason) {
    const rl = createInterface({ input: stdin, output: stdout });
    console.log('KOLIS SUPERVISION ADMIN — récupération du compte propriétaire\n');
    console.log('Le mot de passe sera remplacé, la double authentification réinitialisée et toutes les sessions révoquées.\n');
    email ??= (await rl.question('E-mail du propriétaire (confirmation) : ')).trim();
    reason ??= (await rl.question('Motif (journalisé) : ')).trim();
    rl.close();
    if (!password) {
      password = await askHidden('Nouveau mot de passe (≥ 14 caractères, lettres et chiffres) : ');
      const confirm = await askHidden('Confirmation : ');
      if (password !== confirm) {
        console.error('✖ Les mots de passe ne correspondent pas.');
        process.exit(1);
      }
    }
  }
  try {
    const r = recoverOwner({ email, password, reason });
    console.log(`✔ Accès du propriétaire ${r.email} réinitialisé (${r.revokedSessions} session(s) révoquée(s)).`);
    console.log('  À la prochaine connexion, la double authentification devra être reconfigurée.');
  } catch (e) {
    const err = e as { issues?: Array<{ path: string[]; message: string }>; message: string };
    if (err.issues) for (const i of err.issues) console.error(`✖ ${i.path.join('.')} : ${i.message}`);
    else console.error(`✖ ${err.message}`);
    process.exit(1);
  }
}

await main();
