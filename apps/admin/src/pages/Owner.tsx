/**
 * Espace PROPRIÉTAIRE (Super Admin). Visible uniquement par le propriétaire ;
 * le serveur applique requireOwner sur chaque route et exige le mode élevé (MFA
 * frais) pour toute modification. Aucune création de compte public.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, KeyRound, Plus, ShieldAlert, UserCog, Users } from 'lucide-react';
import { PERMISSIONS, type PermissionInfo } from '@kolis/shared';
import { Alert, ApiError, Badge, Button, Card, DefinitionList, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Spinner, StatusBadge, Textarea, errorMessage, formatDateTime, formatUsdCents, shortAddress, timeAgo, useToast } from '@kolis/ui';
import { api } from '../lib/api.ts';
import { useElevated } from '../lib/stepUp.tsx';

const ASSIGNABLE = (PERMISSIONS as readonly PermissionInfo[]).filter((p) => !p.ownerOnly);
const GROUPS = [...new Set(ASSIGNABLE.map((p) => p.group))];

interface Role {
  id: string;
  key: string;
  name: string;
  description: string | null;
  permissions: string[];
  members: number;
  updatedAt: string;
}

interface TeamAdmin {
  id: string;
  email: string;
  fullName: string;
  isOwner: boolean;
  status: string;
  mfaEnabled: boolean;
  mustChangePassword: boolean;
  arbitratorAddressBsc: string | null;
  arbitratorAddressTron: string | null;
  permissions: string[];
  roles: Array<{ id: string; key: string; name: string }>;
  lastLoginAt: string | null;
  createdAt: string;
}

const fieldErrors = (e: unknown) => (e instanceof ApiError ? e.fields : {}) as Record<string, string>;

function useRoles() {
  return useQuery({ queryKey: ['owner-roles'], queryFn: () => api.get<{ roles: Role[] }>('/admin-api/team/roles') });
}

/** Mot de passe provisoire affiché une seule fois : le serveur n'en garde que l'empreinte. */
function TemporaryPassword({ value, onClose, title }: { value: string | null; onClose: () => void; title: string }) {
  const toast = useToast();
  return (
    <Modal open={value !== null} onClose={onClose} title={title} footer={<Button onClick={onClose}>J'ai transmis le mot de passe</Button>}>
      <Alert tone="warning" className="mb-3">Ce mot de passe provisoire ne sera plus jamais affiché. Transmettez-le par un canal sûr et distinct de l'adresse e-mail. Il devra être changé à la première connexion, avec activation de la double authentification.</Alert>
      <div className="flex items-center gap-2">
        <code className="flex-1 break-all rounded bg-slate-100 px-3 py-2 font-mono text-sm">{value}</code>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void navigator.clipboard?.writeText(value ?? '').then(() => toast('success', 'Copié.'));
          }}
        >
          <Copy className="size-4" aria-hidden /> Copier
        </Button>
      </div>
    </Modal>
  );
}

function RolePicker({ roles, value, onChange }: { roles: Role[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium text-slate-700">Rôles</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {roles.map((r) => (
          <label key={r.id} className="flex items-start gap-2 rounded-lg border border-slate-200 p-2 text-sm">
            <input type="checkbox" className="mt-1" checked={value.includes(r.id)} onChange={(e) => onChange(e.target.checked ? [...value, r.id] : value.filter((x) => x !== r.id))} />
            <span>
              <span className="font-medium">{r.name}</span>
              {r.description && <span className="block text-xs text-slate-500">{r.description}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/* ------------------------------------------------------------------ Équipe */

export function TeamPage() {
  const q = useQuery({ queryKey: ['owner-admins'], queryFn: () => api.get<{ admins: TeamAdmin[] }>('/admin-api/team/admins') });
  const roles = useRoles();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<TeamAdmin | null>(null);
  const [tempPassword, setTempPassword] = useState<{ title: string; value: string } | null>(null);
  return (
    <>
      <PageHeader
        title="Administrateurs"
        subtitle="Vous seul pouvez créer, modifier ou désactiver des administrateurs. Un administrateur ne peut jamais modifier ses propres privilèges."
        actions={<Button onClick={() => setCreating(true)} disabled={!roles.data}><Plus className="size-4" aria-hidden /> Nouvel administrateur</Button>}
      />
      {q.isLoading ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data!.admins.length <= 1 ? (
        <>
          <AdminTable admins={q.data!.admins} onEdit={setEditing} />
          <EmptyState icon={<Users className="size-8" />} title="Aucun autre administrateur">Créez des comptes nominatifs avec le rôle strictement nécessaire (KYC, litiges, transactions…).</EmptyState>
        </>
      ) : (
        <AdminTable admins={q.data!.admins} onEdit={setEditing} />
      )}
      {roles.data && (
        <>
          <CreateAdminModal open={creating} onClose={() => setCreating(false)} roles={roles.data.roles} onCreated={(pwd) => setTempPassword({ title: 'Administrateur créé', value: pwd })} />
          <EditAdminModal admin={editing} onClose={() => setEditing(null)} roles={roles.data.roles} onReset={(pwd) => setTempPassword({ title: 'Accès réinitialisé', value: pwd })} />
        </>
      )}
      <TemporaryPassword value={tempPassword?.value ?? null} title={tempPassword?.title ?? ''} onClose={() => setTempPassword(null)} />
    </>
  );
}

function AdminTable({ admins, onEdit }: { admins: TeamAdmin[]; onEdit: (a: TeamAdmin) => void }) {
  return (
    <div className="mb-4 overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
          <tr>
            <th className="px-4 py-3">Administrateur</th>
            <th className="px-4 py-3">Rôles</th>
            <th className="px-4 py-3">Sécurité</th>
            <th className="px-4 py-3">Arbitre</th>
            <th className="px-4 py-3">Dernière connexion</th>
            <th className="px-4 py-3">Statut</th>
            <th className="px-4 py-3" />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {admins.map((a) => (
            <tr key={a.id}>
              <td className="px-4 py-3">
                <p className="font-medium">{a.fullName}</p>
                <p className="text-xs text-slate-500">{a.email}</p>
              </td>
              <td className="px-4 py-3">{a.isOwner ? <Badge tone="brand">Propriétaire</Badge> : a.roles.map((r) => r.name).join(', ') || '—'}</td>
              <td className="px-4 py-3 text-xs">
                <Badge tone={a.mfaEnabled ? 'success' : 'warning'}>{a.mfaEnabled ? 'MFA active' : 'MFA à configurer'}</Badge>
                {a.mustChangePassword && <p className="mt-1 text-amber-700">Mot de passe provisoire</p>}
              </td>
              <td className="px-4 py-3 font-mono text-xs">
                {a.arbitratorAddressBsc && <p>BSC {shortAddress(a.arbitratorAddressBsc)}</p>}
                {a.arbitratorAddressTron && <p>TRON {shortAddress(a.arbitratorAddressTron)}</p>}
                {!a.arbitratorAddressBsc && !a.arbitratorAddressTron && '—'}
              </td>
              <td className="px-4 py-3 text-slate-600">{a.lastLoginAt ? timeAgo(a.lastLoginAt) : 'Jamais'}</td>
              <td className="px-4 py-3"><StatusBadge status={a.status} labels={{ ACTIVE: 'Actif', DISABLED: 'Désactivé' }} /></td>
              <td className="px-4 py-3 text-right">{!a.isOwner && <Button size="sm" variant="outline" onClick={() => onEdit(a)}><UserCog className="size-4" aria-hidden /> Gérer</Button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CreateAdminModal({ open, onClose, roles, onCreated }: { open: boolean; onClose: () => void; roles: Role[]; onCreated: (pwd: string) => void }) {
  const elevated = useElevated();
  const qc = useQueryClient();
  const empty = { email: '', fullName: '', roleIds: [] as string[], bsc: '', tron: '' };
  const [f, setF] = useState(empty);
  const m = useMutation({
    mutationFn: () =>
      elevated(() =>
        api.post<{ temporaryPassword: string }>('/admin-api/team/admins', {
          email: f.email,
          fullName: f.fullName,
          roleIds: f.roleIds,
          arbitratorAddressBsc: f.bsc.trim() || null,
          arbitratorAddressTron: f.tron.trim() || null
        })
      ),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['owner-admins'] });
      void qc.invalidateQueries({ queryKey: ['owner-roles'] });
      setF(empty);
      onClose();
      onCreated(r.temporaryPassword);
    }
  });
  const errs = fieldErrors(m.error);
  return (
    <Modal open={open} onClose={onClose} title="Nouvel administrateur" wide footer={<><Button variant="ghost" onClick={onClose}>Annuler</Button><Button loading={m.isPending} disabled={!f.email || f.fullName.trim().length < 3 || f.roleIds.length === 0} onClick={() => m.mutate()}>Créer le compte</Button></>}>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nom complet" error={errs.fullName}>{(p) => <Input {...p} value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} />}</Field>
          <Field label="E-mail professionnel" error={errs.email}>{(p) => <Input {...p} type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />}</Field>
        </div>
        <RolePicker roles={roles} value={f.roleIds} onChange={(roleIds) => setF({ ...f, roleIds })} />
        {errs.roleIds && <p className="text-sm text-red-700">{errs.roleIds}</p>}
        <ArbitratorFields bsc={f.bsc} tron={f.tron} errs={errs} onChange={(v) => setF({ ...f, ...v })} />
        {m.error && !Object.keys(errs).length ? <Alert tone="danger">{errorMessage(m.error)}</Alert> : null}
      </div>
    </Modal>
  );
}

function ArbitratorFields({ bsc, tron, errs, onChange }: { bsc: string; tron: string; errs: Record<string, string>; onChange: (v: { bsc?: string; tron?: string }) => void }) {
  return (
    <details className="rounded-lg border border-slate-200 p-3 text-sm" open={!!(bsc || tron)}>
      <summary className="cursor-pointer font-medium">Adresses d'arbitre (facultatif)</summary>
      <p className="my-2 text-slate-600">
        Renseignées ici pour l'affichage et le contrôle de cohérence. L'habilitation réelle d'arbitre est définie dans le contrat escrow (rôle on-chain) ; la plateforme ne détient aucune clé.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="BNB Smart Chain (0x…)" error={errs.arbitratorAddressBsc}>{(p) => <Input {...p} className="w-full font-mono" value={bsc} onChange={(e) => onChange({ bsc: e.target.value })} />}</Field>
        <Field label="TRON (T…)" error={errs.arbitratorAddressTron}>{(p) => <Input {...p} className="w-full font-mono" value={tron} onChange={(e) => onChange({ tron: e.target.value })} />}</Field>
      </div>
    </details>
  );
}

function EditAdminModal({ admin, onClose, roles, onReset }: { admin: TeamAdmin | null; onClose: () => void; roles: Role[]; onReset: (pwd: string) => void }) {
  const key = admin?.id ?? 'none';
  return admin ? <EditAdminForm key={key} admin={admin} onClose={onClose} roles={roles} onReset={onReset} /> : null;
}

function EditAdminForm({ admin, onClose, roles, onReset }: { admin: TeamAdmin; onClose: () => void; roles: Role[]; onReset: (pwd: string) => void }) {
  const elevated = useElevated();
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ fullName: admin.fullName, roleIds: admin.roles.map((r) => r.id), bsc: admin.arbitratorAddressBsc ?? '', tron: admin.arbitratorAddressTron ?? '' });
  const [reason, setReason] = useState('');
  const done = (msg: string) => {
    toast('success', msg);
    void qc.invalidateQueries({ queryKey: ['owner-admins'] });
    void qc.invalidateQueries({ queryKey: ['owner-roles'] });
  };
  const save = useMutation({
    mutationFn: (status?: 'ACTIVE' | 'DISABLED') =>
      elevated(() =>
        api.patch(`/admin-api/team/admins/${admin.id}`, {
          fullName: f.fullName,
          roleIds: f.roleIds,
          arbitratorAddressBsc: f.bsc.trim() || null,
          arbitratorAddressTron: f.tron.trim() || null,
          status,
          reason
        })
      ),
    onSuccess: (_r, status) => {
      done(status === 'DISABLED' ? 'Compte désactivé : toutes ses sessions sont fermées.' : status === 'ACTIVE' ? 'Compte réactivé.' : 'Modifications enregistrées.');
      onClose();
    }
  });
  const revoke = useMutation({
    mutationFn: () => elevated(() => api.post<{ revoked: number }>(`/admin-api/team/admins/${admin.id}/revoke-sessions`, { reason })),
    onSuccess: (r) => done(`${r.revoked} session(s) révoquée(s).`)
  });
  const reset = useMutation({
    mutationFn: () => elevated(() => api.post<{ temporaryPassword: string }>(`/admin-api/team/admins/${admin.id}/reset-access`, { reason })),
    onSuccess: (r) => {
      done('Accès réinitialisé : mot de passe provisoire et double authentification à reconfigurer.');
      onClose();
      onReset(r.temporaryPassword);
    }
  });
  const errs = fieldErrors(save.error);
  const anyError = save.error ?? revoke.error ?? reset.error;
  const reasonOk = reason.trim().length >= 3;
  return (
    <Modal open onClose={onClose} title={`Gérer — ${admin.fullName}`} wide footer={<><Button variant="ghost" onClick={onClose}>Fermer</Button><Button loading={save.isPending} disabled={!reasonOk || f.roleIds.length === 0} onClick={() => save.mutate(undefined)}>Enregistrer</Button></>}>
      <div className="space-y-3">
        <p className="text-sm text-slate-600">{admin.email} · créé le {formatDateTime(admin.createdAt)}</p>
        <Field label="Nom complet" error={errs.fullName}>{(p) => <Input {...p} value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} />}</Field>
        <RolePicker roles={roles} value={f.roleIds} onChange={(roleIds) => setF({ ...f, roleIds })} />
        <ArbitratorFields bsc={f.bsc} tron={f.tron} errs={errs} onChange={(v) => setF({ ...f, ...v })} />
        <Field label="Motif (obligatoire, journalisé et notifié à l'administrateur)" error={errs.reason}>{(p) => <Textarea {...p} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />}</Field>
        <div className="rounded-lg border border-red-200 bg-red-50/50 p-3">
          <p className="mb-2 flex items-center gap-1 text-sm font-semibold text-red-800"><ShieldAlert className="size-4" aria-hidden /> Mesures de sécurité</p>
          <div className="flex flex-wrap gap-2">
            {admin.status === 'ACTIVE' ? (
              <Button size="sm" variant="danger" disabled={!reasonOk} loading={save.isPending} onClick={() => save.mutate('DISABLED')}>Désactiver le compte</Button>
            ) : (
              <Button size="sm" variant="outline" disabled={!reasonOk} loading={save.isPending} onClick={() => save.mutate('ACTIVE')}>Réactiver le compte</Button>
            )}
            <Button size="sm" variant="outline" disabled={!reasonOk} loading={revoke.isPending} onClick={() => revoke.mutate()}>Révoquer ses sessions</Button>
            <Button size="sm" variant="outline" disabled={!reasonOk} loading={reset.isPending} onClick={() => reset.mutate()}><KeyRound className="size-4" aria-hidden /> Réinitialiser l'accès</Button>
          </div>
          <p className="mt-2 text-xs text-slate-600">Chaque mesure exige un motif. La réinitialisation génère un nouveau mot de passe provisoire et efface la double authentification (téléphone perdu).</p>
        </div>
        {anyError && !Object.keys(errs).length ? <Alert tone="danger">{errorMessage(anyError)}</Alert> : null}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------- Rôles */

export function RolesPage() {
  const q = useRoles();
  const [editing, setEditing] = useState<Role | 'new' | null>(null);
  return (
    <>
      <PageHeader
        title="Rôles et permissions"
        subtitle="Les permissions réservées au propriétaire (gestion des administrateurs, des rôles, des paramètres et supervision technique) ne peuvent être attribuées à aucun rôle."
        actions={<Button onClick={() => setEditing('new')}><Plus className="size-4" aria-hidden /> Nouveau rôle</Button>}
      />
      {q.isLoading ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {q.data!.roles.map((r) => (
            <Card key={r.id} title={r.name} actions={<Button size="sm" variant="outline" onClick={() => setEditing(r)}>Modifier</Button>}>
              <p className="text-sm text-slate-600">{r.description ?? '—'}</p>
              <p className="mt-2 text-xs text-slate-500"><span className="font-mono">{r.key}</span> · {r.members} membre(s) · {r.permissions.length} permission(s)</p>
              <ul className="mt-2 flex flex-wrap gap-1">
                {r.permissions.map((p) => (
                  <li key={p}><Badge>{ASSIGNABLE.find((x) => x.key === p)?.label ?? p}</Badge></li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
      {editing && <RoleModal key={editing === 'new' ? 'new' : editing.id} role={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function RoleModal({ role, onClose }: { role: Role | null; onClose: () => void }) {
  const elevated = useElevated();
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ key: role?.key ?? '', name: role?.name ?? '', description: role?.description ?? '', permissions: role?.permissions ?? [], reason: '' });
  const m = useMutation({
    mutationFn: () =>
      elevated(() =>
        role
          ? api.patch(`/admin-api/team/roles/${role.id}`, { name: f.name, description: f.description, permissions: f.permissions, reason: f.reason })
          : api.post('/admin-api/team/roles', { key: f.key, name: f.name, description: f.description || undefined, permissions: f.permissions })
      ),
    onSuccess: () => {
      toast('success', role ? 'Rôle mis à jour. Les membres reçoivent les nouvelles permissions immédiatement.' : 'Rôle créé.');
      void qc.invalidateQueries({ queryKey: ['owner-roles'] });
      void qc.invalidateQueries({ queryKey: ['owner-admins'] });
      onClose();
    }
  });
  const errs = fieldErrors(m.error);
  const toggle = (k: string, on: boolean) => setF((s) => ({ ...s, permissions: on ? [...s.permissions, k] : s.permissions.filter((x) => x !== k) }));
  const valid = f.name.trim().length >= 3 && (role ? f.reason.trim().length >= 3 : /^[a-z0-9-]{2,40}$/.test(f.key));
  return (
    <Modal open onClose={onClose} title={role ? `Modifier le rôle « ${role.name} »` : 'Nouveau rôle'} wide footer={<><Button variant="ghost" onClick={onClose}>Annuler</Button><Button loading={m.isPending} disabled={!valid} onClick={() => m.mutate()}>Enregistrer</Button></>}>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          {!role && <Field label="Identifiant" hint="Minuscules, chiffres et tirets." error={errs.key}>{(p) => <Input {...p} className="w-full font-mono" value={f.key} onChange={(e) => setF({ ...f, key: e.target.value })} />}</Field>}
          <Field label="Nom" error={errs.name}>{(p) => <Input {...p} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}</Field>
        </div>
        <Field label="Description" error={errs.description}>{(p) => <Input {...p} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={300} />}</Field>
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium text-slate-700">Permissions</legend>
          {GROUPS.map((g) => (
            <div key={g}>
              <p className="text-xs font-semibold uppercase text-slate-500">{g}</p>
              <div className="mt-1 grid gap-1 sm:grid-cols-2">
                {ASSIGNABLE.filter((p) => p.group === g).map((p) => (
                  <label key={p.key} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={f.permissions.includes(p.key)} onChange={(e) => toggle(p.key, e.target.checked)} /> {p.label}
                  </label>
                ))}
              </div>
            </div>
          ))}
          {errs.permissions && <p className="text-sm text-red-700">{errs.permissions}</p>}
        </fieldset>
        {role && <Field label="Motif de la modification (journalisé)" error={errs.reason}>{(p) => <Textarea {...p} rows={2} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} maxLength={500} />}</Field>}
        {m.error && !Object.keys(errs).length ? <Alert tone="danger">{errorMessage(m.error)}</Alert> : null}
      </div>
    </Modal>
  );
}

/* --------------------------------------------------------------- Paramètres */

interface Setting {
  key: string;
  value: unknown;
  label: string;
  help: string;
  editable: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

export function SettingsPage() {
  const q = useQuery({ queryKey: ['owner-settings'], queryFn: () => api.get<{ items: Setting[] }>('/admin-api/owner/settings') });
  const [editing, setEditing] = useState<Setting | null>(null);
  return (
    <>
      <PageHeader title="Paramètres de la plateforme" subtitle="Chaque modification exige un motif et la double authentification ; elle est inscrite au journal d'audit chaîné." />
      {q.isLoading ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <div className="space-y-4">
          {q.data!.items.map((s) => (
            <Card key={s.key} title={s.label} actions={s.editable ? <Button size="sm" variant="outline" onClick={() => setEditing(s)}>Modifier</Button> : <Badge>Lecture seule</Badge>}>
              {s.key === 'pricing.stablecoinFeeGrid' && Array.isArray(s.value) ? (
                <FeeGrid tiers={s.value as Array<{ upToCents: number | null; feeCents: number }>} />
              ) : (
                <p className="tabular text-2xl font-semibold">{String(s.value)}</p>
              )}
              {s.help && <p className="mt-2 text-sm text-slate-600">{s.help}</p>}
              <p className="mt-1 text-xs text-slate-400"><span className="font-mono">{s.key}</span>{s.updatedAt && ` · modifié le ${formatDateTime(s.updatedAt)}`}</p>
            </Card>
          ))}
        </div>
      )}
      {editing && <SettingModal key={editing.key} setting={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function FeeGrid({ tiers }: { tiers: Array<{ upToCents: number | null; feeCents: number }> }) {
  let from = 0;
  return (
    <table className="text-sm">
      <thead className="text-left text-xs uppercase text-slate-500">
        <tr>
          <th className="py-1 pr-6">Montant de la commande</th>
          <th className="py-1">Frais acheteur</th>
        </tr>
      </thead>
      <tbody>
        {tiers.map((t, i) => {
          const label = t.upToCents === null ? `au-delà de ${formatUsdCents(from)}` : `de ${formatUsdCents(from)} à ${formatUsdCents(t.upToCents)}`;
          from = t.upToCents ?? from;
          return (
            <tr key={i}>
              <td className="py-1 pr-6">{label}</td>
              <td className="tabular py-1">{formatUsdCents(t.feeCents)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function SettingModal({ setting, onClose }: { setting: Setting; onClose: () => void }) {
  const elevated = useElevated();
  const qc = useQueryClient();
  const toast = useToast();
  const [value, setValue] = useState(String(setting.value));
  const [reason, setReason] = useState('');
  const m = useMutation({
    mutationFn: () => elevated(() => api.patch(`/admin-api/owner/settings/${encodeURIComponent(setting.key)}`, { value: Number(value), reason })),
    onSuccess: () => {
      toast('success', 'Paramètre enregistré.');
      void qc.invalidateQueries({ queryKey: ['owner-settings'] });
      onClose();
    }
  });
  const errs = fieldErrors(m.error);
  const valid = value.trim() !== '' && Number.isInteger(Number(value)) && reason.trim().length >= 10;
  return (
    <Modal open onClose={onClose} title={setting.label} footer={<><Button variant="ghost" onClick={onClose}>Annuler</Button><Button loading={m.isPending} disabled={!valid} onClick={() => m.mutate()}>Enregistrer</Button></>}>
      <div className="space-y-3">
        {setting.help && <p className="text-sm text-slate-600">{setting.help}</p>}
        <Field label="Nouvelle valeur (entier)" error={errs.value}>{(p) => <Input {...p} type="number" step={1} className="w-48" value={value} onChange={(e) => setValue(e.target.value)} />}</Field>
        <Field label="Motif" hint="10 caractères minimum." error={errs.reason}>{(p) => <Textarea {...p} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />}</Field>
        {m.error && !Object.keys(errs).length ? <Alert tone="danger">{errorMessage(m.error)}</Alert> : null}
      </div>
    </Modal>
  );
}

/* -------------------------------------------------------- Supervision technique */

interface SystemInfo {
  environment: string;
  mainnetEnabled: boolean;
  networks: Array<{
    id: string;
    family: string;
    label: string;
    chainId: string;
    isTestnet: boolean;
    confirmations: number;
    escrowAddress: string | null;
    tokens: Array<{ asset: string; address: string; decimals: number; isTestToken: boolean; decimalsCheck: { status: 'OK' | 'MISMATCH' | 'UNREACHABLE' | 'NOT_CHECKED'; onchain: number | null; detail: string | null } }>;
    orderSignerConfigured: boolean;
    indexer: { lastBlock: number; updatedAt: string; lastError: string | null } | null;
  }>;
  networksNotice: string | null;
  events: { pending: number; failing: number; chainUnprocessed: number; chainErrors: number };
  messaging: { provider: string; localOnly: number };
  mobileMoney: Array<{ id: string; label: string; configured: boolean; status: string; requiredEnv: string[]; availability: string; missingEnv: string[] }>;
  workers: { started: boolean; tasks: Array<{ name: string; lastRunAt: string | null; lastSuccessAt: string | null; lastError: string | null; runs: number }> };
}

const DECIMALS_CHECK = {
  OK: { tone: 'success', label: 'Décimales vérifiées en chaîne' },
  MISMATCH: { tone: 'danger', label: 'Décimales incohérentes — paiements suspendus' },
  UNREACHABLE: { tone: 'warning', label: 'Vérification impossible (RPC)' },
  NOT_CHECKED: { tone: 'neutral', label: 'Décimales non vérifiées' }
} as const;

export function SystemPage() {
  const q = useQuery({ queryKey: ['owner-system'], queryFn: () => api.get<SystemInfo>('/admin-api/owner/system'), refetchInterval: 30_000 });
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const s = q.data!;
  return (
    <>
      <PageHeader title="Supervision technique" subtitle="État des réseaux, de l'indexeur blockchain, des files d'événements et des intégrations externes. Actualisé toutes les 30 secondes." />
      <div className="mb-4 flex flex-wrap gap-2">
        <Badge tone="info">Environnement : {s.environment}</Badge>
        <Badge tone={s.mainnetEnabled ? 'danger' : 'success'}>{s.mainnetEnabled ? 'Mainnet activé' : 'Mainnet désactivé (testnets uniquement)'}</Badge>
        <Badge tone={s.workers.started ? 'success' : 'warning'}>{s.workers.started ? 'Tâches de fond actives' : 'Tâches de fond arrêtées'}</Badge>
      </div>
      {s.networksNotice && <Alert tone="warning" className="mb-4">{s.networksNotice}</Alert>}
      <div className="grid gap-4 lg:grid-cols-2">
        {s.networks.map((n) => (
          <Card key={n.id} title={<span>{n.label} {n.isTestnet && <Badge tone="warning">Testnet</Badge>}</span>}>
            <DefinitionList
              items={[
                ['Identifiant', <span key="i" className="font-mono">{n.id} · chainId {n.chainId}</span>],
                ['Contrat escrow', n.escrowAddress ? <span key="e" className="break-all font-mono text-xs">{n.escrowAddress}</span> : <Badge key="e" tone="danger">Non déployé</Badge>],
                ['Confirmations exigées', String(n.confirmations)],
                ['Signataire d\'autorisation de commande', n.orderSignerConfigured ? 'Configuré' : <Badge key="s" tone="warning">Non configuré</Badge>],
                ['Indexeur', n.indexer ? `bloc ${n.indexer.lastBlock} · ${timeAgo(n.indexer.updatedAt)}` : 'Pas encore lancé']
              ]}
            />
            {n.indexer?.lastError && <Alert tone="danger" className="mt-2">{n.indexer.lastError}</Alert>}
            <ul className="mt-3 space-y-1 text-xs">
              {n.tokens.map((t) => (
                <li key={t.asset} className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{t.asset}</span>
                  <span className="break-all font-mono text-slate-600">{t.address}</span>
                  <span className="text-slate-500">{t.decimals} décimales</span>
                  {t.isTestToken && <Badge tone="warning">TEST — sans valeur réelle</Badge>}
                  <Badge tone={DECIMALS_CHECK[t.decimalsCheck.status].tone}>{DECIMALS_CHECK[t.decimalsCheck.status].label}</Badge>
                  {t.decimalsCheck.detail && <span className="w-full text-red-700">{t.decimalsCheck.detail}</span>}
                </li>
              ))}
            </ul>
          </Card>
        ))}
        <Card title="Files d'événements">
          <DefinitionList
            items={[
              ['Événements métier en attente', String(s.events.pending)],
              ['Dont en échec (nouvelle tentative prévue)', String(s.events.failing)],
              ['Événements blockchain non traités', String(s.events.chainUnprocessed)],
              ['Événements blockchain en erreur', String(s.events.chainErrors)]
            ]}
          />
        </Card>
        <Card title="Tâches de fond">
          {s.workers.tasks.length === 0 ? (
            <p className="text-sm text-slate-500">Aucune exécution enregistrée depuis le démarrage.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {s.workers.tasks.map((t) => (
                <li key={t.name}>
                  <span className="font-mono font-medium">{t.name}</span> — {t.runs} exécution(s), dernière {t.lastRunAt ? timeAgo(t.lastRunAt) : '—'}
                  {t.lastError && <p className="text-xs text-red-700">{t.lastError}</p>}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Messagerie (e-mail / SMS)">
          <p className="text-sm">{s.messaging.provider}</p>
          <p className="mt-1 text-sm text-slate-600">{s.messaging.localOnly} message(s) conservé(s) localement, non envoyé(s).</p>
        </Card>
        <Card title="Mobile Money">
          <Alert tone="info" className="mb-3">Abstraction prête, aucune intégration active : les API et identifiants des opérateurs ne sont pas fournis. Aucun paiement Mobile Money n'est simulé comme réel.</Alert>
          <ul className="space-y-2 text-sm">
            {s.mobileMoney.map((p) => (
              <li key={p.id}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{p.label}</span>
                  <Badge tone="warning">Non configuré</Badge>
                </div>
                <p className="text-xs text-slate-500">{p.availability}</p>
                {p.missingEnv.length > 0 && <p className="font-mono text-[11px] text-slate-500">Manquant : {p.missingEnv.join(', ')}</p>}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
