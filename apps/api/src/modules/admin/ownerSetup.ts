/**
 * Création contrôlée du PREMIER propriétaire (Super Admin).
 *
 * Utilisé uniquement par la commande serveur `npm run admin:create-owner` (et par
 * les tests). Aucune route HTTP n'appelle cette fonction : il n'existe aucune
 * inscription administrateur publique. Refuse s'il existe déjà un propriétaire
 * (contrainte d'unicité en base en plus de cette vérification).
 */
import { z } from 'zod';
import { db, newId, nowIso } from '../../db/database.ts';
import { hashPassword } from '../../lib/crypto.ts';
import { audit } from '../../lib/audit.ts';
import { passwordSchema } from '../auth/routes.ts';

export const ownerInputSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  fullName: z.string().trim().min(3).max(120),
  password: passwordSchema.refine((p) => p.length >= 14, 'Au moins 14 caractères pour le compte propriétaire.')
});

export function ownerExists(): boolean {
  return !!db().one('SELECT 1 FROM administrators WHERE is_owner = 1');
}

export function createOwner(input: z.input<typeof ownerInputSchema>): { id: string; email: string } {
  const data = ownerInputSchema.parse(input);
  if (ownerExists()) throw new Error('Un propriétaire existe déjà. Cette procédure ne peut être utilisée qu\'une seule fois.');
  if (db().one('SELECT 1 FROM administrators WHERE email = ?', data.email)) throw new Error('Cette adresse e-mail est déjà utilisée par un administrateur.');
  const id = newId();
  const now = nowIso();
  db().tx(() => {
    db().insert('administrators', {
      id,
      email: data.email,
      full_name: data.fullName,
      password_hash: hashPassword(data.password),
      is_owner: 1,
      status: 'ACTIVE',
      created_at: now,
      updated_at: now
    });
    audit({ actorType: 'SYSTEM', actorLabel: 'cli:create-owner', action: 'OWNER_CREATED', resourceType: 'ADMINISTRATOR', resourceId: id, newValue: { email: data.email } });
  });
  return { id, email: data.email };
}

export const ownerRecoverySchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: ownerInputSchema.shape.password,
  reason: z.string().trim().min(10, 'Motif obligatoire (10 caractères minimum).').max(500)
});

/**
 * Récupération du compte propriétaire (mot de passe ou téléphone MFA perdus).
 *
 * Utilisé uniquement par la commande serveur `npm run admin:recover-owner` : aucune
 * route HTTP ne l'expose. L'accès au serveur et à la base constitue la racine de
 * confiance, comme pour la création du propriétaire. L'e-mail du propriétaire doit
 * être confirmé ; le mot de passe est remplacé, la double authentification est
 * réinitialisée (reconfiguration imposée à la prochaine connexion), toutes les
 * sessions sont révoquées et l'opération est inscrite au journal d'audit.
 */
export function recoverOwner(input: z.input<typeof ownerRecoverySchema>): { id: string; email: string; revokedSessions: number } {
  const data = ownerRecoverySchema.parse(input);
  const owner = db().one<{ id: string; email: string }>('SELECT id, email FROM administrators WHERE is_owner = 1');
  if (!owner) throw new Error('Aucun propriétaire n\'existe. Utilisez « npm run admin:create-owner ».');
  if (owner.email.toLowerCase() !== data.email) throw new Error('L\'adresse e-mail ne correspond pas au compte propriétaire.');
  const now = nowIso();
  let revoked = 0;
  db().tx(() => {
    db().run(
      "UPDATE administrators SET password_hash = ?, status = 'ACTIVE', must_change_password = 0, mfa_enabled = 0, mfa_secret_enc = NULL, mfa_last_step = NULL, recovery_codes = '[]', failed_login_count = 0, locked_until = NULL, updated_at = ? WHERE id = ?",
      hashPassword(data.password),
      now,
      owner.id
    );
    revoked = Number(db().run('UPDATE admin_sessions SET revoked_at = ? WHERE admin_id = ? AND revoked_at IS NULL', now, owner.id).changes);
    audit({ actorType: 'SYSTEM', actorLabel: 'cli:recover-owner', action: 'OWNER_ACCESS_RECOVERED', resourceType: 'ADMINISTRATOR', resourceId: owner.id, newValue: { revokedSessions: revoked, mfaReset: true }, justification: data.reason });
  });
  return { id: owner.id, email: owner.email, revokedSessions: revoked };
}
