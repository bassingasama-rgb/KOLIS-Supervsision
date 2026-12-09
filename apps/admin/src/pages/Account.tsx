import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, LogOut } from 'lucide-react';
import { Alert, ApiError, Badge, Button, Card, DefinitionList, EmptyState, ErrorState, Field, Input, NotificationList, PageHeader, Pagination, Spinner, errorMessage, formatDateTime, timeAgo, useToast, type NotificationItem } from '@kolis/ui';
import { api } from '../lib/api.ts';
import { useAdmin } from '../lib/auth.tsx';
import { AccessTable } from './Audit.tsx';

export function NotificationsPage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { refresh: refreshMe } = useAdmin();
  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const q = useQuery({
    queryKey: ['admin-notifications', page, unreadOnly],
    queryFn: () => api.get<{ items: NotificationItem[]; total: number; unread: number; pageSize: number }>('/admin-api/notifications', { page, unread: unreadOnly ? 'true' : undefined })
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['admin-notifications'] });
    void refreshMe();
  };
  const readAll = useMutation({ mutationFn: () => api.post('/admin-api/notifications/read-all'), onSuccess: refresh });
  const read = useMutation({ mutationFn: (id: string) => api.post(`/admin-api/notifications/${id}/read`), onSuccess: refresh });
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
          <NotificationList
            items={q.data!.items}
            onOpen={(n) => {
              if (!n.readAt) read.mutate(n.id);
              if (n.link?.startsWith('/')) nav(n.link);
            }}
          />
          <Pagination page={page} pageSize={q.data!.pageSize} total={q.data!.total} onPage={setPage} />
        </>
      )}
    </>
  );
}

interface Session {
  id: string;
  created_at: string;
  last_seen_at: string;
  ip: string;
  user_agent: string;
  current: boolean;
}

interface AccessEntry {
  action: string;
  resource: string | null;
  ip: string | null;
  user_agent: string | null;
  success: number;
  created_at: string;
}

export function AccountPage() {
  const { me } = useAdmin();
  const admin = me!.admin;
  return (
    <>
      <PageHeader title="Mon compte" subtitle="Vos privilèges sont définis par le propriétaire : vous ne pouvez pas les modifier vous-même." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Identité et rôle">
          <DefinitionList
            items={[
              ['Nom', admin.fullName],
              ['E-mail', admin.email],
              ['Niveau', admin.isOwner ? <Badge key="o" tone="brand">Propriétaire / Super Admin</Badge> : 'Administrateur'],
              ['Double authentification', <Badge key="m" tone={admin.mfaEnabled ? 'success' : 'danger'}>{admin.mfaEnabled ? 'Activée (TOTP)' : 'Non activée'}</Badge>],
              ['Arbitre BNB Smart Chain', admin.arbitratorAddressBsc ? <span key="b" className="break-all font-mono text-xs">{admin.arbitratorAddressBsc}</span> : '—'],
              ['Arbitre TRON', admin.arbitratorAddressTron ? <span key="t" className="break-all font-mono text-xs">{admin.arbitratorAddressTron}</span> : '—']
            ]}
          />
          {!admin.isOwner && (
            <details className="mt-4 text-sm">
              <summary className="cursor-pointer text-slate-600">Permissions effectives ({admin.permissions.length})</summary>
              <ul className="mt-2 flex flex-wrap gap-1">
                {admin.permissions.map((p) => (
                  <li key={p}><Badge>{p}</Badge></li>
                ))}
              </ul>
            </details>
          )}
        </Card>
        <PasswordCard />
        <SessionsCard />
        <MyAccessLog />
      </div>
    </>
  );
}

function PasswordCard() {
  const toast = useToast();
  const empty = { currentPassword: '', password: '', passwordConfirm: '' };
  const [f, setF] = useState(empty);
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: () => api.post('/admin-api/auth/password/change', f),
    onSuccess: () => {
      setF(empty);
      toast('success', 'Mot de passe modifié. Vos autres sessions ont été fermées.');
      void qc.invalidateQueries({ queryKey: ['admin-sessions'] });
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
        <Field label="Nouveau mot de passe" error={errs.password} hint="12 caractères minimum, avec des lettres et des chiffres.">{(p) => <Input {...p} type="password" autoComplete="new-password" value={f.password} onChange={set('password')} />}</Field>
        <Field label="Confirmation" error={errs.passwordConfirm}>{(p) => <Input {...p} type="password" autoComplete="new-password" value={f.passwordConfirm} onChange={set('passwordConfirm')} />}</Field>
        {m.error && !Object.keys(errs).length ? <Alert tone="danger">{errorMessage(m.error)}</Alert> : null}
        <Button type="submit" loading={m.isPending} disabled={!f.currentPassword || !f.password}>Modifier</Button>
      </form>
    </Card>
  );
}

function SessionsCard() {
  const toast = useToast();
  const q = useQuery({ queryKey: ['admin-sessions'], queryFn: () => api.get<{ sessions: Session[] }>('/admin-api/auth/sessions') });
  const revoke = useMutation({
    mutationFn: () => api.post<{ revoked: number }>('/admin-api/auth/sessions/revoke-others'),
    onSuccess: (r) => {
      toast('success', `${r.revoked} session(s) fermée(s).`);
      void q.refetch();
    }
  });
  return (
    <Card
      title="Sessions actives"
      actions={
        <Button size="sm" variant="outline" onClick={() => revoke.mutate()} loading={revoke.isPending} disabled={(q.data?.sessions.length ?? 0) < 2}>
          <LogOut className="size-4" aria-hidden /> Fermer les autres
        </Button>
      }
    >
      {q.isLoading ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <ul className="divide-y divide-slate-100 text-sm">
          {q.data!.sessions.map((s) => (
            <li key={s.id} className="py-2">
              <p className="truncate" title={s.user_agent}>{s.user_agent || 'Navigateur inconnu'}</p>
              <p className="text-xs text-slate-500">
                {s.ip} · ouverte {formatDateTime(s.created_at)} · active {timeAgo(s.last_seen_at)} {s.current && <Badge tone="success">Cette session</Badge>}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function MyAccessLog() {
  const q = useQuery({ queryKey: ['admin-my-access'], queryFn: () => api.get<{ entries: AccessEntry[] }>('/admin-api/auth/access-log') });
  return (
    <div className="lg:col-span-2">
      <h2 className="mb-2 font-semibold">Mon journal d'accès (50 derniers)</h2>
      {q.isLoading ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data!.entries.length === 0 ? (
        <p className="text-sm text-slate-500">Aucune entrée.</p>
      ) : (
        <AccessTable items={q.data!.entries.map((e) => ({ adminId: null, email: null, action: e.action, resource: e.resource, ip: e.ip, userAgent: e.user_agent, success: e.success === 1, createdAt: e.created_at }))} />
      )}
    </div>
  );
}

