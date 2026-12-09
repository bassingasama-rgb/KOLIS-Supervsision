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
