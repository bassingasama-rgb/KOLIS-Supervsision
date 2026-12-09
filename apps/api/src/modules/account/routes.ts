/**
 * Profil et paramètres de l'utilisateur KOLIS-BF.
 * L'e-mail et le téléphone ne se modifient pas ici (ils sont vérifiés et servent
 * à la récupération de compte) ; nom et prénom deviennent non modifiables une fois
 * l'identité vérifiée (cohérence avec le KYC).
 */
import { Router } from 'express';
import { z } from 'zod';
import { db, nowIso, type Param } from '../../db/database.ts';
import { conflict } from '../../lib/errors.ts';
import { audit } from '../../lib/audit.ts';
import { clientIp, validate } from '../../http/core.ts';
import { MAIN_CITIES } from '@kolis/shared';
import { currentUser, requireUser, serializeUser, type UserRow } from '../auth/userSession.ts';

export const router = Router();
router.use(requireUser);

function profileOf(userId: string) {
  const p = db().one<Record<string, unknown>>('SELECT * FROM user_profiles WHERE user_id = ?', userId);
  return p
    ? { displayName: p.display_name, bio: p.bio, city: p.city, countryCode: p.country_code, notifyEmail: p.notify_email === 1, language: p.language }
    : null;
}

router.get('/', (req, res) => {
  const u = currentUser(req);
  res.json({ user: serializeUser(u.row), profile: profileOf(u.id) });
});

const updateSchema = z.object({
  firstName: z.string().trim().min(1).max(80).optional(),
  lastName: z.string().trim().min(1).max(80).optional(),
  displayName: z.string().trim().min(2).max(60).optional(),
  bio: z.string().trim().max(600).nullable().optional(),
  city: z.string().trim().max(80).nullable().optional(),
  countryCode: z.string().trim().length(2).toUpperCase().nullable().optional(),
  notifyEmail: z.boolean().optional()
});

router.patch('/', (req, res) => {
  const u = currentUser(req);
  const input = validate(updateSchema, req.body);
  const nameChange = (input.firstName && input.firstName !== u.row.first_name) || (input.lastName && input.lastName !== u.row.last_name);
  if (nameChange && ['PENDING', 'IN_REVIEW', 'APPROVED'].includes(u.row.kyc_status)) {
    throw conflict('NAME_LOCKED', 'Votre nom ne peut plus être modifié pendant ou après la vérification d\'identité. Contactez le support.');
  }
  const now = nowIso();
  db().tx(() => {
    if (nameChange) {
      db().update('users', { first_name: input.firstName ?? u.row.first_name, last_name: input.lastName ?? u.row.last_name, updated_at: now }, 'id = ?', u.id);
    }
    const p: Record<string, Param> = { updated_at: now };
    if (input.displayName !== undefined) p.display_name = input.displayName;
    if (input.bio !== undefined) p.bio = input.bio;
    if (input.city !== undefined) p.city = input.city;
    if (input.countryCode !== undefined) p.country_code = input.countryCode;
    if (input.notifyEmail !== undefined) p.notify_email = input.notifyEmail ? 1 : 0;
    db().update('user_profiles', p, 'user_id = ?', u.id);
    audit({ actorType: 'USER', actorId: u.id, action: 'PROFILE_UPDATED', resourceType: 'USER', resourceId: u.id, newValue: { fields: Object.keys(input) }, ip: clientIp(req) });
  });
  const row = db().one<UserRow>('SELECT * FROM users WHERE id = ?', u.id)!;
  res.json({ user: serializeUser(row), profile: profileOf(u.id) });
});

router.get('/cities', (_req, res) => {
  res.json({ cities: MAIN_CITIES });
});
