import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, Gavel, IdCard, Plus, ShoppingBag, Store, Wallet } from 'lucide-react';
import { KYC_STATUS_LABEL, ORDER_STATUS_LABEL, UEMOA_COUNTRIES } from '@kolis/shared';
import {
  Alert,
  ApiError,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageHeader,
  Pagination,
  Select,
  Spinner,
  Stat,
  StatusBadge,
  Textarea,
  cx,
  errorMessage,
  formatDateTime,
  formatUsdCents,
  timeAgo,
  useToast
} from '@kolis/ui';
import { api } from '../lib/api.ts';
import { isKycApproved, useAuth } from '../lib/auth.tsx';

/* ------------------------------------------------------------ Tableau de bord */

interface OrderRow {
  id: string;
  reference: string;
  role: 'BUYER' | 'SELLER';
  title: string;
  status: string;
  totalUsdCents: number;
  createdAt: string;
}

export function DashboardPage() {
  const me = useAuth().me?.user;
  const active = useQuery({ queryKey: ['orders', 'dash-active'], queryFn: () => api.get<{ items: OrderRow[]; total: number }>('/api/orders', { filter: 'IN_PROGRESS', pageSize: 5 }) });
  const all = useQuery({ queryKey: ['orders', 'dash-all'], queryFn: () => api.get<{ total: number }>('/api/orders', { pageSize: 1 }) });
  const listings = useQuery({ queryKey: ['my-listings', 'ACTIVE', 1], queryFn: () => api.get<{ total: number }>('/api/my/listings', { status: 'ACTIVE', pageSize: 1 }) });
  const disputes = useQuery({ queryKey: ['disputes'], queryFn: () => api.get<{ items: Array<{ status: string }> }>('/api/disputes') });
  const wallets = useQuery({ queryKey: ['wallets'], queryFn: () => api.get<{ connections: unknown[]; receivingAddresses: Array<{ status: string }> }>('/api/wallets') });
  const openDisputes = disputes.data?.items.filter((d) => d.status !== 'CLOSED').length;

  const todo: Array<{ to: string; icon: React.ReactNode; text: string }> = [];
  if (me && !isKycApproved(me) && !['PENDING', 'IN_REVIEW'].includes(me.kycStatus)) todo.push({ to: '/app/kyc', icon: <IdCard className="size-5" />, text: 'Vérifiez votre identité pour vendre et recevoir des paiements.' });
  if (wallets.data && wallets.data.connections.length === 0) todo.push({ to: '/app/wallets', icon: <Wallet className="size-5" />, text: 'Connectez un wallet pour payer en séquestre.' });
  if (me && isKycApproved(me) && wallets.data && !wallets.data.receivingAddresses.some((a) => a.status === 'ACTIVE')) todo.push({ to: '/app/wallets', icon: <Wallet className="size-5" />, text: 'Enregistrez une adresse de réception pour être payé.' });

  return (
    <>
      <PageHeader
        title={`Bonjour${me?.firstName ? ` ${me.firstName}` : ''}`}
        subtitle="Vue d'ensemble de votre activité sur KOLIS-BF."
        actions={
          <Link to="/app/listings/new">
            <Button>
              <Plus className="size-4" aria-hidden /> Nouvelle annonce
            </Button>
          </Link>
        }
      />
      {todo.length > 0 && (
        <div className="mb-6 grid gap-3 md:grid-cols-2">
          {todo.map((t, i) => (
            <Link key={i} to={t.to} className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 hover:bg-amber-100">
              {t.icon} {t.text}
            </Link>
          ))}
        </div>
      )}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Commandes en cours" value={active.data?.total ?? '—'} />
        <Stat label="Commandes au total" value={all.data?.total ?? '—'} />
        <Stat label="Annonces en ligne" value={listings.data?.total ?? '—'} />
        <Stat label="Litiges ouverts" value={openDisputes ?? '—'} tone={openDisputes ? 'warn' : 'default'} />
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Commandes en cours" className="lg:col-span-2" actions={<Link to="/app/orders" className="text-sm text-brand-700 underline">Tout voir</Link>}>
          {active.isLoading ? (
            <Spinner />
          ) : active.isError ? (
            <ErrorState error={active.error} />
          ) : active.data!.items.length === 0 ? (
            <EmptyState icon={<ShoppingBag className="size-8" />} title="Aucune commande en cours" action={<Link to="/marketplace"><Button variant="outline">Parcourir la marketplace</Button></Link>} />
          ) : (
            <ul className="divide-y divide-slate-100">
              {active.data!.items.map((o) => (
                <li key={o.id}>
                  <Link to={`/app/orders/${o.id}`} className="flex flex-wrap items-center justify-between gap-2 py-3 hover:bg-slate-50">
                    <span>
                      <span className="block font-medium text-slate-900">{o.title}</span>
                      <span className="text-xs text-slate-500">
                        {o.role === 'BUYER' ? 'Achat' : 'Vente'} · {o.reference} · {timeAgo(o.createdAt)}
                      </span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="tabular text-sm">{formatUsdCents(o.totalUsdCents)}</span>
                      <StatusBadge status={o.status} labels={ORDER_STATUS_LABEL} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Mon compte">
          <ul className="space-y-3 text-sm">
            <li className="flex items-center justify-between">
              <span className="flex items-center gap-2"><IdCard className="size-4 text-slate-400" aria-hidden /> Identité</span>
              <StatusBadge status={me?.kycStatus ?? 'NOT_STARTED'} labels={KYC_STATUS_LABEL} />
            </li>
            <li className="flex items-center justify-between">
              <span className="flex items-center gap-2"><Store className="size-4 text-slate-400" aria-hidden /> Vente</span>
              <span>{isKycApproved(me) ? 'Autorisée' : 'Identité requise'}</span>
            </li>
            <li className="flex items-center justify-between">
              <span className="flex items-center gap-2"><Gavel className="size-4 text-slate-400" aria-hidden /> Litiges</span>
              <Link to="/app/disputes" className="text-brand-700 underline">Voir</Link>
            </li>
          </ul>
        </Card>
      </div>
    </>
  );
}

/* ------------------------------------------------------------- Notifications */

interface Notification {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export function NotificationsPage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const q = useQuery({ queryKey: ['notifications', page, unreadOnly], queryFn: () => api.get<{ items: Notification[]; total: number; unread: number; pageSize: number }>('/api/notifications', { page, unread: unreadOnly ? 'true' : undefined }) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['notifications'] });
  const readAll = useMutation({ mutationFn: () => api.post('/api/notifications/read-all'), onSuccess: refresh });
  const read = useMutation({ mutationFn: (id: string) => api.post(`/api/notifications/${id}/read`), onSuccess: refresh });
  return (
    <>
      <PageHeader
        title="Notifications"
        actions={
          <Button variant="outline" onClick={() => readAll.mutate()} loading={readAll.isPending} disabled={!q.data?.unread}>
            <CheckCheck className="size-4" aria-hidden /> Tout marquer comme lu
          </Button>
        }
      />
      <label className="mb-4 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={unreadOnly} onChange={(e) => (setUnreadOnly(e.target.checked), setPage(1))} /> Non lues uniquement
      </label>
      {q.isLoading ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data!.items.length === 0 ? (
        <EmptyState icon={<Bell className="size-8" />} title="Aucune notification" />
      ) : (
        <>
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
            {q.data!.items.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  className={cx('flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-slate-50', !n.readAt && 'bg-brand-50/50')}
                  onClick={() => {
                    if (!n.readAt) read.mutate(n.id);
                    if (n.link?.startsWith('/')) nav(n.link);
                  }}
                >
                  <span className={cx('mt-1.5 size-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-brand-500')} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-slate-900">{n.title}</span>
                    <span className="block text-sm text-slate-600">{n.body}</span>
                    <span className="text-xs text-slate-400">{formatDateTime(n.createdAt)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Pagination page={page} pageSize={q.data!.pageSize} total={q.data!.total} onPage={setPage} />
        </>
      )}
    </>
  );
}

/* ----------------------------------------------------------------- Paramètres */

interface Profile {
  displayName: string | null;
  bio: string | null;
  city: string | null;
  countryCode: string | null;
  notifyEmail: boolean;
}

export function SettingsPage() {
  const q = useQuery({ queryKey: ['account'], queryFn: () => api.get<{ profile: Profile | null }>('/api/account') });
  return (
    <>
      <PageHeader title="Paramètres" subtitle="Profil, sécurité du compte et sessions." />
      <div className="grid gap-6 lg:grid-cols-2">
        {q.isLoading ? <Spinner /> : q.isError ? <ErrorState error={q.error} /> : <ProfileCard profile={q.data!.profile} />}
        <div className="space-y-6">
          <PasswordCard />
          <MfaCard />
        </div>
      </div>
      <SessionsCard />
    </>
  );
}

function ProfileCard({ profile }: { profile: Profile | null }) {
  const { me: session, refresh } = useAuth();
  const me = session?.user;
  const toast = useToast();
  const locked = me ? ['PENDING', 'IN_REVIEW', 'APPROVED'].includes(me.kycStatus) : false;
  const [f, setF] = useState({
    firstName: me?.firstName ?? '',
    lastName: me?.lastName ?? '',
    displayName: profile?.displayName ?? '',
    bio: profile?.bio ?? '',
    city: profile?.city ?? '',
    countryCode: profile?.countryCode ?? 'BF',
    notifyEmail: profile?.notifyEmail ?? true
  });
  const m = useMutation({
    mutationFn: () => api.patch('/api/account', { ...f, bio: f.bio || null, city: f.city || null, ...(locked ? { firstName: undefined, lastName: undefined } : {}) }),
    onSuccess: () => {
      toast('success', 'Profil enregistré.');
      void refresh();
    }
  });
  const errs = (m.error instanceof ApiError ? m.error.fields : {}) as Record<string, string>;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  return (
    <Card title="Profil">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Prénom(s)" error={errs.firstName} hint={locked ? 'Verrouillé après la vérification d\'identité.' : undefined}>{(p) => <Input {...p} value={f.firstName} onChange={set('firstName')} disabled={locked} />}</Field>
          <Field label="Nom" error={errs.lastName}>{(p) => <Input {...p} value={f.lastName} onChange={set('lastName')} disabled={locked} />}</Field>
        </div>
        <Field label="Nom affiché" error={errs.displayName} hint="Visible par les autres utilisateurs.">{(p) => <Input {...p} value={f.displayName} onChange={set('displayName')} maxLength={60} />}</Field>
        <Field label="Présentation" error={errs.bio}>{(p) => <Textarea {...p} rows={3} value={f.bio} onChange={set('bio')} maxLength={600} />}</Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Ville">{(p) => <Input {...p} value={f.city} onChange={set('city')} maxLength={80} />}</Field>
          <Field label="Pays">
            {(p) => (
              <Select {...p} value={f.countryCode} onChange={set('countryCode')}>
                {UEMOA_COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>{c.name}</option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={f.notifyEmail} onChange={(e) => setF((s) => ({ ...s, notifyEmail: e.target.checked }))} /> Recevoir les notifications importantes par e-mail
        </label>
        <p className="text-xs text-slate-500">E-mail : {me?.email} · Téléphone : {me?.phone ?? '—'} (non modifiables ici : ils servent à la récupération du compte).</p>
        {m.error && !Object.keys(errs).length ? <Alert tone="danger">{errorMessage(m.error)}</Alert> : null}
        <Button type="submit" loading={m.isPending}>Enregistrer</Button>
      </form>
    </Card>
  );
}

function PasswordCard() {
  const toast = useToast();
  const [f, setF] = useState({ currentPassword: '', password: '', passwordConfirm: '' });
  const m = useMutation({
    mutationFn: () => api.post('/api/auth/password/change', f),
    onSuccess: () => {
      setF({ currentPassword: '', password: '', passwordConfirm: '' });
      toast('success', 'Mot de passe modifié. Vos autres sessions ont été fermées.');
    }
  });
  const errs = (m.error instanceof ApiError ? m.error.fields : {}) as Record<string, string>;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  return (
    <Card title="Mot de passe">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <Field label="Mot de passe actuel" error={errs.currentPassword}>{(p) => <Input {...p} type="password" autoComplete="current-password" value={f.currentPassword} onChange={set('currentPassword')} />}</Field>
        <Field label="Nouveau mot de passe" error={errs.password} hint="12 caractères minimum.">{(p) => <Input {...p} type="password" autoComplete="new-password" value={f.password} onChange={set('password')} />}</Field>
        <Field label="Confirmation" error={errs.passwordConfirm}>{(p) => <Input {...p} type="password" autoComplete="new-password" value={f.passwordConfirm} onChange={set('passwordConfirm')} />}</Field>
        {m.error && !Object.keys(errs).length ? <Alert tone="danger">{errorMessage(m.error)}</Alert> : null}
        <Button type="submit" loading={m.isPending} disabled={!f.currentPassword || !f.password}>Modifier</Button>
      </form>
    </Card>
  );
}

function MfaCard() {
  const { me: session, refresh } = useAuth();
  const me = session?.user;
  const toast = useToast();
  const [setup, setSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const start = useMutation({ mutationFn: () => api.post<{ secret: string; otpauthUri: string }>('/api/auth/mfa/setup'), onSuccess: setSetup });
  const enable = useMutation({
    mutationFn: () => api.post('/api/auth/mfa/enable', { code }),
    onSuccess: () => {
      setSetup(null);
      setCode('');
      toast('success', 'Double authentification activée.');
      void refresh();
    }
  });
  const disable = useMutation({
    mutationFn: () => api.post('/api/auth/mfa/disable', { password, code }),
    onSuccess: () => {
      setCode('');
      setPassword('');
      toast('success', 'Double authentification désactivée.');
      void refresh();
    }
  });
  const err = start.error ?? enable.error ?? disable.error;
  return (
    <Card title="Double authentification (TOTP)">
      {me?.mfaEnabled ? (
        <div className="space-y-3">
          <Alert tone="success">Activée : un code de votre application d'authentification est demandé à chaque connexion.</Alert>
          <Field label="Mot de passe">{(p) => <Input {...p} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
          <Field label="Code à 6 chiffres">{(p) => <Input {...p} inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />}</Field>
          <Button variant="danger" onClick={() => disable.mutate()} loading={disable.isPending} disabled={!password || code.length !== 6}>Désactiver</Button>
        </div>
      ) : setup ? (
        <div className="space-y-3">
          <p className="text-sm text-slate-700">Ajoutez ce compte dans votre application d'authentification (Google Authenticator, Aegis, 2FAS…) avec la clé ci-dessous, puis saisissez le code affiché.</p>
          <p className="break-all rounded bg-slate-100 p-2 font-mono text-sm">{setup.secret}</p>
          <a href={setup.otpauthUri} className="text-sm text-brand-700 underline">Ouvrir dans l'application (sur mobile)</a>
          <Field label="Code à 6 chiffres">{(p) => <Input {...p} inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />}</Field>
          <Button onClick={() => enable.mutate()} loading={enable.isPending} disabled={code.length !== 6}>Activer</Button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-slate-700">Recommandée : protège votre compte même si votre mot de passe est compromis.</p>
          <Button variant="outline" onClick={() => start.mutate()} loading={start.isPending}>Configurer</Button>
        </div>
      )}
      {err ? <Alert tone="danger" className="mt-3">{errorMessage(err)}</Alert> : null}
    </Card>
  );
}

function SessionsCard() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['sessions'], queryFn: () => api.get<{ sessions: Array<{ id: string; created_at: string; last_seen_at: string; ip: string; user_agent: string; current: boolean }> }>('/api/auth/sessions') });
  const refresh = () => qc.invalidateQueries({ queryKey: ['sessions'] });
  const revoke = useMutation({ mutationFn: (id: string) => api.del(`/api/auth/sessions/${id}`), onSuccess: refresh });
  const others = useMutation({ mutationFn: () => api.post<{ revoked: number }>('/api/auth/sessions/revoke-others'), onSuccess: (r) => (toast('success', `${r.revoked} session(s) fermée(s).`), refresh()) });
  return (
    <Card title="Sessions actives" className="mt-6" actions={<Button size="sm" variant="outline" onClick={() => others.mutate()} loading={others.isPending}>Fermer les autres sessions</Button>}>
      {q.isLoading ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} />
      ) : (
        <ul className="divide-y divide-slate-100 text-sm">
          {q.data!.sessions.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0">
                <span className="block truncate">{s.user_agent || 'Navigateur inconnu'}</span>
                <span className="text-xs text-slate-500">
                  {s.ip} · ouverte le {formatDateTime(s.created_at)} · active {timeAgo(s.last_seen_at)}
                </span>
              </span>
              {s.current ? <span className="text-xs font-medium text-brand-700">Session actuelle</span> : <Button size="sm" variant="ghost" onClick={() => revoke.mutate(s.id)}>Fermer</Button>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
