/**
 * Sessions des UTILISATEURS de KOLIS-BF (surface /api).
 * Jeton aléatoire 256 bits dans un cookie HttpOnly ; seule son empreinte SHA-256
 * est stockée. Les sessions administrateur sont gérées à part (modules/admin).
 */
import type { NextFunction, Request, Response } from 'express';
import { addHours, db, newId, nowIso } from '../../db/database.ts';
import { randomToken, sha256Hex } from '../../lib/crypto.ts';
import { forbidden, unauthorized } from '../../lib/errors.ts';
import { clearCookie, clientIp, readCookie, setSessionCookie } from '../../http/core.ts';
import { config } from '../../config.ts';
import type { AccountStatus, KycStatus } from '@kolis/shared';

export const USER_COOKIE = 'kolis_sid';

export interface UserRow {
  id: string;
  email: string;
  phone: string;
  first_name: string;
  last_name: string;
  password_hash: string | null;
  email_verified_at: string | null;
  phone_verified_at: string | null;
  account_status: AccountStatus;
  status_reason: string | null;
  kyc_status: KycStatus;
  mfa_enabled: number;
  mfa_secret_enc: string | null;
  mfa_last_step: number | null;
  failed_login_count: number;
  locked_until: string | null;
  is_demo: number;
  created_at: string;
}

export interface AuthedUser {
  id: string;
  sessionId: string;
  row: UserRow;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthedUser;
  }
}

export function createUserSession(req: Request, res: Response, userId: string): string {
  const token = randomToken();
  const id = newId();
  const now = nowIso();
  db().insert('user_sessions', {
    id,
    user_id: userId,
    token_hash: sha256Hex(token),
    created_at: now,
    expires_at: addHours(config.userSessionTtlHours),
    last_seen_at: now,
    ip: clientIp(req),
    user_agent: (req.get('user-agent') ?? '').slice(0, 300)
  });
  setSessionCookie(res, USER_COOKIE, token, config.userSessionTtlHours * 3600);
  return id;
}

export function endUserSession(req: Request, res: Response): void {
  const token = readCookie(req, USER_COOKIE);
  if (token) db().run('UPDATE user_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL', nowIso(), sha256Hex(token));
  clearCookie(res, USER_COOKIE);
}

function loadSession(req: Request): AuthedUser | null {
  const token = readCookie(req, USER_COOKIE);
  if (!token) return null;
  const now = nowIso();
  const s = db().one<{ id: string; user_id: string; expires_at: string; revoked_at: string | null; last_seen_at: string }>(
    'SELECT id, user_id, expires_at, revoked_at, last_seen_at FROM user_sessions WHERE token_hash = ?',
    sha256Hex(token)
  );
  if (!s || s.revoked_at || s.expires_at <= now) return null;
  const row = db().one<UserRow>('SELECT * FROM users WHERE id = ?', s.user_id);
  if (!row) return null;
  // Mise à jour de l'activité au plus une fois par minute.
  if (Date.parse(now) - Date.parse(s.last_seen_at) > 60_000) db().run('UPDATE user_sessions SET last_seen_at = ? WHERE id = ?', now, s.id);
  return { id: row.id, sessionId: s.id, row };
}

/** Charge l'utilisateur s'il est connecté, sans l'exiger. */
export function optionalUser(req: Request, _res: Response, next: NextFunction): void {
  req.user = loadSession(req) ?? undefined;
  next();
}

/** Exige une session valide. Un compte suspendu est déconnecté de fait. */
export function requireUser(req: Request, _res: Response, next: NextFunction): void {
  const u = loadSession(req);
  if (!u) return next(unauthorized());
  if (u.row.account_status === 'SUSPENDED') return next(forbidden('Votre compte est suspendu. Contactez le support.', 'ACCOUNT_SUSPENDED'));
  req.user = u;
  next();
}

export function currentUser(req: Request): AuthedUser {
  if (!req.user) throw unauthorized();
  return req.user;
}

/** Au moins un canal de contact vérifié (e-mail ou téléphone). */
export function assertContactVerified(u: AuthedUser): void {
  if (!u.row.email_verified_at && !u.row.phone_verified_at) {
    throw forbidden('Vérifiez votre adresse e-mail ou votre numéro de téléphone pour continuer.', 'CONTACT_NOT_VERIFIED');
  }
}

/** Fonctions qui exigent une identité vérifiée (vendre, acheter, recevoir des fonds). */
export function assertKycApproved(u: AuthedUser): void {
  assertContactVerified(u);
  if (u.row.kyc_status !== 'APPROVED') {
    throw forbidden('Cette fonctionnalité nécessite une vérification d\'identité (KYC) approuvée.', 'KYC_REQUIRED');
  }
}

export function assertNotRestricted(u: AuthedUser): void {
  if (u.row.account_status === 'RESTRICTED') {
    throw forbidden('Votre compte est restreint : les achats et ventes sont temporairement bloqués.', 'ACCOUNT_RESTRICTED');
  }
}

export function serializeUser(row: UserRow) {
  return {
    id: row.id,
    email: row.email,
    phone: row.phone,
    firstName: row.first_name,
    lastName: row.last_name,
    emailVerified: !!row.email_verified_at,
    phoneVerified: !!row.phone_verified_at,
    kycStatus: row.kyc_status,
    accountStatus: row.account_status,
    statusReason: row.account_status === 'ACTIVE' ? null : row.status_reason,
    mfaEnabled: row.mfa_enabled === 1,
    createdAt: row.created_at,
    isDemo: row.is_demo === 1
  };
}
