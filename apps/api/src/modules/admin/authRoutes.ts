/**
 * Authentification administrative. Aucune inscription publique : les comptes sont
 * créés par le Super Admin (ou, pour le premier propriétaire, par la commande
 * `npm run admin:create-owner` exécutée sur le serveur).
 */
import { Router } from 'express';
import { z } from 'zod';
import { addMinutes, db, nowIso } from '../../db/database.ts';
import { decrypt, encrypt, hashPassword, randomToken, sha256Hex, verifyPassword } from '../../lib/crypto.ts';
import { badRequest, forbidden, unauthorized } from '../../lib/errors.ts';
import { hit } from '../../lib/rateLimit.ts';
import { audit } from '../../lib/audit.ts';
import { generateTotpSecret, otpauthUri, verifyTotp } from '../../lib/totp.ts';
import { clientIp, validate } from '../../http/core.ts';
import { passwordSchema } from '../auth/routes.ts';
import {
  type AdminRow,
  STEP_UP_MINUTES,
  assertStepUp,
  createAdminSession,
  currentAdmin,
  endAdminSession,
  logAdminAction,
  requireAdmin,
  requireAdminSession,
  serializeAdmin
} from './adminSession.ts';

export const router = Router();

const MAX_FAILED = 5;
const LOCK_MINUTES = 30;

const adminPasswordSchema = passwordSchema.refine((p) => p.length >= 12, 'Au moins 12 caractères pour un compte administrateur.');

router.post('/login', (req, res) => {
  const ip = clientIp(req);
  hit(`admin-login:${ip}`, 20, 900_000);
  const { email, password } = validate(z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(200) }), req.body);
  hit(`admin-login-email:${email}`, 10, 900_000);
  const admin = db().one<AdminRow>('SELECT * FROM administrators WHERE email = ?', email);
  const now = nowIso();
  const generic = 'Identifiants incorrects ou compte indisponible.';

  if (admin?.locked_until && admin.locked_until > now) {
    verifyPassword(password, null);
    logAdminAction(req, { adminId: admin.id, email, action: 'LOGIN_LOCKED', success: false });
    throw unauthorized(generic);
  }
  const ok = verifyPassword(password, admin?.password_hash);
  if (!admin || !ok || admin.status !== 'ACTIVE') {
    if (admin && !ok) {
      const failures = admin.failed_login_count + 1;
      const lock = failures >= MAX_FAILED ? addMinutes(LOCK_MINUTES) : null;
      db().run('UPDATE administrators SET failed_login_count = ?, locked_until = ? WHERE id = ?', lock ? 0 : failures, lock, admin.id);
    }
    logAdminAction(req, { adminId: admin?.id, email, action: 'LOGIN_FAILED', success: false });
    throw unauthorized(generic);
  }
  db().run('UPDATE administrators SET failed_login_count = 0, locked_until = NULL WHERE id = ?', admin.id);
  createAdminSession(req, res, admin.id, false);
  logAdminAction(req, { adminId: admin.id, email, action: 'LOGIN_PASSWORD_OK', success: true });
  res.json({ next: admin.mfa_enabled ? 'MFA_VERIFY' : 'MFA_SETUP', mustChangePassword: admin.must_change_password === 1 });
});

/** Enrôlement MFA (première connexion) : génère le secret, affiché une seule fois. */
router.post('/mfa/setup', requireAdminSession, (req, res) => {
  const a = currentAdmin(req);
  if (a.row.mfa_enabled) throw badRequest('MFA_ALREADY_ENABLED', 'La double authentification est déjà configurée.');
  const secret = generateTotpSecret();
  db().run('UPDATE administrators SET mfa_secret_enc = ?, mfa_last_step = NULL WHERE id = ?', encrypt(secret), a.id);
  res.json({ secret, otpauthUri: otpauthUri(secret, a.row.email, 'KOLIS Supervision') });
});

router.post('/mfa/enable', requireAdminSession, (req, res) => {
  const a = currentAdmin(req);
  const { code } = validate(z.object({ code: z.string().regex(/^\d{6}$/) }), req.body);
  if (a.row.mfa_enabled || !a.row.mfa_secret_enc) throw badRequest('MFA_NOT_PENDING', 'Lancez d\'abord la configuration.');
  const step = verifyTotp(decrypt(a.row.mfa_secret_enc), code, null);
  if (step === null) throw badRequest('INVALID_CODE', 'Code incorrect.');
  const recovery = Array.from({ length: 10 }, () => randomToken(6).replace(/[-_]/g, 'x').slice(0, 8).toUpperCase());
  db().tx(() => {
    db().run('UPDATE administrators SET mfa_enabled = 1, mfa_last_step = ?, recovery_codes = ?, updated_at = ? WHERE id = ?', step, JSON.stringify(recovery.map((c) => sha256Hex(c))), nowIso(), a.id);
    db().run('UPDATE admin_sessions SET mfa_passed = 1 WHERE id = ?', a.sessionId);
    audit({ actorType: 'ADMIN', actorId: a.id, actorLabel: a.row.email, action: 'ADMIN_MFA_ENABLED', resourceType: 'ADMINISTRATOR', resourceId: a.id, ip: clientIp(req) });
  });
  logAdminAction(req, { adminId: a.id, email: a.row.email, action: 'MFA_ENABLED', success: true });
  // Codes de secours affichés UNE SEULE FOIS ; seules leurs empreintes sont conservées.
  res.json({ recoveryCodes: recovery });
});

router.post('/mfa/verify', requireAdminSession, (req, res) => {
  const a = currentAdmin(req);
  hit(`admin-mfa:${a.id}`, 10, 900_000);
  const input = validate(z.object({ code: z.string().regex(/^\d{6}$/).optional(), recoveryCode: z.string().trim().min(6).max(20).optional() }), req.body);
  if (!a.row.mfa_enabled || !a.row.mfa_secret_enc) throw forbidden('Configurez d\'abord la double authentification.', 'MFA_SETUP_REQUIRED');
  let ok = false;
  if (input.code) {
    const step = verifyTotp(decrypt(a.row.mfa_secret_enc), input.code, a.row.mfa_last_step);
    if (step !== null) {
      ok = true;
      db().run('UPDATE administrators SET mfa_last_step = ? WHERE id = ?', step, a.id);
    }
  } else if (input.recoveryCode) {
    const hashes = JSON.parse(a.row.recovery_codes) as string[];
    const h = sha256Hex(input.recoveryCode.toUpperCase());
    if (hashes.includes(h)) {
      ok = true;
      db().run('UPDATE administrators SET recovery_codes = ? WHERE id = ?', JSON.stringify(hashes.filter((x) => x !== h)), a.id);
      audit({ actorType: 'ADMIN', actorId: a.id, actorLabel: a.row.email, action: 'ADMIN_RECOVERY_CODE_USED', resourceType: 'ADMINISTRATOR', resourceId: a.id, ip: clientIp(req) });
    }
  }
  if (!ok) {
    logAdminAction(req, { adminId: a.id, email: a.row.email, action: 'MFA_FAILED', success: false });
    throw unauthorized('Code incorrect.');
  }
  db().run('UPDATE admin_sessions SET mfa_passed = 1 WHERE id = ?', a.sessionId);
  logAdminAction(req, { adminId: a.id, email: a.row.email, action: 'LOGIN', success: true });
  audit({ actorType: 'ADMIN', actorId: a.id, actorLabel: a.row.email, action: 'ADMIN_LOGIN', resourceType: 'ADMINISTRATOR', resourceId: a.id, ip: clientIp(req) });
  res.json({ ok: true, mustChangePassword: a.row.must_change_password === 1 });
});

/** Ouvre le « mode élevé » (5 min) avant une série d'opérations sensibles. */
router.post('/step-up', requireAdmin(), (req, res) => {
  const a = currentAdmin(req);
  hit(`admin-stepup:${a.id}`, 10, 900_000);
  const { code } = validate(z.object({ code: z.string().regex(/^\d{6}$/, 'Code à 6 chiffres.') }), req.body);
  try {
    assertStepUp(a, code);
  } catch (e) {
    logAdminAction(req, { adminId: a.id, email: a.row.email, action: 'STEP_UP_FAILED', success: false });
    throw e;
  }
  logAdminAction(req, { adminId: a.id, email: a.row.email, action: 'STEP_UP', success: true });
  res.json({ elevatedForMinutes: STEP_UP_MINUTES });
});

router.post('/logout', (req, res) => {
  const adminId = endAdminSession(req, res);
  if (adminId) logAdminAction(req, { adminId, action: 'LOGOUT', success: true });
  res.json({ ok: true });
});

router.get('/me', requireAdminSession, (req, res) => {
  const a = currentAdmin(req);
  const unread = db().one<{ n: number }>("SELECT COUNT(*) n FROM notifications WHERE recipient_type = 'ADMIN' AND recipient_id = ? AND read_at IS NULL", a.id)!;
  res.json({ admin: serializeAdmin(a), mfaPassed: a.mfaPassed, unreadNotifications: unread.n });
});

/** Changement de mot de passe (obligatoire après un mot de passe provisoire). MFA requise. */
router.post('/password/change', requireAdminSession, (req, res) => {
  const a = currentAdmin(req);
  if (!a.mfaPassed) throw forbidden('Double authentification requise.', 'MFA_REQUIRED');
  const input = validate(
    z
      .object({ currentPassword: z.string().min(1), password: adminPasswordSchema, passwordConfirm: z.string() })
      .refine((d) => d.password === d.passwordConfirm, { path: ['passwordConfirm'], message: 'Les mots de passe ne correspondent pas.' })
      .refine((d) => d.password !== d.currentPassword, { path: ['password'], message: 'Choisissez un mot de passe différent.' }),
    req.body
  );
  if (!verifyPassword(input.currentPassword, a.row.password_hash)) throw badRequest('WRONG_PASSWORD', 'Mot de passe actuel incorrect.');
  const now = nowIso();
  db().run('UPDATE administrators SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?', hashPassword(input.password), now, a.id);
  db().run('UPDATE admin_sessions SET revoked_at = ? WHERE admin_id = ? AND id <> ? AND revoked_at IS NULL', now, a.id, a.sessionId);
  audit({ actorType: 'ADMIN', actorId: a.id, actorLabel: a.row.email, action: 'ADMIN_PASSWORD_CHANGED', resourceType: 'ADMINISTRATOR', resourceId: a.id, ip: clientIp(req) });
  res.json({ ok: true });
});

router.get('/sessions', requireAdmin(), (req, res) => {
  const a = currentAdmin(req);
  const rows = db().all<{ id: string; created_at: string; last_seen_at: string; ip: string; user_agent: string }>(
    'SELECT id, created_at, last_seen_at, ip, user_agent FROM admin_sessions WHERE admin_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY last_seen_at DESC',
    a.id,
    nowIso()
  );
  res.json({ sessions: rows.map((s) => ({ ...s, current: s.id === a.sessionId })) });
});

router.post('/sessions/revoke-others', requireAdmin(), (req, res) => {
  const a = currentAdmin(req);
  const r = db().run('UPDATE admin_sessions SET revoked_at = ? WHERE admin_id = ? AND id <> ? AND revoked_at IS NULL', nowIso(), a.id, a.sessionId);
  audit({ actorType: 'ADMIN', actorId: a.id, actorLabel: a.row.email, action: 'ADMIN_SESSIONS_REVOKED', resourceType: 'ADMINISTRATOR', resourceId: a.id, newValue: { count: r.changes }, ip: clientIp(req) });
  res.json({ revoked: r.changes });
});

/** Journal d'accès personnel (connexions, échecs). */
router.get('/access-log', requireAdmin(), (req, res) => {
  const a = currentAdmin(req);
  res.json({ entries: db().all('SELECT action, resource, ip, user_agent, success, created_at FROM admin_actions WHERE admin_id = ? ORDER BY created_at DESC LIMIT 50', a.id) });
});
