/**
 * Sessions et contrôle d'accès de KOLIS SUPERVISION ADMIN (surface /admin-api).
 *
 *  - Comptes dans la table `administrators`, totalement distincte des utilisateurs.
 *  - Cookie dédié `kolis_admin_sid`, durée maximale + expiration après inactivité.
 *  - MFA TOTP obligatoire : une session dont le second facteur n'est pas validé ne
 *    donne accès qu'aux routes d'enrôlement / vérification MFA.
 *  - Permissions vérifiées à CHAQUE requête depuis la base (une révocation prend
 *    effet immédiatement).
 */
import type { NextFunction, Request, Response } from 'express';
import { addHours, addMinutes, db, newId, nowIso } from '../../db/database.ts';
import { decrypt, randomToken, sha256Hex } from '../../lib/crypto.ts';
import { badRequest, forbidden, unauthorized } from '../../lib/errors.ts';
import { verifyTotp } from '../../lib/totp.ts';
import { clearCookie, clientIp, readCookie, setSessionCookie } from '../../http/core.ts';
import { config } from '../../config.ts';
import { PERMISSIONS, type PermissionKey } from '@kolis/shared';

export const ADMIN_COOKIE = 'kolis_admin_sid';

export interface AdminRow {
  id: string;
  email: string;
  full_name: string;
  password_hash: string;
  is_owner: number;
  status: 'ACTIVE' | 'DISABLED';
  mfa_enabled: number;
  mfa_secret_enc: string | null;
  mfa_last_step: number | null;
  recovery_codes: string;
  arbitrator_address_bsc: string | null;
  arbitrator_address_tron: string | null;
  failed_login_count: number;
  locked_until: string | null;
  must_change_password: number;
  created_at: string;
}

export interface AuthedAdmin {
  id: string;
  sessionId: string;
  mfaPassed: boolean;
  isOwner: boolean;
  row: AdminRow;
  permissions: Set<string>;
}

declare module 'express-serve-static-core' {
  interface Request {
    admin?: AuthedAdmin;
  }
}

export function permissionsOf(admin: Pick<AdminRow, 'id' | 'is_owner'>): Set<string> {
  if (admin.is_owner === 1) return new Set(PERMISSIONS.map((p) => p.key));
  const rows = db().all<{ permission_key: string }>(
    `SELECT DISTINCT rp.permission_key FROM administrator_roles ar
       JOIN admin_role_permissions rp ON rp.role_id = ar.role_id
      WHERE ar.admin_id = ?`,
    admin.id
  );
  return new Set(rows.map((r) => r.permission_key));
}

export function createAdminSession(req: Request, res: Response, adminId: string, mfaPassed: boolean): string {
  const token = randomToken();
  const id = newId();
  const now = nowIso();
  db().insert('admin_sessions', {
    id,
    admin_id: adminId,
    token_hash: sha256Hex(token),
    mfa_passed: mfaPassed ? 1 : 0,
    created_at: now,
    expires_at: addHours(config.adminSessionTtlHours),
    idle_expires_at: addMinutes(config.adminIdleMinutes),
    last_seen_at: now,
    ip: clientIp(req),
    user_agent: (req.get('user-agent') ?? '').slice(0, 300)
  });
  setSessionCookie(res, ADMIN_COOKIE, token, config.adminSessionTtlHours * 3600);
  return id;
}

export function endAdminSession(req: Request, res: Response): string | null {
  const token = readCookie(req, ADMIN_COOKIE);
  let adminId: string | null = null;
  if (token) {
    const s = db().one<{ admin_id: string }>('SELECT admin_id FROM admin_sessions WHERE token_hash = ?', sha256Hex(token));
    adminId = s?.admin_id ?? null;
    db().run('UPDATE admin_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL', nowIso(), sha256Hex(token));
  }
  clearCookie(res, ADMIN_COOKIE);
  return adminId;
}

function loadAdmin(req: Request): AuthedAdmin | null {
  const token = readCookie(req, ADMIN_COOKIE);
  if (!token) return null;
  const now = nowIso();
  const s = db().one<{ id: string; admin_id: string; mfa_passed: number; expires_at: string; idle_expires_at: string; revoked_at: string | null }>(
    'SELECT id, admin_id, mfa_passed, expires_at, idle_expires_at, revoked_at FROM admin_sessions WHERE token_hash = ?',
    sha256Hex(token)
  );
  if (!s || s.revoked_at || s.expires_at <= now || s.idle_expires_at <= now) return null;
  const row = db().one<AdminRow>('SELECT * FROM administrators WHERE id = ?', s.admin_id);
  if (!row || row.status !== 'ACTIVE') return null;
  db().run('UPDATE admin_sessions SET last_seen_at = ?, idle_expires_at = ? WHERE id = ?', now, addMinutes(config.adminIdleMinutes), s.id);
  return { id: row.id, sessionId: s.id, mfaPassed: s.mfa_passed === 1, isOwner: row.is_owner === 1, row, permissions: permissionsOf(row) };
}

/** Session administrateur existante, MFA non nécessairement validée (enrôlement). */
export function requireAdminSession(req: Request, _res: Response, next: NextFunction): void {
  const a = loadAdmin(req);
  if (!a) return next(unauthorized('Session administrateur requise.'));
  req.admin = a;
  next();
}

/**
 * Accès administrateur complet : MFA validée, mot de passe définitif, et (option)
 * permission requise. Le propriétaire dispose de toutes les permissions.
 */
export function requireAdmin(permission?: PermissionKey | PermissionKey[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const a = loadAdmin(req);
    if (!a) return next(unauthorized('Session administrateur requise.'));
    if (!a.mfaPassed) return next(forbidden('Double authentification requise.', 'MFA_REQUIRED'));
    if (a.row.must_change_password === 1) return next(forbidden('Vous devez d\'abord changer votre mot de passe provisoire.', 'PASSWORD_CHANGE_REQUIRED'));
    req.admin = a;
    if (permission) {
      const needed = Array.isArray(permission) ? permission : [permission];
      if (!needed.some((p) => a.permissions.has(p))) {
        return next(forbidden('Vous ne disposez pas de la permission nécessaire.', 'PERMISSION_DENIED'));
      }
    }
    next();
  };
}

export function requireOwner(req: Request, _res: Response, next: NextFunction): void {
  const a = loadAdmin(req);
  if (!a) return next(unauthorized('Session administrateur requise.'));
  if (!a.mfaPassed) return next(forbidden('Double authentification requise.', 'MFA_REQUIRED'));
  if (!a.isOwner) return next(forbidden('Action réservée au propriétaire (Super Admin).', 'OWNER_ONLY'));
  req.admin = a;
  next();
}

export function currentAdmin(req: Request): AuthedAdmin {
  if (!req.admin) throw unauthorized('Session administrateur requise.');
  return req.admin;
}

export function hasPermission(a: AuthedAdmin, p: PermissionKey): boolean {
  return a.permissions.has(p);
}

/** Durée du « mode élevé » ouvert par un code de double authentification frais. */
export const STEP_UP_MINUTES = 5;

/**
 * Seconde validation pour les opérations sensibles (gestion des administrateurs,
 * paramètres, décisions financières). Un code TOTP FRAIS ouvre un « mode élevé »
 * de 5 minutes lié à LA SESSION (pas au compte) : l'anti-rejeu TOTP interdisant
 * de réutiliser un même code, cela évite d'attendre 30 s entre deux opérations
 * d'une même séquence. Passé ce délai, un nouveau code est exigé.
 */
export function assertStepUp(a: AuthedAdmin, code: unknown): void {
  const now = nowIso();
  if (code === undefined || code === null || code === '') {
    const s = db().one<{ elevated_until: string | null }>('SELECT elevated_until FROM admin_sessions WHERE id = ?', a.sessionId);
    if (s?.elevated_until && s.elevated_until > now) return;
    throw badRequest('STEP_UP_REQUIRED', 'Cette opération sensible exige un code de double authentification.');
  }
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw badRequest('STEP_UP_REQUIRED', 'Code de double authentification invalide.');
  const row = db().one<AdminRow>('SELECT * FROM administrators WHERE id = ?', a.id)!;
  const step = verifyTotp(decrypt(row.mfa_secret_enc!), code, row.mfa_last_step);
  if (step === null) throw forbidden('Code de double authentification incorrect.', 'STEP_UP_FAILED');
  db().run('UPDATE administrators SET mfa_last_step = ? WHERE id = ?', step, a.id);
  db().run('UPDATE admin_sessions SET elevated_until = ? WHERE id = ?', addMinutes(STEP_UP_MINUTES), a.sessionId);
}

export function logAdminAction(req: Request, entry: { adminId?: string | null; email?: string | null; action: string; resource?: string | null; success: boolean }): void {
  db().insert('admin_actions', {
    id: newId(),
    admin_id: entry.adminId ?? null,
    email: entry.email ?? null,
    action: entry.action,
    resource: entry.resource ?? null,
    ip: clientIp(req),
    user_agent: (req.get('user-agent') ?? '').slice(0, 300),
    success: entry.success ? 1 : 0,
    created_at: nowIso()
  });
}

export function serializeAdmin(a: AuthedAdmin | (AdminRow & { permissions?: Set<string> })) {
  const row = 'row' in a ? a.row : a;
  const perms = 'permissions' in a && a.permissions ? [...a.permissions] : [...permissionsOf(row)];
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    isOwner: row.is_owner === 1,
    status: row.status,
    mfaEnabled: row.mfa_enabled === 1,
    mustChangePassword: row.must_change_password === 1,
    arbitratorAddressBsc: row.arbitrator_address_bsc,
    arbitratorAddressTron: row.arbitrator_address_tron,
    permissions: perms.sort(),
    createdAt: row.created_at
  };
}
