/**
 * Administrateurs de DÉMONSTRATION pour KOLIS SUPERVISION ADMIN (un par rôle).
 *
 *   windows\DEMO-ADMINS-KOLIS.cmd     (ou : node scripts/kolis-local.mjs demo-admins)
 *
 * Aucun contournement : seul le PROPRIÉTAIRE peut créer des administrateurs. Le script
 * lui demande son e-mail, son mot de passe, puis deux codes de son application
 * d'authentification (connexion, puis validation renforcée avec le code SUIVANT,
 * l'anti-rejeu interdisant de réutiliser un code). Il appelle ensuite la vraie route
 * POST /admin-api/team/admins. Chaque administrateur reçoit un mot de passe PROVISOIRE
 * généré par le serveur ; MFA et nouveau mot de passe sont imposés à sa première connexion.
 */
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { askHidden } from '../../apps/api/scripts/prompt.ts';
import { Client, assertApiUp, errorText, randomDigits, saveCredentials } from './lib.ts';

await assertApiUp();
const rl = createInterface({ input: stdin, output: stdout, terminal: stdin.isTTY });
// File d'attente de lignes : fonctionne aussi quand les réponses arrivent d'un
// coup (entrée redirigée), cas où `rl.question` perdrait les lignes déjà lues.
const pending: string[] = [];
const waiting: ((line: string | null) => void)[] = [];
let closed = false;
rl.on('line', (line) => (waiting.length ? waiting.shift()!(line) : pending.push(line)));
rl.on('close', () => {
  closed = true;
  while (waiting.length) waiting.shift()!(null);
});
const question = async (q: string): Promise<string> => {
  stdout.write(q);
  const line = pending.length ? pending.shift()! : closed ? null : await new Promise<string | null>((r) => waiting.push(r));
  if (!stdin.isTTY) stdout.write('\n');
  if (line === null) {
    console.error('\n✖ Saisie interrompue : aucune réponse reçue.');
    process.exit(1);
  }
  return line.trim();
};

console.log('KOLIS SUPERVISION ADMIN — création d\'administrateurs de DÉMONSTRATION');
console.log('Authentification du propriétaire (Super Admin) requise.\n');
const email = process.env.KOLIS_OWNER_EMAIL ?? (await question('E-mail du propriétaire : '));
rl.pause();
const password = process.env.KOLIS_OWNER_PASSWORD ?? (await askHidden('Mot de passe : '));
rl.resume();

const owner = new Client('admin');
const login = await owner.post('/admin-api/auth/login', { email, password });
if (login.status !== 200) {
  console.error(`✖ Connexion refusée : ${errorText(login.body)}`);
  process.exit(1);
}
if (login.body.next === 'MFA_SETUP') {
  console.error('✖ La double authentification du propriétaire n\'est pas encore configurée : connectez-vous une première fois à http://localhost:5174.');
  process.exit(1);
}
const mfa = await owner.post('/admin-api/auth/mfa/verify', { code: await question('Code de l\'application d\'authentification : ') });
if (mfa.status !== 200) {
  console.error(`✖ Code refusé : ${errorText(mfa.body)}`);
  process.exit(1);
}
console.log('Validation renforcée : attendez que le code change (≤ 30 s), puis saisissez le NOUVEAU code.');
const step = await owner.post('/admin-api/auth/step-up', { code: await question('Nouveau code : ') });
if (step.status !== 200) {
  console.error(`✖ Validation renforcée refusée : ${errorText(step.body)}`);
  process.exit(1);
}
rl.close();

const roles = (await owner.get('/admin-api/team/roles')).body.roles as Array<{ id: string; key: string; name: string }>;
const wanted = ['kyc', 'disputes', 'transactions', 'marketplace', 'support'];
const tag = randomDigits(4);
const created: string[] = [];
for (const key of wanted) {
  const role = roles.find((r) => r.key === key);
  if (!role) continue;
  const adminEmail = `demo.admin-${key}.${tag}@demo.kolis.local`;
  const res = await owner.post('/admin-api/team/admins', { email: adminEmail, fullName: `Démo — ${role.name}`, roleIds: [role.id] });
  if (res.status !== 201) {
    console.error(`✖ ${role.name} : ${errorText(res.body)}`);
    continue;
  }
  console.log(`✔ ${role.name} : ${adminEmail}  — mot de passe provisoire : ${res.body.temporaryPassword}`);
  created.push(`Administrateur ${role.name} : ${adminEmail} / mot de passe PROVISOIRE ${res.body.temporaryPassword} (MFA et nouveau mot de passe à la 1re connexion)`);
}
await owner.post('/admin-api/auth/logout');
if (created.length) {
  const file = saveCredentials(created);
  console.log(`\n${created.length} administrateur(s) de démonstration créé(s), journalisés dans l'audit. Identifiants notés dans ${file}.`);
  console.log('À la première connexion de chacun : configuration MFA puis nouveau mot de passe (obligatoires).');
} else process.exitCode = 1;
