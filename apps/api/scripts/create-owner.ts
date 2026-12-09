/**
 * Procédure d'installation : création du premier propriétaire (Super Admin).
 *
 *   npm run admin:create-owner
 *
 * Interactive par défaut. Mode non interactif (déploiement automatisé) :
 * KOLIS_OWNER_EMAIL, KOLIS_OWNER_NAME, KOLIS_OWNER_PASSWORD — à fournir par
 * l'environnement d'exécution, JAMAIS dans le dépôt.
 * La double authentification (TOTP) est imposée à la première connexion.
 */
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { askHidden } from './prompt.ts';
import { config } from '../src/config.ts';
import { openDatabase } from '../src/db/database.ts';
import { seedReferenceData } from '../src/db/seed.ts';
import { createOwner, ownerExists } from '../src/modules/admin/ownerSetup.ts';

async function main() {
  openDatabase(config.databasePath);
  seedReferenceData();
  if (ownerExists()) {
    console.error('✖ Un propriétaire existe déjà. Opération refusée.');
    process.exit(1);
  }
  let email = process.env.KOLIS_OWNER_EMAIL;
  let fullName = process.env.KOLIS_OWNER_NAME;
  let password = process.env.KOLIS_OWNER_PASSWORD;
  if (!email || !fullName || !password) {
    const rl = createInterface({ input: stdin, output: stdout });
    console.log('KOLIS SUPERVISION ADMIN — création du compte propriétaire (Super Admin)\n');
    email ??= (await rl.question('E-mail : ')).trim();
    fullName ??= (await rl.question('Nom complet : ')).trim();
    rl.close();
    if (!password) {
      password = await askHidden('Mot de passe (≥ 14 caractères, lettres et chiffres) : ');
      const confirm = await askHidden('Confirmation : ');
      if (password !== confirm) {
        console.error('✖ Les mots de passe ne correspondent pas.');
        process.exit(1);
      }
    }
  }
  try {
    const owner = createOwner({ email, fullName, password });
    console.log(`✔ Propriétaire créé : ${owner.email}`);
    console.log('  Connectez-vous à KOLIS SUPERVISION ADMIN : la double authentification sera configurée à la première connexion.');
  } catch (e) {
    const err = e as { issues?: Array<{ path: string[]; message: string }>; message: string };
    if (err.issues) for (const i of err.issues) console.error(`✖ ${i.path.join('.')} : ${i.message}`);
    else console.error(`✖ ${err.message}`);
    process.exit(1);
  }
}

await main();
