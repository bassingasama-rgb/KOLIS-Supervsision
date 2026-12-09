import { Link, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ExternalLink, Lock } from 'lucide-react';
import { DELIVERY_STATUS_LABEL, ESCROW_STATUS_LABEL, ORDER_STATUS_LABEL, PAYMENT_ASSETS, PAYMENT_ASSET_INFO, PAYMENT_STATUS_LABEL, type PaymentAsset } from '@kolis/shared';
import { Alert, Badge, Card, DefinitionList, EmptyState, ErrorState, Input, PageHeader, Pagination, Select, Spinner, Stat, StatusBadge, formatBaseUnits, formatDateTime, formatUsdCents, formatXof, shortAddress } from '@kolis/ui';
import { api } from '../lib/api.ts';
import { useAdmin } from '../lib/auth.tsx';

const assetLabel = (a: string | null) => (a ? (PAYMENT_ASSET_INFO[a as PaymentAsset]?.label ?? a) : '—');
type TxLink = { hash: string; url: string | null } | null;

function TxRef({ tx }: { tx: TxLink }) {
  if (!tx) return <>—</>;
  return tx.url ? (
    <a href={tx.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-xs underline">
      {shortAddress(tx.hash, 8)} <ExternalLink className="size-3" aria-hidden />
    </a>
  ) : (
    <span className="font-mono text-xs" title={tx.hash}>{shortAddress(tx.hash, 8)}</span>
  );
}

interface TxRow {
  orderId: string;
  orderReference: string;
  transactionReference: string;
  orderStatus: string;
  paymentStatus: string;
  escrowStatus: string;
  asset: string | null;
  network: string | null;
  totalUsdCents: number;
  totalBaseUnits: string | null;
  decimals: number | null;
  fundingTx: TxLink;
  isDemo: boolean;
  updatedAt: string;
}

interface EscrowSummary {
  items: Array<{ network: string; networkLabel: string; isTestnet: boolean; asset: string; decimals: number; escrowCount: number; fundedBaseUnits: string; disputedBaseUnits: string }>;
  anomalies: number;
  unprocessedChainEvents: number;
  notice: string;
}

export function TransactionsPage() {
  const { can } = useAdmin();
  const [params, setParams] = useSearchParams();
  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    if (k !== 'page') p.delete('page');
    setParams(p);
  };
  const query = {
    search: params.get('search') ?? '',
    orderStatus: params.get('orderStatus') ?? '',
    escrowStatus: params.get('escrowStatus') ?? '',
    paymentStatus: params.get('paymentStatus') ?? '',
    asset: params.get('asset') ?? '',
    page: Number(params.get('page') ?? 1)
  };
  const q = useQuery({ queryKey: ['admin-tx', query], queryFn: () => api.get<{ items: TxRow[]; total: number; pageSize: number }>('/admin-api/transactions', query) });
  const summary = useQuery({ queryKey: ['admin-escrows'], queryFn: () => api.get<EscrowSummary>('/admin-api/transactions/escrows/summary'), enabled: can('transactions.view') });
  return (
    <>
      <PageHeader title="Transactions & séquestres" subtitle="Supervision en lecture seule : aucune fonction de l'administration ne peut déplacer des fonds." />
      {summary.data && (
        <div className="mb-6 space-y-3">
          <Alert tone="info">
            <span className="flex items-start gap-2"><Lock className="mt-0.5 size-4 shrink-0" aria-hidden /> {summary.data.notice}</span>
          </Alert>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {summary.data.items.map((s) => (
              <Stat
                key={`${s.network}-${s.asset}`}
                label={`${assetLabel(s.asset)} — ${s.networkLabel}${s.isTestnet ? ' (test)' : ''}`}
                value={formatBaseUnits(s.fundedBaseUnits, s.decimals)}
                hint={`${s.escrowCount} séquestre(s) · dont en litige : ${formatBaseUnits(s.disputedBaseUnits, s.decimals)}`}
              />
            ))}
            <Stat label="Anomalies détectées" value={summary.data.anomalies} tone={summary.data.anomalies ? 'danger' : 'default'} />
            <Stat label="Événements de chaîne en attente" value={summary.data.unprocessedChainEvents} tone={summary.data.unprocessedChainEvents ? 'warn' : 'default'} />
          </div>
        </div>
      )}
      <div className="mb-4 flex flex-wrap gap-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            set('search', String(new FormData(e.currentTarget).get('search') ?? '').trim());
          }}
        >
          <Input name="search" defaultValue={query.search} placeholder="Référence, hash, adresse, orderRef…" className="w-72" aria-label="Rechercher" />
        </form>
        <Select value={query.orderStatus} onChange={(e) => set('orderStatus', e.target.value)} className="w-52" aria-label="Statut commande">
          <option value="">Tous statuts commande</option>
          {Object.entries(ORDER_STATUS_LABEL).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </Select>
        <Select value={query.escrowStatus} onChange={(e) => set('escrowStatus', e.target.value)} className="w-44" aria-label="Séquestre">
          <option value="">Tous séquestres</option>
          {Object.entries(ESCROW_STATUS_LABEL).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </Select>
        <Select value={query.paymentStatus} onChange={(e) => set('paymentStatus', e.target.value)} className="w-44" aria-label="Paiement">
          <option value="">Tous paiements</option>
          {Object.entries(PAYMENT_STATUS_LABEL).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </Select>
        <Select value={query.asset} onChange={(e) => set('asset', e.target.value)} className="w-48" aria-label="Actif">
          <option value="">Tous actifs</option>
          {PAYMENT_ASSETS.map((a) => (
            <option key={a} value={a}>{PAYMENT_ASSET_INFO[a].label}</option>
          ))}
        </Select>
      </div>
      {q.isLoading ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data!.items.length === 0 ? (
        <EmptyState title="Aucune transaction" />
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Commande</th>
                  <th className="px-4 py-3">Actif</th>
                  <th className="px-4 py-3 text-right">Montant</th>
                  <th className="px-4 py-3">Commande</th>
                  <th className="px-4 py-3">Paiement</th>
                  <th className="px-4 py-3">Séquestre</th>
                  <th className="px-4 py-3">Dépôt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {q.data!.items.map((t) => (
                  <tr key={t.orderId} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <Link to={`/transactions/${t.orderId}`} className="font-mono font-medium hover:underline">{t.orderReference}</Link>
                      {t.isDemo && <Badge tone="warning" className="ml-2">Démo</Badge>}
                      <p className="text-xs text-slate-500">{formatDateTime(t.updatedAt)}</p>
                    </td>
                    <td className="px-4 py-3">{assetLabel(t.asset)}</td>
                    <td className="tabular px-4 py-3 text-right">{t.totalBaseUnits ? formatBaseUnits(t.totalBaseUnits, t.decimals) : formatUsdCents(t.totalUsdCents)}</td>
                    <td className="px-4 py-3"><StatusBadge status={t.orderStatus} labels={ORDER_STATUS_LABEL} /></td>
                    <td className="px-4 py-3"><StatusBadge status={t.paymentStatus} labels={PAYMENT_STATUS_LABEL} /></td>
                    <td className="px-4 py-3"><StatusBadge status={t.escrowStatus} labels={ESCROW_STATUS_LABEL} /></td>
                    <td className="px-4 py-3"><TxRef tx={t.fundingTx} /></td>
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

interface TxDetail {
  order: {
    id: string;
    reference: string;
    status: string;
    deliveryStatus: string;
    listing: { title?: string };
    quantity: number;
    unitPriceXof: number;
    subtotalUsdCents: number;
    feeUsdCents: number;
    totalUsdCents: number;
    buyer: { id: string; displayName: string };
    seller: { id: string; displayName: string };
    isDemo: boolean;
    createdAt: string;
    completedAt: string | null;
  };
  transaction: {
    reference: string;
    asset: string | null;
    network: string | null;
    networkLabel: string | null;
    isTestnet: boolean;
    escrowAddress: string | null;
    onchainRef: string | null;
    decimals: number | null;
    amountBaseUnits: string | null;
    feeBaseUnits: string | null;
    totalBaseUnits: string | null;
    buyerAddress: string | null;
    sellerAddress: string | null;
    authorizationExpiresAt: string | null;
    releaseAfter: string | null;
    paymentStatus: string;
    escrowStatus: string;
    fundingTx: TxLink;
    settlementTx: TxLink;
  };
  events: Array<{ type: string; actor: string; message: string; createdAt: string }>;
  chainEvents: Array<{ event: string; tx: TxLink; logIndex: number; block: number; processedAt: string | null; error: string | null }>;
  payments: Array<{ tx: TxLink; from: string; amountBaseUnits: string; status: string; invalidReason: string | null; confirmedAt: string | null }>;
  fee: { amountUsdCents: number; amountBaseUnits: string | null; status: string } | null;
  refunds: Array<{ amountBaseUnits: string; reason: string; status: string; tx: TxLink; createdAt: string }>;
  delivery: { carrier: string | null; trackingNumber: string | null; shippedAt: string | null; deliveredAt: string | null } | null;
  dispute: { id: string; status: string } | null;
}

export function TransactionDetailPage() {
  const { id = '' } = useParams();
  const { can } = useAdmin();
  const q = useQuery({ queryKey: ['admin-tx', id], queryFn: () => api.get<TxDetail>(`/admin-api/transactions/${id}`) });
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { order: o, transaction: t, events, chainEvents, payments, fee, refunds, delivery, dispute } = q.data!;
  const units = (v: string | null) => (v ? `${formatBaseUnits(v, t.decimals, 6)} ${assetLabel(t.asset)}` : '—');
  return (
    <>
      <Link to="/transactions" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="size-4" aria-hidden /> Transactions
      </Link>
      <PageHeader
        title={o.listing.title ?? o.reference}
        subtitle={<span className="font-mono">{o.reference} · {t.reference}</span>}
        actions={
          <span className="flex gap-2">
            {o.isDemo && <Badge tone="warning">Démonstration</Badge>}
            <StatusBadge status={o.status} labels={ORDER_STATUS_LABEL} />
          </span>
        }
      />
      {dispute && can('disputes.view') && (
        <Alert tone="warning" className="mb-4">
          Litige associé : <Link to={`/disputes/${dispute.id}`} className="font-medium underline">ouvrir le dossier</Link>
        </Alert>
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Séquestre (chaîne)">
            <DefinitionList
              items={[
                ['Réseau', t.networkLabel ? <span key="n">{t.networkLabel} {t.isTestnet && <Badge tone="warning">Test</Badge>}</span> : '—'],
                ['Contrat', <span key="c" className="break-all font-mono text-xs">{t.escrowAddress ?? '—'}</span>],
                ['orderRef', <span key="r" className="break-all font-mono text-xs">{t.onchainRef ?? '—'}</span>],
                ['Montant vendeur', units(t.amountBaseUnits)],
                ['Frais', units(t.feeBaseUnits)],
                ['Total déposé', units(t.totalBaseUnits)],
                ['Adresse acheteur', <span key="b" className="break-all font-mono text-xs">{t.buyerAddress ?? '—'}</span>],
                ['Adresse vendeur', <span key="s" className="break-all font-mono text-xs">{t.sellerAddress ?? '—'}</span>],
                ['Paiement', <StatusBadge key="p" status={t.paymentStatus} labels={PAYMENT_STATUS_LABEL} />],
                ['Séquestre', <StatusBadge key="e" status={t.escrowStatus} labels={ESCROW_STATUS_LABEL} />],
                ['Fin de protection', t.releaseAfter ? formatDateTime(t.releaseAfter) : '—'],
                ['Dépôt', <TxRef key="f" tx={t.fundingTx} />],
                ['Règlement', <TxRef key="st" tx={t.settlementTx} />]
              ]}
            />
          </Card>
          <Card title="Événements du contrat (indexés)">
            {chainEvents.length === 0 ? (
              <p className="text-sm text-slate-500">Aucun événement.</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase text-slate-500">
                  <tr><th className="py-2">Événement</th><th className="py-2">Bloc</th><th className="py-2">Transaction</th><th className="py-2">Traitement</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {chainEvents.map((e, i) => (
                    <tr key={i}>
                      <td className="py-2 font-mono text-xs">{e.event}</td>
                      <td className="tabular py-2">{e.block}</td>
                      <td className="py-2"><TxRef tx={e.tx} /></td>
                      <td className="py-2 text-xs">{e.error ? <span className="text-red-700">{e.error}</span> : e.processedAt ? formatDateTime(e.processedAt) : <Badge tone="warning">en attente</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
          <Card title="Historique métier">
            <ol className="space-y-2 text-sm">
              {events.map((e, i) => (
                <li key={i} className="border-l-2 border-slate-200 pl-3">
                  <p>{e.message}</p>
                  <p className="text-xs text-slate-500">{formatDateTime(e.createdAt)} · {e.actor} · <span className="font-mono">{e.type}</span></p>
                </li>
              ))}
            </ol>
          </Card>
        </div>
        <div className="space-y-6">
          <Card title="Commande">
            <DefinitionList
              items={[
                ['Acheteur', can(['users.view', 'support.view']) ? <Link key="b" to={`/users/${o.buyer.id}`} className="underline">{o.buyer.displayName}</Link> : o.buyer.displayName],
                ['Vendeur', can(['users.view', 'support.view']) ? <Link key="s" to={`/users/${o.seller.id}`} className="underline">{o.seller.displayName}</Link> : o.seller.displayName],
                ['Quantité', o.quantity],
                ['Prix unitaire', formatXof(o.unitPriceXof)],
                ['Sous-total', formatUsdCents(o.subtotalUsdCents)],
                ['Frais', formatUsdCents(o.feeUsdCents)],
                ['Total', formatUsdCents(o.totalUsdCents)],
                ['Livraison', <StatusBadge key="d" status={o.deliveryStatus} labels={DELIVERY_STATUS_LABEL} />],
                ['Créée', formatDateTime(o.createdAt)]
              ]}
            />
            {delivery?.trackingNumber && <p className="mt-2 text-sm text-slate-600">Suivi : {delivery.carrier ?? ''} {delivery.trackingNumber}</p>}
          </Card>
          <Card title="Paiements détectés">
            {payments.length === 0 ? (
              <p className="text-sm text-slate-500">Aucun.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {payments.map((p, i) => (
                  <li key={i}>
                    <TxRef tx={p.tx} /> <StatusBadge status={p.status} />
                    <p className="text-xs text-slate-500">{units(p.amountBaseUnits)} depuis <span className="font-mono">{shortAddress(p.from)}</span></p>
                    {p.invalidReason && <p className="text-xs text-red-700">{p.invalidReason}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {(fee || refunds.length > 0) && (
            <Card title="Frais et remboursements">
              {fee && <p className="text-sm">Frais : {formatUsdCents(fee.amountUsdCents)} <StatusBadge status={fee.status} /></p>}
              {refunds.map((r, i) => (
                <p key={i} className="mt-2 text-sm">
                  Remboursement {units(r.amountBaseUnits)} <StatusBadge status={r.status} /> <TxRef tx={r.tx} />
                  <span className="block text-xs text-slate-500">{r.reason}</span>
                </p>
              ))}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
