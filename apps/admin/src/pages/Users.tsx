import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { KYC_STATUS_LABEL, NETWORK_FAMILY_LABEL, ORDER_STATUS_LABEL, type NetworkFamily } from '@kolis/shared';
import { Alert, Badge, Button, Card, DefinitionList, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Pagination, Select, Spinner, StatusBadge, Textarea, errorMessage, formatDate, formatDateTime, formatUsdCents, useToast } from '@kolis/ui';
import { api } from '../lib/api.ts';
import { useAdmin } from '../lib/auth.tsx';

export const ACCOUNT_STATUS_LABEL: Record<string, string> = { ACTIVE: 'Actif', RESTRICTED: 'Restreint', SUSPENDED: 'Suspendu' };

interface UserSummary {
  id: string;
  email: string;
  phone: string;
  firstName: string;
  lastName: string;
  accountStatus: string;
  kycStatus: string;
  emailVerified: boolean;
  phoneVerified: boolean;
  isDemo: boolean;
  createdAt: string;
}

export function UsersPage() {
  const [params, setParams] = useSearchParams();
  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    if (k !== 'page') p.delete('page');
    setParams(p);
  };
  const query = { search: params.get('search') ?? '', accountStatus: params.get('accountStatus') ?? '', kycStatus: params.get('kycStatus') ?? '', page: Number(params.get('page') ?? 1) };
  const q = useQuery({ queryKey: ['admin-users', query], queryFn: () => api.get<{ items: UserSummary[]; total: number; pageSize: number }>('/admin-api/users', query) });
  return (
    <>
      <PageHeader title="Utilisateurs" subtitle="Comptes KOLIS-BF. Chaque consultation de fiche est journalisée." />
      <div className="mb-4 flex flex-wrap gap-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            set('search', String(new FormData(e.currentTarget).get('search') ?? '').trim());
          }}
        >
          <Input name="search" defaultValue={query.search} placeholder="Nom, e-mail, téléphone, identifiant…" className="w-72" aria-label="Rechercher" />
        </form>
        <Select value={query.accountStatus} onChange={(e) => set('accountStatus', e.target.value)} className="w-44" aria-label="Statut du compte">
          <option value="">Tous les comptes</option>
          {Object.entries(ACCOUNT_STATUS_LABEL).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </Select>
        <Select value={query.kycStatus} onChange={(e) => set('kycStatus', e.target.value)} className="w-56" aria-label="Statut KYC">
          <option value="">Tous les statuts KYC</option>
          {Object.entries(KYC_STATUS_LABEL).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </Select>
      </div>
      {q.isLoading ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data!.items.length === 0 ? (
        <EmptyState title="Aucun utilisateur" />
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Utilisateur</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">KYC</th>
                  <th className="px-4 py-3">Compte</th>
                  <th className="px-4 py-3">Inscrit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {q.data!.items.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <Link to={`/users/${u.id}`} className="font-medium text-slate-900 hover:underline">{u.firstName} {u.lastName}</Link>
                      {u.isDemo && <Badge tone="warning" className="ml-2">Démo</Badge>}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {u.email} {!u.emailVerified && <Badge>non vérifié</Badge>}
                      <span className="block text-xs">{u.phone}</span>
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={u.kycStatus} labels={KYC_STATUS_LABEL} /></td>
                    <td className="px-4 py-3"><StatusBadge status={u.accountStatus} labels={ACCOUNT_STATUS_LABEL} /></td>
                    <td className="px-4 py-3 text-slate-600">{formatDate(u.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={query.page} pageSize={q.data!.pageSize} total={q.data!.total} onPage={(p) => set('page', String(p))} />
        </>
      )}
    </>
  );
}

interface UserDetail {
  user: UserSummary & { statusReason: string | null; mfaEnabled: boolean; lockedUntil: string | null; updatedAt: string };
  profile: { displayName: string; city: string | null; countryCode: string | null; bio: string | null } | null;
  kyc: { id: string; status: string; countryCode: string; documentType: string; fraudFlags: string[]; submittedAt: string; decidedAt: string | null } | null;
  stats: { listings: number; ordersAsBuyer: number; ordersAsSeller: number; disputes: number; reportsAgainst: number };
  wallets: {
    notice: string;
    receivingAddresses: Array<{ id: string; family: NetworkFamily; address: string; status: string; label: string | null; createdAt: string; activatesAt: string | null }>;
    connections: Array<{ family: NetworkFamily; address: string; walletType: string | null; verifiedAt: string; revokedAt: string | null }>;
    history: Array<{ action: string; family: NetworkFamily; address: string; details: string | null; at: string }>;
  };
  recentOrders: Array<{ id: string; reference: string; status: string; totalUsdCents: number; role: 'BUYER' | 'SELLER'; createdAt: string }>;
}

export function UserDetailPage() {
  const { id = '' } = useParams();
  const { can } = useAdmin();
  const qc = useQueryClient();
  const toast = useToast();
  const [target, setTarget] = useState<'ACTIVE' | 'RESTRICTED' | 'SUSPENDED' | null>(null);
  const [reason, setReason] = useState('');
  const q = useQuery({ queryKey: ['admin-user', id], queryFn: () => api.get<UserDetail>(`/admin-api/users/${id}`) });
  const m = useMutation({
    mutationFn: () => api.post(`/admin-api/users/${id}/status`, { status: target, reason }),
    onSuccess: () => {
      toast('success', 'Statut du compte modifié. L\'utilisateur est notifié.');
      setTarget(null);
      setReason('');
      void qc.invalidateQueries({ queryKey: ['admin-user', id] });
      void qc.invalidateQueries({ queryKey: ['admin-users'] });
    }
  });
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data!;
  const u = d.user;
  return (
    <>
      <Link to="/users" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="size-4" aria-hidden /> Utilisateurs
      </Link>
      <PageHeader
        title={`${u.firstName} ${u.lastName}`}
        subtitle={<>{d.profile?.displayName ? `« ${d.profile.displayName} » · ` : ''}<span className="font-mono text-xs">{u.id}</span></>}
        actions={<StatusBadge status={u.accountStatus} labels={ACCOUNT_STATUS_LABEL} />}
      />
      {u.statusReason && <Alert tone="warning" className="mb-4" title="Motif du statut actuel">{u.statusReason}</Alert>}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Activité">
            <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
              {[
                ['Annonces', d.stats.listings],
                ['Achats', d.stats.ordersAsBuyer],
                ['Ventes', d.stats.ordersAsSeller],
                ['Litiges', d.stats.disputes],
                ['Signalements reçus', d.stats.reportsAgainst]
              ].map(([l, v]) => (
                <div key={String(l)} className="rounded-lg bg-slate-50 p-3">
                  <p className="text-xs text-slate-500">{l}</p>
                  <p className="tabular text-lg font-semibold">{v}</p>
                </div>
              ))}
            </div>
          </Card>
          <Card title="Commandes récentes">
            {d.recentOrders.length === 0 ? (
              <p className="text-sm text-slate-500">Aucune commande.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {d.recentOrders.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      {can(['transactions.view', 'support.view']) ? <Link to={`/transactions/${o.id}`} className="font-mono hover:underline">{o.reference}</Link> : <span className="font-mono">{o.reference}</span>}
                      <span className="ml-2 text-xs text-slate-500">{o.role === 'BUYER' ? 'Achat' : 'Vente'} · {formatDate(o.createdAt)}</span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="tabular">{formatUsdCents(o.totalUsdCents)}</span>
                      <StatusBadge status={o.status} labels={ORDER_STATUS_LABEL} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Wallets et adresses de réception">
            <Alert tone="info" className="mb-3">{d.wallets.notice}</Alert>
            <h3 className="mb-1 text-sm font-semibold">Adresses de réception</h3>
            {d.wallets.receivingAddresses.length === 0 ? (
              <p className="mb-3 text-sm text-slate-500">Aucune.</p>
            ) : (
              <ul className="mb-3 space-y-1 text-sm">
                {d.wallets.receivingAddresses.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span><Badge>{NETWORK_FAMILY_LABEL[a.family]}</Badge> <span className="font-mono text-xs">{a.address}</span></span>
                    <StatusBadge status={a.status} />
                  </li>
                ))}
              </ul>
            )}
            <h3 className="mb-1 text-sm font-semibold">Wallets connectés (preuve de propriété)</h3>
            {d.wallets.connections.length === 0 ? (
              <p className="mb-3 text-sm text-slate-500">Aucun.</p>
            ) : (
              <ul className="mb-3 space-y-1 text-sm">
                {d.wallets.connections.map((c, i) => (
                  <li key={i}>
                    <Badge>{NETWORK_FAMILY_LABEL[c.family]}</Badge> <span className="font-mono text-xs">{c.address}</span> <span className="text-xs text-slate-500">{c.walletType} · {c.revokedAt ? 'déconnecté' : `vérifié le ${formatDate(c.verifiedAt)}`}</span>
                  </li>
                ))}
              </ul>
            )}
            {d.wallets.history.length > 0 && (
              <>
                <h3 className="mb-1 text-sm font-semibold">Historique des adresses</h3>
                <ul className="space-y-1 text-xs text-slate-600">
                  {d.wallets.history.map((h, i) => (
                    <li key={i}>{formatDateTime(h.at)} — {h.action} — {NETWORK_FAMILY_LABEL[h.family]} <span className="font-mono">{h.address}</span>{h.details ? ` (${h.details})` : ''}</li>
                  ))}
                </ul>
              </>
            )}
          </Card>
        </div>
        <div className="space-y-6">
          <Card title="Identité">
            <DefinitionList
              items={[
                ['E-mail', <span key="e">{u.email} {u.emailVerified ? <Badge tone="success">vérifié</Badge> : <Badge>non vérifié</Badge>}</span>],
                ['Téléphone', <span key="p">{u.phone} {u.phoneVerified ? <Badge tone="success">vérifié</Badge> : <Badge>non vérifié</Badge>}</span>],
                ['KYC', <StatusBadge key="k" status={u.kycStatus} labels={KYC_STATUS_LABEL} />],
                ['MFA', u.mfaEnabled ? 'Activée' : 'Non activée'],
                ['Ville', d.profile?.city ?? '—'],
                ['Inscrit le', formatDateTime(u.createdAt)]
              ]}
            />
            {d.kyc && can('kyc.view') && <Link to={`/kyc/${d.kyc.id}`} className="mt-3 inline-block text-sm underline">Voir la demande KYC</Link>}
          </Card>
          {can('users.manage') && (
            <Card title="Statut du compte">
              <p className="mb-3 text-xs text-slate-500">Restreint : achats, ventes et paiements bloqués. Suspendu : connexion impossible et sessions fermées. Les fonds déjà en séquestre restent régis par le contrat.</p>
              <div className="flex flex-col gap-2">
                {u.accountStatus !== 'ACTIVE' && <Button onClick={() => setTarget('ACTIVE')}>Réactiver</Button>}
                {u.accountStatus !== 'RESTRICTED' && <Button variant="outline" onClick={() => setTarget('RESTRICTED')}>Restreindre</Button>}
                {u.accountStatus !== 'SUSPENDED' && <Button variant="danger" onClick={() => setTarget('SUSPENDED')}>Suspendre</Button>}
              </div>
            </Card>
          )}
        </div>
      </div>
      <Modal
        open={!!target}
        onClose={() => setTarget(null)}
        title={target ? `Passer le compte en « ${ACCOUNT_STATUS_LABEL[target]} »` : ''}
        footer={
          <>
            <Button variant="ghost" onClick={() => setTarget(null)}>Annuler</Button>
            <Button variant={target === 'SUSPENDED' ? 'danger' : 'primary'} disabled={reason.trim().length < 10} loading={m.isPending} onClick={() => m.mutate()}>Confirmer</Button>
          </>
        }
      >
        <Field label="Motif (communiqué à l'utilisateur et journalisé)" hint="10 caractères minimum.">
          {(p) => <Textarea {...p} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />}
        </Field>
        {m.error ? <Alert tone="danger" className="mt-3">{errorMessage(m.error)}</Alert> : null}
      </Modal>
    </>
  );
}
