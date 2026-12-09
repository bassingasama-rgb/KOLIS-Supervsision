/**
 * Authentification des utilisateurs de KOLIS-BF : inscription, vérification
 * e-mail / téléphone, connexion (avec MFA facultative), déconnexion, récupération
 * de compte, changement de mot de passe, gestion des sessions.
 */
import { Router } from 'express';
import { z } from 'zod';
import { addMinutes, db, newId, nowIso } from '../../db/database.ts';
import { decrypt, encrypt, hashPassword, randomNumericCode, sha256Hex, verifyPassword } from '../../lib/crypto.ts';
import { badRequest, conflict, forbidden, unauthorized } from '../../lib/errors.ts';
import { hit } from '../../lib/rateLimit.ts';
import { sendMessage } from '../../lib/mailer.ts';
import { audit } from '../../lib/audit.ts';
import { emitEvent, notifyAdminsWithPermission } from '../../lib/events.ts';
import { generateTotpSecret, otpauthUri, verifyTotp } from '../../lib/totp.ts';
import { clientIp, validate } from '../../http/core.ts';
import { config } from '../../config.ts';
import {
  createUserSession,
  currentUser,
  endUserSession,
  requireUser,
  serializeUser,
  type UserRow
} from './userSession.ts';

export const router = Router();

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;
const CODE_TTL_MINUTES = 15;
const CODE_MAX_ATTEMPTS = 5;

/* ------------------------------------------------------------ Règles d'entrée */

export const passwordSchema = z
  .string()
  .min(10, 'Au moins 10 caractères.')
  .max(128)
  .refine((p) => /[a-zA-Z]/.test(p) && /\d/.test(p), 'Le mot de passe doit contenir des lettres et des chiffres.');

/** Téléphone au format international : +226 70 00 00 00 → +22670000000. */
export const phoneSchema = z
  .string()
  .transform((s) => s.replace(/[\s.\-()]/g, ''))
  .refine((s) => /^\+[1-9]\d{7,14}$/.test(s), 'Numéro au format international requis (ex. +226 70 00 00 00).');

const nameSchema = z.string().trim().min(1).max(80).refine((s) => !/[<>]/.test(s), 'Caractères non autorisés.');

const registerSchema = z
  .object({
    firstName: nameSchema,
    lastName: nameSchema,
    email: z.string().trim().toLowerCase().email().max(200),
    phone: phoneSchema,
    password: passwordSchema,
    passwordConfirm: z.string(),
    acceptTerms: z.literal(true, { errorMap: () => ({ message: 'Vous devez accepter les conditions d\'utilisation.' }) })
  })
  .refine((d) => d.password === d.passwordConfirm, { path: ['passwordConfirm'], message: 'Les mots de passe ne correspondent pas.' })
  .refine((d) => !d.password.toLowerCase().includes(d.email.split('@')[0]!.toLowerCase()), {
    path: ['password'],
    message: 'Le mot de passe ne doit pas contenir votre adresse e-mail.'
  });

/* ------------------------------------------------------- Codes de vérification */

type Channel = 'EMAIL' | 'PHONE';
type Purpose = 'VERIFY' | 'PASSWORD_RESET';

function issueCode(user: Pick<UserRow, 'id' | 'email' | 'phone' | 'first_name'>, channel: Channel, purpose: Purpose): string {
  const code = randomNumericCode(6);
  const now = nowIso();
  // Une nouvelle demande annule les codes précédents de même nature.
  db().run(
    'UPDATE verification_codes SET consumed_at = ? WHERE user_id = ? AND channel = ? AND purpose = ? AND consumed_at IS NULL',
    now,
    user.id,
    channel,
    purpose
  );
  db().insert('verification_codes', {
    id: newId(),
    user_id: user.id,
    channel,
    purpose,
    code_hash: sha256Hex(`${user.id}:${channel}:${purpose}:${code}`),
    expires_at: addMinutes(CODE_TTL_MINUTES),
    created_at: now
  });
  const label = purpose === 'VERIFY' ? 'Code de vérification' : 'Code de réinitialisation du mot de passe';
  const body = `Bonjour ${user.first_name},\n\nVotre ${label.toLowerCase()} KOLIS-BF est : ${code}\nIl expire dans ${CODE_TTL_MINUTES} minutes. Ne le communiquez à personne : KOLIS-BF ne vous le demandera jamais.`;
  if (channel === 'EMAIL') sendMessage({ channel: 'EMAIL', to: user.email, subject: `${label} KOLIS-BF`, body });
  else sendMessage({ channel: 'SMS', to: user.phone, body: `KOLIS-BF : ${label.toLowerCase()} ${code} (valable ${CODE_TTL_MINUTES} min).` });
  return code;
}

function consumeCode(userId: string, channel: Channel, purpose: Purpose, code: string): boolean {
  const row = db().one<{ id: string; code_hash: string; attempts: number; expires_at: string }>(
    `SELECT id, code_hash, attempts, expires_at FROM verification_codes
      WHERE user_id = ? AND channel = ? AND purpose = ? AND consumed_at IS NULL
      ORDER BY created_at DESC LIMIT 1`,
    userId,
    channel,
    purpose
  );
  if (!row || row.expires_at <= nowIso() || row.attempts >= CODE_MAX_ATTEMPTS) return false;
  if (row.code_hash !== sha256Hex(`${userId}:${channel}:${purpose}:${code}`)) {
    db().run('UPDATE verification_codes SET attempts = attempts + 1 WHERE id = ?', row.id);
    return false;
  }
  db().run('UPDATE verification_codes SET consumed_at = ? WHERE id = ?', nowIso(), row.id);
  return true;
}

/** En développement/test seulement (DEV_EXPOSE_CODES=true), les codes sont renvoyés pour faciliter les essais. */
function devCodes(codes: Record<string, string>): Record<string, string> | undefined {
  return config.devExposeCodes ? codes : undefined;
}

/* ------------------------------------------------------------------ Inscription */

router.post('/register', (req, res) => {
  hit(`register:${clientIp(req)}`, 10, 3_600_000);
  const input = validate(registerSchema, req.body);
  const d = db();
  if (d.one('SELECT 1 FROM users WHERE email = ?', input.email)) throw conflict('EMAIL_TAKEN', 'Un compte existe déjà avec cette adresse e-mail.');
  if (d.one('SELECT 1 FROM users WHERE phone = ?', input.phone)) throw conflict('PHONE_TAKEN', 'Un compte existe déjà avec ce numéro de téléphone.');

  const id = newId();
  const now = nowIso();
  const codes = d.tx(() => {
    d.insert('users', {
      id,
      email: input.email,
      phone: input.phone,
      first_name: input.firstName,
      last_name: input.lastName,
      password_hash: hashPassword(input.password),
      terms_accepted_at: now,
      created_at: now,
      updated_at: now
    });
    d.insert('user_profiles', { user_id: id, display_name: `${input.firstName} ${input.lastName.charAt(0)}.`, updated_at: now });
    const user = { id, email: input.email, phone: input.phone, first_name: input.firstName };
    const emailCode = issueCode(user, 'EMAIL', 'VERIFY');
    const phoneCode = issueCode(user, 'PHONE', 'VERIFY');
    audit({ actorType: 'USER', actorId: id, action: 'USER_REGISTERED', resourceType: 'USER', resourceId: id, newValue: { email: input.email }, ip: clientIp(req) });
    emitEvent({ type: 'USER_REGISTERED', aggregateType: 'USER', aggregateId: id, idempotencyKey: `register:${id}` });
    notifyAdminsWithPermission('users.view', {
      type: 'USER_REGISTERED',
      title: 'Nouvel utilisateur',
      body: `${input.firstName} ${input.lastName} vient de créer un compte.`,
      link: `/users/${id}`
    });
    return { email: emailCode, phone: phoneCode };
  });
  createUserSession(req, res, id);
  const row = d.one<UserRow>('SELECT * FROM users WHERE id = ?', id)!;
  res.status(201).json({ user: serializeUser(row), devCodes: devCodes(codes) });
});

const verifySchema = z.object({ channel: z.enum(['EMAIL', 'PHONE']), code: z.string().regex(/^\d{6}$/, 'Code à 6 chiffres.') });

router.post('/verify', requireUser, (req, res) => {
  const u = currentUser(req);
  hit(`verify:${u.id}`, 10, 900_000);
  const { channel, code } = validate(verifySchema, req.body);
  if (!consumeCode(u.id, channel, 'VERIFY', code)) throw badRequest('INVALID_CODE', 'Code incorrect ou expiré.');
  const col = channel === 'EMAIL' ? 'email_verified_at' : 'phone_verified_at';
  db().run(`UPDATE users SET ${col} = ?, updated_at = ? WHERE id = ?`, nowIso(), nowIso(), u.id);
  audit({ actorType: 'USER', actorId: u.id, action: `${channel}_VERIFIED`, resourceType: 'USER', resourceId: u.id, ip: clientIp(req) });
  res.json({ user: serializeUser(db().one<UserRow>('SELECT * FROM users WHERE id = ?', u.id)!) });
});

router.post('/verify/resend', requireUser, (req, res) => {
  const u = currentUser(req);
  const { channel } = validate(z.object({ channel: z.enum(['EMAIL', 'PHONE']) }), req.body);
  hit(`resend:${u.id}:${channel}`, 3, 900_000);
  const already = channel === 'EMAIL' ? u.row.email_verified_at : u.row.phone_verified_at;
  if (already) throw badRequest('ALREADY_VERIFIED', 'Ce canal est déjà vérifié.');
  const code = issueCode(u.row, channel, 'VERIFY');
  res.json({ sent: true, delivery: 'LOCAL_OUTBOX', devCodes: devCodes({ [channel.toLowerCase()]: code }) });
});

/* -------------------------------------------------------------------- Connexion */

const loginSchema = z.object({
  identifier: z.string().trim().min(3).max(200),
  password: z.string().min(1).max(200),
  totp: z.string().regex(/^\d{6}$/).optional()
});

function findByIdentifier(identifier: string): UserRow | undefined {
  const asEmail = identifier.toLowerCase();
  const asPhone = identifier.replace(/[\s.\-()]/g, '');
  return db().one<UserRow>('SELECT * FROM users WHERE email = ? OR phone = ?', asEmail, asPhone);
}

router.post('/login', (req, res) => {
  const ip = clientIp(req);
  hit(`login:${ip}`, 30, 900_000);
  const input = validate(loginSchema, req.body);
  const user = findByIdentifier(input.identifier);
  const now = nowIso();

  if (user?.locked_until && user.locked_until > now) {
    // Même réponse qu'un échec ordinaire tant que le mot de passe n'est pas prouvé.
    verifyPassword(input.password, null);
    throw unauthorized('Identifiants incorrects, ou compte temporairement verrouillé après plusieurs échecs.');
  }
  const ok = verifyPassword(input.password, user?.password_hash);
  if (!user || !ok) {
    if (user) {
      const failures = user.failed_login_count + 1;
      const lock = failures >= MAX_FAILED_LOGINS ? addMinutes(LOCK_MINUTES) : null;
      db().run('UPDATE users SET failed_login_count = ?, locked_until = ? WHERE id = ?', lock ? 0 : failures, lock, user.id);
      audit({ actorType: 'USER', actorId: user.id, action: 'LOGIN_FAILED', resourceType: 'USER', resourceId: user.id, result: 'FAILURE', ip, newValue: { locked: !!lock } });
    }
    throw unauthorized('Identifiants incorrects, ou compte temporairement verrouillé après plusieurs échecs.');
  }
  if (user.account_status === 'SUSPENDED') throw forbidden('Votre compte est suspendu. Contactez le support.', 'ACCOUNT_SUSPENDED');

  if (user.mfa_enabled === 1) {
    if (!input.totp) {
      res.status(200).json({ mfaRequired: true });
      return;
    }
    const step = verifyTotp(decrypt(user.mfa_secret_enc!), input.totp, user.mfa_last_step);
    if (step === null) throw unauthorized('Code de double authentification incorrect.');
    db().run('UPDATE users SET mfa_last_step = ? WHERE id = ?', step, user.id);
  }

  db().run('UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE id = ?', user.id);
  createUserSession(req, res, user.id);
  audit({ actorType: 'USER', actorId: user.id, action: 'LOGIN', resourceType: 'USER', resourceId: user.id, ip });
  res.json({ user: serializeUser(db().one<UserRow>('SELECT * FROM users WHERE id = ?', user.id)!) });
});

router.post('/logout', (req, res) => {
  endUserSession(req, res);
  res.json({ ok: true });
});

router.get('/me', requireUser, (req, res) => {
  const u = currentUser(req);
  const profile = db().one('SELECT display_name, bio, city, country_code, notify_email, language FROM user_profiles WHERE user_id = ?', u.id);
  const unread = db().one<{ n: number }>("SELECT COUNT(*) n FROM notifications WHERE recipient_type = 'USER' AND recipient_id = ? AND read_at IS NULL", u.id)!;
  res.json({ user: serializeUser(u.row), profile, unreadNotifications: unread.n });
});

/* ------------------------------------------------------- Récupération de compte */

router.post('/password/forgot', (req, res) => {
  hit(`forgot:${clientIp(req)}`, 10, 900_000);
  const { identifier } = validate(z.object({ identifier: z.string().trim().min(3).max(200) }), req.body);
  const user = findByIdentifier(identifier);
  let codes: Record<string, string> | undefined;
  if (user && user.account_status !== 'SUSPENDED') {
    hit(`forgot-user:${user.id}`, 3, 900_000);
    codes = { email: issueCode(user, 'EMAIL', 'PASSWORD_RESET') };
    if (user.phone_verified_at) codes.phone = issueCode(user, 'PHONE', 'PASSWORD_RESET');
    audit({ actorType: 'USER', actorId: user.id, action: 'PASSWORD_RESET_REQUESTED', resourceType: 'USER', resourceId: user.id, ip: clientIp(req) });
  }
  // Réponse identique que le compte existe ou non (pas d'énumération).
  res.json({ sent: true, message: 'Si un compte correspond, un code de réinitialisation a été émis.', devCodes: devCodes(codes ?? {}) });
});

const resetSchema = z
  .object({
    identifier: z.string().trim().min(3).max(200),
    channel: z.enum(['EMAIL', 'PHONE']).default('EMAIL'),
    code: z.string().regex(/^\d{6}$/),
    password: passwordSchema,
    passwordConfirm: z.string()
  })
  .refine((d) => d.password === d.passwordConfirm, { path: ['passwordConfirm'], message: 'Les mots de passe ne correspondent pas.' });

router.post('/password/reset', (req, res) => {
  hit(`reset:${clientIp(req)}`, 10, 900_000);
  const input = validate(resetSchema, req.body);
  const user = findByIdentifier(input.identifier);
  if (!user || !consumeCode(user.id, input.channel, 'PASSWORD_RESET', input.code)) throw badRequest('INVALID_CODE', 'Code incorrect ou expiré.');
  const now = nowIso();
  db().tx(() => {
    db().run('UPDATE users SET password_hash = ?, failed_login_count = 0, locked_until = NULL, updated_at = ? WHERE id = ?', hashPassword(input.password), now, user.id);
    // Toutes les sessions existantes sont fermées.
    db().run('UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', now, user.id);
    // Le code reçu prouve la possession du canal.
    const col = input.channel === 'EMAIL' ? 'email_verified_at' : 'phone_verified_at';
    db().run(`UPDATE users SET ${col} = COALESCE(${col}, ?) WHERE id = ?`, now, user.id);
    audit({ actorType: 'USER', actorId: user.id, action: 'PASSWORD_RESET', resourceType: 'USER', resourceId: user.id, ip: clientIp(req) });
  });
  sendMessage({ channel: 'EMAIL', to: user.email, subject: 'Mot de passe KOLIS-BF modifié', body: 'Votre mot de passe a été réinitialisé. Si vous n\'êtes pas à l\'origine de cette opération, contactez immédiatement le support.' });
  res.json({ ok: true });
});

const changeSchema = z
  .object({ currentPassword: z.string().min(1), password: passwordSchema, passwordConfirm: z.string() })
  .refine((d) => d.password === d.passwordConfirm, { path: ['passwordConfirm'], message: 'Les mots de passe ne correspondent pas.' });

router.post('/password/change', requireUser, (req, res) => {
  const u = currentUser(req);
  hit(`change-pw:${u.id}`, 5, 900_000);
  const input = validate(changeSchema, req.body);
  if (!verifyPassword(input.currentPassword, u.row.password_hash)) throw badRequest('WRONG_PASSWORD', 'Mot de passe actuel incorrect.');
  const now = nowIso();
  db().run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', hashPassword(input.password), now, u.id);
  db().run('UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND id <> ? AND revoked_at IS NULL', now, u.id, u.sessionId);
  audit({ actorType: 'USER', actorId: u.id, action: 'PASSWORD_CHANGED', resourceType: 'USER', resourceId: u.id, ip: clientIp(req) });
  res.json({ ok: true });
});

/* -------------------------------------------------------------------- Sessions */

router.get('/sessions', requireUser, (req, res) => {
  const u = currentUser(req);
  const rows = db().all<{ id: string; created_at: string; last_seen_at: string; ip: string; user_agent: string }>(
    "SELECT id, created_at, last_seen_at, ip, user_agent FROM user_sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY last_seen_at DESC",
    u.id,
    nowIso()
  );
  res.json({ sessions: rows.map((s) => ({ ...s, current: s.id === u.sessionId })) });
});

router.delete('/sessions/:id', requireUser, (req, res) => {
  const u = currentUser(req);
  const r = db().run('UPDATE user_sessions SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL', nowIso(), String(req.params.id), u.id);
  res.json({ revoked: r.changes });
});

router.post('/sessions/revoke-others', requireUser, (req, res) => {
  const u = currentUser(req);
  const r = db().run('UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND id <> ? AND revoked_at IS NULL', nowIso(), u.id, u.sessionId);
  audit({ actorType: 'USER', actorId: u.id, action: 'SESSIONS_REVOKED', resourceType: 'USER', resourceId: u.id, newValue: { count: r.changes }, ip: clientIp(req) });
  res.json({ revoked: r.changes });
});

/* ------------------------------------------------- Double authentification (option) */

router.post('/mfa/setup', requireUser, (req, res) => {
  const u = currentUser(req);
  if (u.row.mfa_enabled) throw badRequest('MFA_ALREADY_ENABLED', 'La double authentification est déjà active.');
  const secret = generateTotpSecret();
  db().run('UPDATE users SET mfa_secret_enc = ?, mfa_last_step = NULL WHERE id = ?', encrypt(secret), u.id);
  res.json({ secret, otpauthUri: otpauthUri(secret, u.row.email, 'KOLIS-BF') });
});

router.post('/mfa/enable', requireUser, (req, res) => {
  const u = currentUser(req);
  const { code } = validate(z.object({ code: z.string().regex(/^\d{6}$/) }), req.body);
  if (u.row.mfa_enabled || !u.row.mfa_secret_enc) throw badRequest('MFA_NOT_PENDING', 'Lancez d\'abord la configuration.');
  const step = verifyTotp(decrypt(u.row.mfa_secret_enc), code, null);
  if (step === null) throw badRequest('INVALID_CODE', 'Code incorrect.');
  db().run('UPDATE users SET mfa_enabled = 1, mfa_last_step = ? WHERE id = ?', step, u.id);
  audit({ actorType: 'USER', actorId: u.id, action: 'MFA_ENABLED', resourceType: 'USER', resourceId: u.id, ip: clientIp(req) });
  res.json({ ok: true });
});

router.post('/mfa/disable', requireUser, (req, res) => {
  const u = currentUser(req);
  const { password, code } = validate(z.object({ password: z.string().min(1), code: z.string().regex(/^\d{6}$/) }), req.body);
  if (!u.row.mfa_enabled) throw badRequest('MFA_NOT_ENABLED', 'La double authentification n\'est pas active.');
  if (!verifyPassword(password, u.row.password_hash)) throw badRequest('WRONG_PASSWORD', 'Mot de passe incorrect.');
  if (verifyTotp(decrypt(u.row.mfa_secret_enc!), code, u.row.mfa_last_step) === null) throw badRequest('INVALID_CODE', 'Code incorrect.');
  db().run('UPDATE users SET mfa_enabled = 0, mfa_secret_enc = NULL, mfa_last_step = NULL WHERE id = ?', u.id);
  audit({ actorType: 'USER', actorId: u.id, action: 'MFA_DISABLED', resourceType: 'USER', resourceId: u.id, ip: clientIp(req) });
  res.json({ ok: true });
});
