import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ShoppingBag } from 'lucide-react';
import { HISTORY_FILTER_LABEL, ORDER_STATUS_LABEL, type HistoryFilter } from '@kolis/shared';
import { Badge, EmptyState, ErrorState, Input, PageHeader, Pagination, Select, Spinner, StatusBadge, formatDate, formatUsdCents } from '@kolis/ui';
import { api } from '../lib/api.ts';

interface OrderRow {
  id: string;
  reference: string;
  role: 'BUYER' | 'SELLER';
  title: string;
  status: string;
  escrowStatus: string;
  asset: string | null;
  totalUsdCents: number;
  counterparty: { id: string; displayName: string };
  createdAt: string;
  hasDispute: boolean;
  isDemo: boolean;
}

export function OrdersPage() {
  const [params, setParams] = useSearchParams();
  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    if (k !== 'page') p.delete('page');
    setParams(p);
  };
  const query = { role: params.get('role') ?? 'ALL', filter: params.get('filter') ?? 'ALL', q: params.get('q') ?? '', page: Number(params.get('page') ?? 1) };
  const q = useQuery({ queryKey: ['orders', query], queryFn: () => api.get<{ items: OrderRow[]; total: number; page: number; pageSize: number }>('/api/orders', query) });
  return (
    <>
      <PageHeader title="Mes commandes" subtitle="Achats et ventes, avec l'état du paiement en séquestre." />
      <div className="mb-4 flex flex-wrap gap-2">
        <Select value={query.role} onChange={(e) => set('role', e.target.value)} className="w-40" aria-label="Rôle">
          <option value="ALL">Achats et ventes</option>
          <option value="BUYER">Mes achats</option>
          <option value="SELLER">Mes ventes</option>
        </Select>
        <Select value={query.filter} onChange={(e) => set('filter', e.target.value)} className="w-48" aria-label="Statut">
          {(Object.keys(HISTORY_FILTER_LABEL) as HistoryFilter[]).map((k) => (
            <option key={k} value={k}>{HISTORY_FILTER_LABEL[k]}</option>
          ))}
        </Select>
        <Input defaultValue={query.q} placeholder="Référence ou titre" className="w-56" onKeyDown={(e) => e.key === 'Enter' && set('q', (e.target as HTMLInputElement).value.trim())} aria-label="Rechercher une commande" />
      </div>
      {q.isLoading ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data!.items.length === 0 ? (
        <EmptyState title="Aucune commande" icon={<ShoppingBag className="size-8" />} action={<Link to="/marketplace" className="font-medium text-brand-700">Parcourir la marketplace</Link>}>
          Vos achats et ventes apparaîtront ici.
        </EmptyState>
      ) : (
        <>
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Commande</th>
                  <th className="hidden px-4 py-3 md:table-cell">Avec</th>
                  <th className="px-4 py-3">Montant</th>
                  <th className="px-4 py-3">Statut</th>
                  <th className="hidden px-4 py-3 sm:table-cell">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {q.data!.items.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <Link to={`/app/orders/${o.id}`} className="font-medium text-slate-900 hover:text-brand-700">{o.title}</Link>
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                        {o.reference} <Badge tone={o.role === 'BUYER' ? 'info' : 'neutral'}>{o.role === 'BUYER' ? 'Achat' : 'Vente'}</Badge>
                        {o.isDemo && <Badge tone="warning">Démo</Badge>}
                      </div>
                    </td>
                    <td className="hidden px-4 py-3 md:table-cell">{o.counterparty.displayName}</td>
                    <td className="px-4 py-3 tabular">{formatUsdCents(o.totalUsdCents)}</td>
                    <td className="px-4 py-3"><StatusBadge status={o.status} labels={ORDER_STATUS_LABEL} /></td>
                    <td className="hidden px-4 py-3 text-slate-500 sm:table-cell">{formatDate(o.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={q.data!.page} pageSize={q.data!.pageSize} total={q.data!.total} onPage={(p) => set('page', String(p))} />
        </>
      )}
    </>
  );
}
