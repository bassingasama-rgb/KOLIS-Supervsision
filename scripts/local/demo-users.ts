/**
 * Comptes de DÉMONSTRATION KOLIS-BF : un acheteur et un vendeur.
 *
 *   windows\DEMO-USERS-KOLIS.cmd      (ou : node scripts/kolis-local.mjs demo-users)
 *
 * Parcours réel de l'API démarrée : inscription → vérification e-mail et téléphone
 * (codes exposés par l'API en développement uniquement, DEV_EXPOSE_CODES=true) →
 * dossier KYC avec des images de démonstration. Le KYC reste « En attente » : sa
 * validation se fait dans KOLIS SUPERVISION ADMIN, comme pour un vrai compte.
 * Les comptes sont marqués is_demo = 1 (badge « Démo » dans l'administration).
 * Mots de passe aléatoires, affichés une fois et notés dans kolis-local/comptes-demo.txt.
 */
import { config } from '../../apps/api/src/config.ts';
import { db, openDatabase } from '../../apps/api/src/db/database.ts';
import { Client, assertApiUp, demoPng, errorText, randomDigits, randomPassword, saveCredentials } from './lib.ts';

await assertApiUp();
openDatabase(config.databasePath);

const tag = randomDigits(4);
const created: string[] = [];
for (const role of [
  { label: 'Acheteur', key: 'acheteur' },
  { label: 'Vendeur', key: 'vendeur' }
]) {
  const c = new Client('web');
  const email = `demo.${role.key}.${tag}@demo.kolis.local`;
  const phone = `+22670${randomDigits(6)}`;
  const password = randomPassword();
  const r = await c.post('/api/auth/register', {
    email,
    phone,
    firstName: 'Démo',
    lastName: role.label,
    password,
    passwordConfirm: password,
    acceptTerms: true
  });
  if (r.status !== 201) {
    console.error(`✖ Inscription ${role.label} refusée : ${errorText(r.body)}`);
    process.exit(1);
  }
  const codes = r.body.devCodes as { email?: string; phone?: string } | undefined;
  if (!codes?.email || !codes?.phone) {
    console.error('✖ Codes de vérification non exposés : DEV_EXPOSE_CODES=true est requis dans apps/api/.env (développement local).');
    process.exit(1);
  }
  for (const [channel, code] of [
    ['EMAIL', codes.email],
    ['PHONE', codes.phone]
  ] as const) {
    const v = await c.post('/api/auth/verify', { channel, code });
    if (v.status !== 200) {
      console.error(`✖ Vérification ${channel} : ${errorText(v.body)}`);
      process.exit(1);
    }
  }
  const userId = r.body.user.id as string;
  db().run('UPDATE users SET is_demo = 1 WHERE id = ?', userId);

  const kyc = await c.post('/api/kyc/submissions', {
    firstName: 'Démo',
    lastName: role.label,
    birthDate: '1990-01-01',
    countryCode: 'BF',
    address: 'Adresse de démonstration, Ouagadougou',
    documentType: 'NATIONAL_ID',
    documentNumber: `DEMO${randomDigits(8)}`,
    documentExpiry: `${new Date().getFullYear() + 5}-12-31`,
    front: demoPng('recto'),
    back: demoPng('verso'),
    selfie: demoPng('selfie')
  });
  const kycState = kyc.status === 201 || kyc.status === 200 ? 'dossier KYC déposé (en attente de validation dans l\'administration)' : `KYC non déposé : ${errorText(kyc.body)}`;
  console.log(`✔ ${role.label} de démonstration : ${email}`);
  console.log(`    mot de passe : ${password}`);
  console.log(`    e-mail et téléphone vérifiés ; ${kycState}`);
  created.push(`${role.label} : ${email} / ${password} (téléphone ${phone})`);
}
const file = saveCredentials(created);
console.log(`\nIdentifiants notés dans ${file} (fichier local, ignoré par Git).`);
console.log('Étape suivante : validez les deux KYC dans KOLIS SUPERVISION ADMIN (menu KYC), puis suivez docs/TEST_GUIDE_LOCAL.md.');
