/**
 * Gestion des administrateurs, des rôles et des permissions — RÉSERVÉE AU
 * PROPRIÉTAIRE (Super Admin). Chaque modification exige un code MFA frais
 * (seconde validation) et est inscrite au journal d'audit.
 *
 * Règles :
 *  - un administrateur ne peut ni créer d'administrateur, ni modifier ses propres
 *    privilèges (toutes ces routes sont `requireOwner`) ;
 *  - le compte propriétaire ne peut pas être modifié, désactivé ou rétrogradé ici ;
 *  - une permission « propriétaire uniquement » ne peut jamais être attribuée à un
 *    rôle (contrôle applicatif + déclencheur SQL).
 */
import { Router } from 'express';
import { z } from 'zod';
import { OWNER_ONLY_PERMISSIONS, PERMISSIONS } from '@kolis/shared';
import { db, newId, nowIso } from '../../db/database.ts';
import { hashPassword, randomToken } from '../../lib/crypto.ts';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.ts';
import { audit } from '../../lib/audit.ts';
import { notify } from '../../lib/events.ts';
import { clientIp, validate } from '../../http/core.ts';
import { type AdminRow, assertStepUp, currentAdmin, permissionsOf, requireOwner, serializeAdmin } from './adminSession.ts';
import { isAddress as isEvmAddress } from 'viem';
import { isTronAddress } from '../../chains/tron/address.ts';

export const router = Router();
router.use(requireOwner);

const stepUp = z.string().regex(/^\d{6}$/, 'Code de double authentification à 6 chiffres.').optional();

function rolesOf(adminId: string) {
  return db().all<{ id: string; key: string; name: string }>(
    'SELECT r.id, r.key, r.name FROM administrator_roles ar JOIN admin_roles r ON r.id = ar.role_id WHERE ar.admin_id = ? ORDER BY r.name',
    adminId
  );
}

function assertRoleIds(roleIds: string[]): void {
  for (const id of roleIds) if (!db().one('SELECT 1 FROM admin_roles WHERE id = ?', id)) throw badRequest('UNKNOWN_ROLE', 'Rôle inconnu.');
}

/** Mot de passe provisoire fort, affiché une seule fois au propriétaire. */
function temporaryPassword(): string {
  return `Kolis-${randomToken(12)}-9`;
}

/* ------------------------------------------------------------ Administrateurs */

router.get('/admins', (_req, res) => {
  const rows = db().all<AdminRow>('SELECT * FROM administrators ORDER BY is_owner DESC, created_at ASC');
  res.json({
    admins: rows.map((r) => {
      const last = db().one<{ created_at: string }>("SELECT created_at FROM admin_actions WHERE admin_id = ? AND action = 'LOGIN' AND success = 1 ORDER BY created_at DESC LIMIT 1", r.id);
      return { ...serializeAdmin(r), roles: rolesOf(r.id), lastLoginAt: last?.created_at ?? null };
    })
  });
});

const evmAddr = z.string().refine((s) => isEvmAddress(s), 'Adresse BNB Smart Chain invalide.');
const tronAddr = z.string().refine((s) => isTronAddress(s), 'Adresse TRON invalide.');

const createSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  fullName: z.string().trim().min(3).max(120),
  roleIds: z.array(z.string()).min(1, 'Attribuez au moins un rôle.'),
  arbitratorAddressBsc: evmAddr.nullable().optional(),
  arbitratorAddressTron: tronAddr.nullable().optional(),
  stepUpCode: stepUp
});

router.post('/admins', (req, res) => {
  const owner = currentAdmin(req);
  const input = validate(createSchema, req.body);
  assertStepUp(owner, input.stepUpCode);
  assertRoleIds(input.roleIds);
  if (db().one('SELECT 1 FROM administrators WHERE email = ?', input.email)) throw conflict('EMAIL_TAKEN', 'Un administrateur existe déjà avec cette adresse.');
  const id = newId();
  const now = nowIso();
  const tempPassword = temporaryPassword();
  db().tx(() => {
    db().insert('administrators', {
      id,
      email: input.email,
      full_name: input.fullName,
      password_hash: hashPassword(tempPassword),
      is_owner: 0,
      status: 'ACTIVE',
      must_change_password: 1,
      arbitrator_address_bsc: input.arbitratorAddressBsc ?? null,
      arbitrator_address_tron: input.arbitratorAddressTron ?? null,
      created_by: owner.id,
      created_at: now,
      updated_at: now
    });
    for (const roleId of input.roleIds) db().insert('administrator_roles', { admin_id: id, role_id: roleId });
    audit({
      actorType: 'ADMIN',
      actorId: owner.id,
      actorLabel: owner.row.email,
      action: 'ADMIN_CREATED',
      resourceType: 'ADMINISTRATOR',
      resourceId: id,
      newValue: { email: input.email, fullName: input.fullName, roles: rolesOf(id).map((r) => r.key) },
      ip: clientIp(req)
    });
  });
  const row = db().one<AdminRow>('SELECT * FROM administrators WHERE id = ?', id)!;
  // Le mot de passe provisoire n'est jamais stocké en clair ni journalisé.
  res.status(201).json({ admin: { ...serializeAdmin(row), roles: rolesOf(id) }, temporaryPassword: tempPassword });
});

const updateSchema = z.object({
  fullName: z.string().trim().min(3).max(120).optional(),
  roleIds: z.array(z.string()).optional(),
  status: z.enum(['ACTIVE', 'DISABLED']).optional(),
  arbitratorAddressBsc: evmAddr.nullable().optional(),
  arbitratorAddressTron: tronAddr.nullable().optional(),
  reason: z.string().trim().min(3).max(500),
  stepUpCode: stepUp
});

function targetAdmin(id: string): AdminRow {
  const row = db().one<AdminRow>('SELECT * FROM administrators WHERE id = ?', id);
  if (!row) throw notFound('Administrateur introuvable.');
  if (row.is_owner === 1) throw forbidden('Le compte propriétaire ne peut pas être modifié depuis cet écran.', 'OWNER_PROTECTED');
  return row;
}

router.patch('/admins/:id', (req, res) => {
  const owner = currentAdmin(req);
  const input = validate(updateSchema, req.body);
  assertStepUp(owner, input.stepUpCode);
  const row = targetAdmin(String(req.params.id));
  if (input.roleIds) assertRoleIds(input.roleIds);
  const before = { ...serializeAdmin(row), roles: rolesOf(row.id).map((r) => r.key) };
  const now = nowIso();
  db().tx(() => {
    db().update(
      'administrators',
      {
        full_name: input.fullName,
        status: input.status,
        arbitrator_address_bsc: input.arbitratorAddressBsc === undefined ? undefined : input.arbitratorAddressBsc,
        arbitrator_address_tron: input.arbitratorAddressTron === undefined ? undefined : input.arbitratorAddressTron,
        updated_at: now
      },
      'id = ?',
      row.id
    );
    if (input.roleIds) {
      db().run('DELETE FROM administrator_roles WHERE admin_id = ?', row.id);
      for (const roleId of input.roleIds) db().insert('administrator_roles', { admin_id: row.id, role_id: roleId });
    }
    // Désactivation : révocation immédiate de toutes les sessions.
    if (input.status === 'DISABLED') db().run('UPDATE admin_sessions SET revoked_at = ? WHERE admin_id = ? AND revoked_at IS NULL', now, row.id);
    const afterRow = db().one<AdminRow>('SELECT * FROM administrators WHERE id = ?', row.id)!;
    audit({
      actorType: 'ADMIN',
      actorId: owner.id,
      actorLabel: owner.row.email,
      action: input.status === 'DISABLED' ? 'ADMIN_DISABLED' : 'ADMIN_UPDATED',
      resourceType: 'ADMINISTRATOR',
      resourceId: row.id,
      oldValue: before,
      newValue: { ...serializeAdmin(afterRow), roles: rolesOf(row.id).map((r) => r.key) },
      justification: input.reason,
      ip: clientIp(req)
    });
  });
  notify({ recipientType: 'ADMIN', recipientId: row.id, type: 'ACCESS_CHANGED', title: 'Vos accès ont été modifiés', body: `Motif : ${input.reason}` });
  const after = db().one<AdminRow>('SELECT * FROM administrators WHERE id = ?', row.id)!;
  res.json({ admin: { ...serializeAdmin(after), roles: rolesOf(row.id) } });
});

router.post('/admins/:id/revoke-sessions', (req, res) => {
  const owner = currentAdmin(req);
  const input = validate(z.object({ reason: z.string().trim().min(3).max(500), stepUpCode: stepUp }), req.body);
  assertStepUp(owner, input.stepUpCode);
  const row = targetAdmin(String(req.params.id));
  const r = db().run('UPDATE admin_sessions SET revoked_at = ? WHERE admin_id = ? AND revoked_at IS NULL', nowIso(), row.id);
  audit({ actorType: 'ADMIN', actorId: owner.id, actorLabel: owner.row.email, action: 'ADMIN_SESSIONS_REVOKED', resourceType: 'ADMINISTRATOR', resourceId: row.id, newValue: { count: r.changes }, justification: input.reason, ip: clientIp(req) });
  res.json({ revoked: r.changes });
});

/** Réinitialisation (téléphone perdu) : nouveau mot de passe provisoire + MFA à reconfigurer. */
router.post('/admins/:id/reset-access', (req, res) => {
  const owner = currentAdmin(req);
  const input = validate(z.object({ reason: z.string().trim().min(3).max(500), stepUpCode: stepUp }), req.body);
  assertStepUp(owner, input.stepUpCode);
  const row = targetAdmin(String(req.params.id));
  const tempPassword = temporaryPassword();
  const now = nowIso();
  db().tx(() => {
    db().run(
      "UPDATE administrators SET password_hash = ?, must_change_password = 1, mfa_enabled = 0, mfa_secret_enc = NULL, mfa_last_step = NULL, recovery_codes = '[]', failed_login_count = 0, locked_until = NULL, updated_at = ? WHERE id = ?",
      hashPassword(tempPassword),
      now,
      row.id
    );
    db().run('UPDATE admin_sessions SET revoked_at = ? WHERE admin_id = ? AND revoked_at IS NULL', now, row.id);
    audit({ actorType: 'ADMIN', actorId: owner.id, actorLabel: owner.row.email, action: 'ADMIN_ACCESS_RESET', resourceType: 'ADMINISTRATOR', resourceId: row.id, justification: input.reason, ip: clientIp(req) });
  });
  res.json({ temporaryPassword: tempPassword });
});

/* ------------------------------------------------------- Rôles et permissions */

router.get('/permissions', (_req, res) => {
  res.json({ permissions: PERMISSIONS });
});

function serializeRole(id: string) {
  const r = db().one<{ id: string; key: string; name: string; description: string | null; updated_at: string }>('SELECT * FROM admin_roles WHERE id = ?', id)!;
  const perms = db().all<{ permission_key: string }>('SELECT permission_key FROM admin_role_permissions WHERE role_id = ? ORDER BY permission_key', id).map((p) => p.permission_key);
  const members = db().one<{ n: number }>('SELECT COUNT(*) n FROM administrator_roles WHERE role_id = ?', id)!.n;
  return { id: r.id, key: r.key, name: r.name, description: r.description, permissions: perms, members, updatedAt: r.updated_at };
}

router.get('/roles', (_req, res) => {
  res.json({ roles: db().all<{ id: string }>('SELECT id FROM admin_roles ORDER BY name').map((r) => serializeRole(r.id)) });
});

const assignable = z
  .array(z.string())
  .refine((keys) => keys.every((k) => PERMISSIONS.some((p) => p.key === k)), 'Permission inconnue.')
  .refine((keys) => keys.every((k) => !(OWNER_ONLY_PERMISSIONS as readonly string[]).includes(k)), 'Une permission réservée au propriétaire ne peut pas être attribuée.');

router.post('/roles', (req, res) => {
  const owner = currentAdmin(req);
  const input = validate(
    z.object({
      key: z.string().trim().regex(/^[a-z0-9-]{2,40}$/, 'Identifiant : minuscules, chiffres et tirets.'),
      name: z.string().trim().min(3).max(80),
      description: z.string().trim().max(300).optional(),
      permissions: assignable,
      stepUpCode: stepUp
    }),
    req.body
  );
  assertStepUp(owner, input.stepUpCode);
  if (db().one('SELECT 1 FROM admin_roles WHERE key = ?', input.key)) throw conflict('ROLE_EXISTS', 'Ce rôle existe déjà.');
  const id = newId();
  const now = nowIso();
  db().tx(() => {
    db().insert('admin_roles', { id, key: input.key, name: input.name, description: input.description ?? null, created_at: now, updated_at: now });
    for (const p of new Set(input.permissions)) db().insert('admin_role_permissions', { role_id: id, permission_key: p });
    audit({ actorType: 'ADMIN', actorId: owner.id, actorLabel: owner.row.email, action: 'ROLE_CREATED', resourceType: 'ROLE', resourceId: id, newValue: serializeRole(id), ip: clientIp(req) });
  });
  res.status(201).json({ role: serializeRole(id) });
});

router.patch('/roles/:id', (req, res) => {
  const owner = currentAdmin(req);
  const input = validate(
    z.object({
      name: z.string().trim().min(3).max(80).optional(),
      description: z.string().trim().max(300).optional(),
      permissions: assignable.optional(),
      reason: z.string().trim().min(3).max(500),
      stepUpCode: stepUp
    }),
    req.body
  );
  assertStepUp(owner, input.stepUpCode);
  const id = String(req.params.id);
  if (!db().one('SELECT 1 FROM admin_roles WHERE id = ?', id)) throw notFound('Rôle introuvable.');
  const before = serializeRole(id);
  db().tx(() => {
    db().update('admin_roles', { name: input.name, description: input.description, updated_at: nowIso() }, 'id = ?', id);
    if (input.permissions) {
      db().run('DELETE FROM admin_role_permissions WHERE role_id = ?', id);
      for (const p of new Set(input.permissions)) db().insert('admin_role_permissions', { role_id: id, permission_key: p });
    }
    audit({ actorType: 'ADMIN', actorId: owner.id, actorLabel: owner.row.email, action: 'ROLE_UPDATED', resourceType: 'ROLE', resourceId: id, oldValue: before, newValue: serializeRole(id), justification: input.reason, ip: clientIp(req) });
  });
  res.json({ role: serializeRole(id) });
});

/** Aperçu des permissions effectives d'un administrateur (contrôle par le propriétaire). */
router.get('/admins/:id/effective-permissions', (req, res) => {
  const row = db().one<AdminRow>('SELECT * FROM administrators WHERE id = ?', String(req.params.id));
  if (!row) throw notFound('Administrateur introuvable.');
  res.json({ permissions: [...permissionsOf(row)].sort() });
});
