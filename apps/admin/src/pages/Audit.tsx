import { Fragment, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ScrollText, ShieldCheck } from 'lucide-react';
import { Alert, Badge, Button, EmptyState, ErrorState, Input, PageHeader, Pagination, Select, Spinner, Tabs, formatDateTime } from '@kolis/ui';
import { api } from '../lib/api.ts';

const ACTOR_LABEL: Record<string, string> = { USER: 'Utilisateur', ADMIN: 'Administrateur', SYSTEM: 'Système', CHAIN: 'Blockchain' };

interface AuditRow {
  seq: number;
  actorType: string;
  actorId: string | null;
  actorLabel: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  oldValue: unknown;
  newValue: unknown;
  justification: string | null;
  result: string;
  ip: string | null;
  createdAt: string;
  hash: string;
}

interface AccessRow {
  adminId: string | null;
  email: string | null;
  action: string;
  resource: string | null;
  ip: string | null;
  userAgent: string | null;
  success: boolean;
  createdAt: string;
}

type Tab = 'audit' | 'access';

export function AuditPage() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) ?? 'audit';
  const page = Number(params.get('page') ?? 1);
  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    if (k !== 'page') p.delete('page');
    setParams(p);
  };
  const setTab = (t: Tab) => setParams(t === 'audit' ? {} : { tab: t });
  return (
    <>
      <PageHeader title="Journal d'audit" subtitle="Journal chaîné par empreintes (chaque entrée inclut le hash de la précédente) : toute modification ou suppression est détectable." />
      <ChainCheck />
      <Tabs value={tab} onChange={setTab} items={[{ value: 'audit', label: 'Actions métier' }, { value: 'access', label: 'Accès administrateurs' }]} />
      <div className="mt-4">{tab === 'audit' ? <AuditLog params={params} set={set} page={page} /> : <AccessLog params={params} set={set} page={page} />}</div>
    </>
  );
}

function ChainCheck() {
  const m = useMutation({ mutationFn: () => api.get<{ ok: boolean; checked: number; brokenAtSeq: number | null; reason: string | null }>('/admin-api/audit/verify') });
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <Button variant="outline" onClick={() => m.mutate()} loading={m.isPending}>
        <ShieldCheck className="size-4" aria-hidden /> Vérifier l'intégrité du journal
      </Button>
      {m.data && (m.data.ok ? (
        <Badge tone="success">Intègre — {m.data.checked} entrée(s) vérifiée(s)</Badge>
      ) : (
        <Alert tone="danger" className="flex-1" title={`Chaîne rompue à l'entrée n° ${m.data.brokenAtSeq}`}>{m.data.reason}</Alert>
      ))}
      {m.isError && <Alert tone="danger">Vérification impossible.</Alert>}
    </div>
  );
}

interface FilterProps {
  params: URLSearchParams;
  set: (k: string, v: string) => void;
  page: number;
}

/** Champ texte appliqué à la validation (Entrée ou perte de focus), pour ne pas interroger le serveur à chaque frappe. */
function FilterInput({ name, placeholder, params, set, className }: { name: string; placeholder: string; params: URLSearchParams; set: FilterProps['set']; className?: string }) {
  const [v, setV] = useState(params.get(name) ?? '');
  const apply = () => v.trim() !== (params.get(name) ?? '') && set(name, v.trim());
  return <Input value={v} onChange={(e) => setV(e.target.value)} onBlur={apply} onKeyDown={(e) => e.key === 'Enter' && apply()} placeholder={placeholder} aria-label={placeholder} className={className ?? 'w-48'} />;
}

function AuditLog({ params, set, page }: FilterProps) {
  const [open, setOpen] = useState<number | null>(null);
  const filters = { action: params.get('action') ?? undefined, actorType: params.get('actorType') ?? undefined, actorId: params.get('actorId') ?? undefined, resourceType: params.get('resourceType') ?? undefined, resourceId: params.get('resourceId') ?? undefined };
  const q = useQuery({ queryKey: ['admin-audit', filters, page], queryFn: () => api.get<{ items: AuditRow[]; total: number; pageSize: number }>('/admin-api/audit', { ...filters, page }) });
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2">
        <Select value={params.get('actorType') ?? ''} onChange={(e) => set('actorType', e.target.value)} className="w-44" aria-label="Type d'acteur">
          <option value="">Tous les acteurs</option>
          {Object.entries(ACTOR_LABEL).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </Select>
        <FilterInput name="action" placeholder="Action (ex. KYC_DECIDED)" params={params} set={set} className="w-56" />
        <FilterInput name="resourceType" placeholder="Type de ressource" params={params} set={set} />
        <FilterInput name="resourceId" placeholder="Identifiant ressource" params={params} set={set} />
        <FilterInput name="actorId" placeholder="Identifiant acteur" params={params} set={set} />
      </div>
      {q.isLoading ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data!.items.length === 0 ? (
        <EmptyState icon={<ScrollText className="size-8" />} title="Aucune entrée" />
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-3">N°</th>
                  <th className="px-3 py-3">Date</th>
                  <th className="px-3 py-3">Acteur</th>
                  <th className="px-3 py-3">Action</th>
                  <th className="px-3 py-3">Ressource</th>
                  <th className="px-3 py-3">Résultat</th>
                  <th className="px-3 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {q.data!.items.map((r) => (
                  <Fragment key={r.seq}>
                    <tr className="hover:bg-slate-50">
                      <td className="tabular px-3 py-2 text-slate-500">{r.seq}</td>
                      <td className="whitespace-nowrap px-3 py-2">{formatDateTime(r.createdAt)}</td>
                      <td className="px-3 py-2">
                        <span className="text-xs text-slate-500">{ACTOR_LABEL[r.actorType] ?? r.actorType}</span>
                        <p>{r.actorLabel ?? r.actorId ?? '—'}</p>
                      </td>
                      <td className="px-3 py-2 font-mono text-xs">{r.action}</td>
                      <td className="px-3 py-2 text-xs">
                        {r.resourceType}
                        {r.resourceId && <p className="font-mono text-slate-500">{r.resourceId}</p>}
                      </td>
                      <td className="px-3 py-2"><Badge tone={r.result === 'SUCCESS' ? 'success' : 'danger'}>{r.result === 'SUCCESS' ? 'Succès' : r.result}</Badge></td>
                      <td className="px-3 py-2">
                        <Button size="sm" variant="ghost" onClick={() => setOpen(open === r.seq ? null : r.seq)} aria-expanded={open === r.seq}>{open === r.seq ? 'Masquer' : 'Détail'}</Button>
                      </td>
                    </tr>
                    {open === r.seq && (
                      <tr>
                        <td colSpan={7} className="bg-slate-50 px-3 py-3 text-xs">
                          {r.justification && <p className="mb-2"><span className="font-semibold">Motif :</span> {r.justification}</p>}
                          <div className="grid gap-3 md:grid-cols-2">
                            <div>
                              <p className="font-semibold">Avant</p>
                              <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-white p-2">{r.oldValue === null ? '—' : JSON.stringify(r.oldValue, null, 2)}</pre>
                            </div>
                            <div>
                              <p className="font-semibold">Après</p>
                              <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-white p-2">{r.newValue === null ? '—' : JSON.stringify(r.newValue, null, 2)}</pre>
                            </div>
                          </div>
                          <p className="mt-2 text-slate-500">IP {r.ip ?? '—'} · empreinte <span className="break-all font-mono">{r.hash}</span></p>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={page} pageSize={q.data!.pageSize} total={q.data!.total} onPage={(p) => set('page', String(p))} />
        </>
      )}
    </>
  );
}

function AccessLog({ params, set, page }: FilterProps) {
  const filters = { adminId: params.get('adminId') ?? undefined, action: params.get('action') ?? undefined, failedOnly: params.get('failedOnly') ?? undefined };
  const q = useQuery({ queryKey: ['admin-access-log', filters, page], queryFn: () => api.get<{ items: AccessRow[]; total: number; pageSize: number }>('/admin-api/access-log', { ...filters, page }) });
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <FilterInput name="action" placeholder="Action (ex. LOGIN)" params={params} set={set} />
        <FilterInput name="adminId" placeholder="Identifiant administrateur" params={params} set={set} className="w-64" />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={params.get('failedOnly') === '1'} onChange={(e) => set('failedOnly', e.target.checked ? '1' : '')} /> Échecs uniquement
        </label>
      </div>
      {q.isLoading ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data!.items.length === 0 ? (
        <EmptyState icon={<ScrollText className="size-8" />} title="Aucun accès enregistré" />
      ) : (
        <>
          <AccessTable items={q.data!.items} showAdmin />
          <Pagination page={page} pageSize={q.data!.pageSize} total={q.data!.total} onPage={(p) => set('page', String(p))} />
        </>
      )}
    </>
  );
}

export function AccessTable({ items, showAdmin }: { items: AccessRow[]; showAdmin?: boolean }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
          <tr>
            <th className="px-3 py-3">Date</th>
            {showAdmin && <th className="px-3 py-3">Administrateur</th>}
            <th className="px-3 py-3">Action</th>
            <th className="px-3 py-3">Ressource</th>
            <th className="px-3 py-3">IP / navigateur</th>
            <th className="px-3 py-3">Résultat</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {items.map((r, i) => (
            <tr key={i}>
              <td className="whitespace-nowrap px-3 py-2">{formatDateTime(r.createdAt)}</td>
              {showAdmin && <td className="px-3 py-2">{r.email ?? '—'}</td>}
              <td className="px-3 py-2 font-mono text-xs">{r.action}</td>
              <td className="px-3 py-2 font-mono text-xs text-slate-600">{r.resource ?? '—'}</td>
              <td className="max-w-64 truncate px-3 py-2 text-xs text-slate-600" title={r.userAgent ?? undefined}>{r.ip ?? '—'} · {r.userAgent ?? '—'}</td>
              <td className="px-3 py-2"><Badge tone={r.success ? 'success' : 'danger'}>{r.success ? 'Succès' : 'Échec'}</Badge></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
