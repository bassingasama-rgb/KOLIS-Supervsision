import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ORDER_STATUS_LABEL, PAYMENT_ASSET_INFO, type PaymentAsset } from '@kolis/shared';
import { Card, EmptyState, ErrorState, PageHeader, Select, Spinner, Stat, formatDate, formatDateTime, formatUsdCents } from '@kolis/ui';
import { api } from '../lib/api.ts';
import { useAdmin } from '../lib/auth.tsx';

interface Dashboard {
  widgets: {
    users?: { total: number; last7Days: number; restricted: number };
    kyc?: { pending: number; inReview: number; flagged: number };
    orders?: { byStatus: Record<string, number>; fundedEscrows: number; anomalies: number };
    disputes?: { open: number; overdue: number; decisionsToApprove: number };
    marketplace?: { activeListings: number; suspendedListings: number; openReports: number };
  };
  generatedAt: string;
}

export function DashboardPage() {
  const { me, can } = useAdmin();
  const q = useQuery({ queryKey: ['admin-dashboard'], queryFn: () => api.get<Dashboard>('/admin-api/dashboard'), enabled: can('dashboard.view'), refetchInterval: 60_000 });
  if (!can('dashboard.view')) {
    return (
      <>
        <PageHeader title={`Bonjour ${me?.admin.fullName ?? ''}`} />
        <EmptyState title="Tableau de bord non autorisé">Votre rôle ne donne pas accès aux indicateurs globaux. Utilisez le menu pour accéder à vos espaces de travail.</EmptyState>
      </>
    );
  }
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const w = q.data!.widgets;
  const link = (to: string, children: React.ReactNode) => <Link to={to} className="block rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-400">{children}</Link>;
  return (
    <>
      <PageHeader title="Tableau de bord" subtitle={`Données réelles (hors démonstration) — mises à jour ${formatDateTime(q.data!.generatedAt)}`} />
      <div className="space-y-8">
        {w.kyc && (
          <section>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Vérifications d'identité</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              {link('/kyc?status=PENDING', <Stat label="En attente" value={w.kyc.pending} tone={w.kyc.pending ? 'warn' : 'default'} />)}
              {link('/kyc?status=IN_REVIEW', <Stat label="En cours d'examen" value={w.kyc.inReview} />)}
              <Stat label="Avec alertes antifraude" value={w.kyc.flagged} tone={w.kyc.flagged ? 'danger' : 'default'} />
            </div>
          </section>
        )}
        {w.disputes && (
          <section>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Litiges</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              {link('/disputes', <Stat label="Ouverts" value={w.disputes.open} tone={w.disputes.open ? 'warn' : 'default'} />)}
              <Stat label="Délai de réponse dépassé" value={w.disputes.overdue} tone={w.disputes.overdue ? 'danger' : 'default'} />
              {link('/disputes', <Stat label="Décisions à valider (2ᵉ administrateur)" value={w.disputes.decisionsToApprove} tone={w.disputes.decisionsToApprove ? 'warn' : 'default'} />)}
            </div>
          </section>
        )}
        {w.orders && (
          <section>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Commandes et séquestres</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              {link('/transactions?escrowStatus=FUNDED', <Stat label="Séquestres financés" value={w.orders.fundedEscrows} />)}
              <Stat label="Anomalies (30 jours)" value={w.orders.anomalies} tone={w.orders.anomalies ? 'danger' : 'default'} hint="Paiements invalides, retards, incohérences de chaîne" />
              <Stat label="Commandes (toutes)" value={Object.values(w.orders.byStatus).reduce((a, b) => a + b, 0)} />
            </div>
            {Object.keys(w.orders.byStatus).length > 0 && (
              <Card className="mt-4" title="Répartition par statut">
                <ul className="grid gap-x-8 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-3">
                  {Object.entries(w.orders.byStatus).map(([s, n]) => (
                    <li key={s} className="flex justify-between border-b border-slate-100 py-1">
                      <Link to={`/transactions?orderStatus=${s}`} className="hover:underline">{ORDER_STATUS_LABEL[s as keyof typeof ORDER_STATUS_LABEL] ?? s}</Link>
                      <span className="tabular font-medium">{n}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </section>
        )}
        <div className="grid gap-8 lg:grid-cols-2">
          {w.users && (
            <section>
              <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Utilisateurs</h2>
              <div className="grid gap-4 sm:grid-cols-3">
                {link('/users', <Stat label="Comptes" value={w.users.total} />)}
                <Stat label="Nouveaux (7 j)" value={w.users.last7Days} />
                {link('/users?accountStatus=SUSPENDED', <Stat label="Restreints / suspendus" value={w.users.restricted} />)}
              </div>
            </section>
          )}
          {w.marketplace && (
            <section>
              <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Marketplace</h2>
              <div className="grid gap-4 sm:grid-cols-3">
                <Stat label="Annonces actives" value={w.marketplace.activeListings} />
                {link('/moderation?status=SUSPENDED', <Stat label="Suspendues" value={w.marketplace.suspendedListings} />)}
                {link('/reports?status=OPEN', <Stat label="Signalements ouverts" value={w.marketplace.openReports} tone={w.marketplace.openReports ? 'warn' : 'default'} />)}
              </div>
            </section>
          )}
        </div>
      </div>
    </>
  );
}

interface Stats {
  days: number;
  signups: Array<{ day: string; n: number }>;
  securedVolume: Array<{ day: string; usdCents: number; orders: number }>;
  byAsset: Array<{ asset: string; orders: number; usdCents: number }>;
  outcomes: Record<string, number>;
  disputesOpened: Array<{ day: string; n: number }>;
  collectedFeesUsdCents: number;
  notice: string;
}

export function StatsPage() {
  const [days, setDays] = useState(30);
  const q = useQuery({ queryKey: ['admin-stats', days], queryFn: () => api.get<Stats>('/admin-api/stats', { days }) });
  const sum = (xs: Array<{ n: number }>) => xs.reduce((a, b) => a + b.n, 0);
  return (
    <>
      <PageHeader
        title="Statistiques"
        subtitle={q.data?.notice}
        actions={
          <Select value={days} onChange={(e) => setDays(Number(e.target.value))} className="w-44" aria-label="Période">
            <option value={7}>7 derniers jours</option>
            <option value={30}>30 derniers jours</option>
            <option value={90}>90 derniers jours</option>
            <option value={365}>12 derniers mois</option>
          </Select>
        }
      />
      {q.isLoading ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Inscriptions" value={sum(q.data!.signups)} />
            <Stat label="Volume sécurisé" value={formatUsdCents(q.data!.securedVolume.reduce((a, b) => a + b.usdCents, 0))} hint={`${q.data!.securedVolume.reduce((a, b) => a + b.orders, 0)} commande(s) payée(s)`} />
            <Stat label="Litiges ouverts" value={sum(q.data!.disputesOpened)} />
            <Stat label="Frais perçus" value={formatUsdCents(q.data!.collectedFeesUsdCents)} />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Par actif">
              {q.data!.byAsset.length === 0 ? (
                <p className="text-sm text-slate-500">Aucun paiement confirmé sur la période.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="text-left text-xs uppercase text-slate-500">
                    <tr><th className="py-2">Actif</th><th className="py-2 text-right">Commandes</th><th className="py-2 text-right">Montant</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {q.data!.byAsset.map((b) => (
                      <tr key={b.asset}>
                        <td className="py-2">{PAYMENT_ASSET_INFO[b.asset as PaymentAsset]?.label ?? b.asset}</td>
                        <td className="tabular py-2 text-right">{b.orders}</td>
                        <td className="tabular py-2 text-right">{formatUsdCents(b.usdCents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
            <Card title="Issues des commandes">
              {Object.keys(q.data!.outcomes).length === 0 ? (
                <p className="text-sm text-slate-500">Aucune commande clôturée sur la période.</p>
              ) : (
                <ul className="divide-y divide-slate-100 text-sm">
                  {Object.entries(q.data!.outcomes).map(([s, n]) => (
                    <li key={s} className="flex justify-between py-2">
                      <span>{ORDER_STATUS_LABEL[s as keyof typeof ORDER_STATUS_LABEL] ?? s}</span>
                      <span className="tabular font-medium">{n}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Volume sécurisé par jour" className="lg:col-span-2">
              {q.data!.securedVolume.length === 0 ? (
                <p className="text-sm text-slate-500">Aucun paiement confirmé sur la période.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="text-left text-xs uppercase text-slate-500">
                    <tr><th className="py-2">Jour</th><th className="py-2 text-right">Commandes</th><th className="py-2 text-right">Montant</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {q.data!.securedVolume.map((v) => (
                      <tr key={v.day}>
                        <td className="py-2">{formatDate(v.day)}</td>
                        <td className="tabular py-2 text-right">{v.orders}</td>
                        <td className="tabular py-2 text-right">{formatUsdCents(v.usdCents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          </div>
        </>
      )}
    </>
  );
}
