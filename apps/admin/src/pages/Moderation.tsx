import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Eye, Flag, Search, Store } from 'lucide-react';
import { LISTING_STATUS_LABEL, REPORT_REASON_LABEL } from '@kolis/shared';
import { Alert, Badge, Button, Card, DefinitionList, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Pagination, Select, Spinner, StatusBadge, Textarea, errorMessage, formatDateTime, formatXof, useToast } from '@kolis/ui';
import { api } from '../lib/api.ts';
import { useAdmin } from '../lib/auth.tsx';

const reportReason = (r: string) => REPORT_REASON_LABEL[r as keyof typeof REPORT_REASON_LABEL] ?? r;
const REPORT_STATUS_LABEL: Record<string, string> = { OPEN: 'À traiter', ACTION_TAKEN: 'Mesure prise', DISMISSED: 'Classé' };
const TARGET_LABEL: Record<string, string> = { LISTING: 'Annonce', USER: 'Utilisateur', MESSAGE: 'Message' };

function useParamsState() {
  const [params, setParams] = useSearchParams();
  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    if (k !== 'page') p.delete('page');
    setParams(p);
  };
  return { params, set, page: Number(params.get('page') ?? 1) };
}

interface ListingRow {
  id: string;
  title: string;
  kind: string;
  priceXof: number;
  quantity: number;
  city: string;
  status: string;
  moderationReason: string | null;
  seller: { id: string; displayName: string };
  openReports: number;
  isDemo: boolean;
  updatedAt: string;
}

export function ModerationPage() {
  const { params, set, page } = useParamsState();
  const status = params.get('status') ?? '';
  const reported = params.get('reported') === '1';
  const search = params.get('search') ?? '';
  const [draft, setDraft] = useState(search);
  const q = useQuery({
    queryKey: ['admin-listings', status, reported, search, page],
    queryFn: () => api.get<{ items: ListingRow[]; total: number; pageSize: number }>('/admin-api/moderation/listings', { status: status || undefined, reported: reported ? '1' : undefined, search: search || undefined, page })
  });
  return (
    <>
      <PageHeader title="Modération de la marketplace" subtitle="Les annonces signalées apparaissent en premier. Chaque suspension est motivée, notifiée au vendeur et journalisée." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            set('search', draft.trim());
          }}
        >
          <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Titre ou identifiant" className="w-64" aria-label="Rechercher" />
          <Button type="submit" variant="outline"><Search className="size-4" aria-hidden /> Rechercher</Button>
        </form>
        <Select value={status} onChange={(e) => set('status', e.target.value)} className="w-56" aria-label="Statut">
          <option value="">Tous les statuts</option>
          {Object.entries(LISTING_STATUS_LABEL).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </Select>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={reported} onChange={(e) => set('reported', e.target.checked ? '1' : '')} /> Signalées uniquement
        </label>
      </div>
      {q.isLoading ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data!.items.length === 0 ? (
        <EmptyState icon={<Store className="size-8" />} title="Aucune annonce" />
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Annonce</th>
                  <th className="px-4 py-3">Vendeur</th>
                  <th className="px-4 py-3">Prix</th>
                  <th className="px-4 py-3">Signalements</th>
                  <th className="px-4 py-3">Statut</th>
                  <th className="px-4 py-3">Mise à jour</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {q.data!.items.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <Link to={`/moderation/${l.id}`} className="font-medium hover:underline">{l.title}</Link>
                      <p className="text-xs text-slate-500">{l.kind === 'SERVICE' ? 'Service' : 'Produit'} · {l.city} {l.isDemo && <Badge tone="warning">Démo</Badge>}</p>
                    </td>
                    <td className="px-4 py-3">{l.seller.displayName}</td>
                    <td className="tabular px-4 py-3">{formatXof(l.priceXof)}</td>
                    <td className="px-4 py-3">{l.openReports > 0 ? <Badge tone="danger">{l.openReports} ouvert(s)</Badge> : <span className="text-slate-400">—</span>}</td>
                    <td className="px-4 py-3"><StatusBadge status={l.status} labels={LISTING_STATUS_LABEL} /></td>
                    <td className="px-4 py-3 text-slate-600">{formatDateTime(l.updatedAt)}</td>
                  </tr>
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

interface ListingDetail {
  listing: {
    id: string;
    title: string;
    description: string;
    kind: string;
    priceXof: number;
    quantity: number;
    city: string;
    status: string;
    moderationReason: string | null;
    seller: { id: string; displayName: string };
    images: Array<{ id: string; url: string }>;
    createdAt: string;
    updatedAt: string;
  };
  reports: Array<{ id: string; reason: string; details: string | null; status: string; createdAt: string }>;
}

export function ModerationDetailPage() {
  const { id = '' } = useParams();
  const { can } = useAdmin();
  const qc = useQueryClient();
  const toast = useToast();
  const [action, setAction] = useState<null | 'suspend' | 'restore'>(null);
  const [reason, setReason] = useState('');
  const q = useQuery({ queryKey: ['admin-listing', id], queryFn: () => api.get<ListingDetail>(`/admin-api/moderation/listings/${id}`) });
  const m = useMutation({
    mutationFn: () => api.post(`/admin-api/moderation/listings/${id}/${action}`, { reason }),
    onSuccess: () => {
      toast('success', action === 'suspend' ? 'Annonce suspendue. Le vendeur est notifié.' : 'Annonce rétablie en brouillon : le vendeur peut la republier.');
      setAction(null);
      setReason('');
      void qc.invalidateQueries({ queryKey: ['admin-listing', id] });
      void qc.invalidateQueries({ queryKey: ['admin-listings'] });
    }
  });
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { listing: l, reports } = q.data!;
  return (
    <>
      <Link to="/moderation" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="size-4" aria-hidden /> Annonces
      </Link>
      <PageHeader
        title={l.title}
        subtitle={`${l.kind === 'SERVICE' ? 'Service' : 'Produit'} · ${l.city}`}
        actions={
          <>
            <StatusBadge status={l.status} labels={LISTING_STATUS_LABEL} />
            {l.status === 'SUSPENDED' ? (
              <Button variant="outline" onClick={() => setAction('restore')}>Rétablir</Button>
            ) : (
              <Button variant="danger" onClick={() => setAction('suspend')}>Suspendre</Button>
            )}
          </>
        }
      />
      {l.moderationReason && <Alert tone="warning" className="mb-4" title="Motif de modération">{l.moderationReason}</Alert>}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Contenu publié">
            {l.images.length > 0 && (
              <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {l.images.map((img) => (
                  <a key={img.id} href={img.url} target="_blank" rel="noreferrer">
                    <img src={img.url} alt="" className="aspect-square w-full rounded-lg object-cover" />
                  </a>
                ))}
              </div>
            )}
            <p className="whitespace-pre-line text-sm">{l.description}</p>
          </Card>
          <Card title={`Signalements (${reports.length})`}>
            {reports.length === 0 ? (
              <p className="text-sm text-slate-500">Aucun signalement.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {reports.map((r) => (
                  <li key={r.id} className="py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{reportReason(r.reason)}</span>
                      <StatusBadge status={r.status} labels={REPORT_STATUS_LABEL} />
                    </div>
                    {r.details && <p className="text-slate-700">{r.details}</p>}
                    <p className="text-xs text-slate-500">{formatDateTime(r.createdAt)}</p>
                  </li>
                ))}
              </ul>
            )}
            {can('reports.manage') && reports.some((r) => r.status === 'OPEN') && <Link to="/reports?status=OPEN" className="mt-3 inline-block text-sm underline">Traiter les signalements</Link>}
          </Card>
        </div>
        <Card title="Informations">
          <DefinitionList
            items={[
              ['Vendeur', can(['users.view', 'support.view']) ? <Link key="s" to={`/users/${l.seller.id}`} className="underline">{l.seller.displayName}</Link> : l.seller.displayName],
              ['Prix', formatXof(l.priceXof)],
              ['Quantité', String(l.quantity)],
              ['Créée le', formatDateTime(l.createdAt)],
              ['Mise à jour', formatDateTime(l.updatedAt)]
            ]}
          />
        </Card>
      </div>
      <Modal
        open={action !== null}
        onClose={() => setAction(null)}
        title={action === 'suspend' ? 'Suspendre l\'annonce' : 'Rétablir l\'annonce'}
        footer={
          <>
            <Button variant="ghost" onClick={() => setAction(null)}>Annuler</Button>
            <Button variant={action === 'suspend' ? 'danger' : 'primary'} loading={m.isPending} disabled={reason.trim().length < 10} onClick={() => m.mutate()}>Confirmer</Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-slate-600">
          {action === 'suspend' ? 'L\'annonce sera retirée de la marketplace. Les commandes déjà payées ne sont pas affectées : leurs fonds restent dans le séquestre.' : 'L\'annonce repassera en brouillon ; le vendeur devra la republier.'}
        </p>
        <Field label="Motif (communiqué au vendeur)" hint="10 caractères minimum.">{(p) => <Textarea {...p} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />}</Field>
        {m.error ? <Alert tone="danger" className="mt-3">{errorMessage(m.error)}</Alert> : null}
      </Modal>
    </>
  );
}

interface ReportRow {
  id: string;
  targetType: string;
  listing: { id: string; title: string | null } | null;
  reportedUser: { id: string; displayName: string } | null;
  messageId: string | null;
  reason: string;
  details: string | null;
  status: string;
  resolution: string | null;
  handledAt: string | null;
  createdAt: string;
}

export function ReportsPage() {
  const { params, set, page } = useParamsState();
  const { can } = useAdmin();
  const status = params.get('status') ?? 'OPEN';
  const targetType = params.get('targetType') ?? '';
  const [resolving, setResolving] = useState<ReportRow | null>(null);
  const [consulting, setConsulting] = useState<ReportRow | null>(null);
  const q = useQuery({
    queryKey: ['admin-reports', status, targetType, page],
    queryFn: () => api.get<{ items: ReportRow[]; total: number; pageSize: number }>('/admin-api/moderation/reports', { status: status || undefined, targetType: targetType || undefined, page })
  });
  return (
    <>
      <PageHeader title="Signalements" subtitle="Signalements d'annonces, d'utilisateurs et de messages envoyés par les membres." />
      <div className="mb-4 flex flex-wrap gap-2">
        <Select value={status} onChange={(e) => set('status', e.target.value)} className="w-48" aria-label="Statut">
          <option value="">Tous</option>
          {Object.entries(REPORT_STATUS_LABEL).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </Select>
        <Select value={targetType} onChange={(e) => set('targetType', e.target.value)} className="w-48" aria-label="Cible">
          <option value="">Toutes les cibles</option>
          {Object.entries(TARGET_LABEL).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </Select>
      </div>
      {q.isLoading ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data!.items.length === 0 ? (
        <EmptyState icon={<Flag className="size-8" />} title="Aucun signalement" />
      ) : (
        <>
          <ul className="space-y-3">
            {q.data!.items.map((r) => (
              <li key={r.id} className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{reportReason(r.reason)} <span className="font-normal text-slate-500">· {TARGET_LABEL[r.targetType] ?? r.targetType}</span></p>
                    <p className="text-slate-600">
                      {r.listing && (can('marketplace.moderate') ? <Link to={`/moderation/${r.listing.id}`} className="underline">{r.listing.title ?? 'Annonce'}</Link> : r.listing.title)}
                      {r.listing && r.reportedUser && ' · '}
                      {r.reportedUser && (can(['users.view', 'support.view']) ? <Link to={`/users/${r.reportedUser.id}`} className="underline">{r.reportedUser.displayName}</Link> : r.reportedUser.displayName)}
                    </p>
                  </div>
                  <StatusBadge status={r.status} labels={REPORT_STATUS_LABEL} />
                </div>
                {r.details && <p className="mt-2 whitespace-pre-line">{r.details}</p>}
                {r.resolution && <p className="mt-2 text-slate-600">Suite donnée : {r.resolution}</p>}
                <div className="mt-2 flex items-center justify-between gap-2">
                  <p className="text-xs text-slate-500">Reçu le {formatDateTime(r.createdAt)}{r.handledAt && ` · traité le ${formatDateTime(r.handledAt)}`}</p>
                  <div className="flex gap-2">
                    {r.targetType === 'MESSAGE' && r.messageId && (
                      <Button size="sm" variant="outline" onClick={() => setConsulting(r)}>
                        <Eye className="size-4" aria-hidden /> Consulter le message
                      </Button>
                    )}
                    {r.status === 'OPEN' && <Button size="sm" onClick={() => setResolving(r)}>Traiter</Button>}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <Pagination page={page} pageSize={q.data!.pageSize} total={q.data!.total} onPage={(p) => set('page', String(p))} />
        </>
      )}
      <ResolveModal report={resolving} onClose={() => setResolving(null)} />
      <ConsultMessageModal report={consulting} onClose={() => setConsulting(null)} />
    </>
  );
}

interface ReportedMessage {
  id: string;
  sender: { id: string; displayName: string } | null;
  senderType: string;
  body: string;
  sha256: string;
  attachment: { id: string; name: string; mimeType: string; size: number } | null;
  createdAt: string;
  order: { id: string; reference: string };
}

/** Consultation du seul message signalé : justification écrite, journalisée côté serveur. */
function ConsultMessageModal({ report, onClose }: { report: ReportRow | null; onClose: () => void }) {
  const [justification, setJustification] = useState('');
  const m = useMutation({
    mutationFn: () => api.post<{ message: ReportedMessage }>(`/admin-api/moderation/reports/${report!.id}/message`, { justification })
  });
  const close = () => {
    setJustification('');
    m.reset();
    onClose();
  };
  const msg = m.data?.message;
  return (
    <Modal
      open={report !== null}
      onClose={close}
      title="Message signalé"
      footer={
        msg ? (
          <Button onClick={close}>Fermer</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={close}>Annuler</Button>
            <Button loading={m.isPending} disabled={justification.trim().length < 10} onClick={() => m.mutate()}>Consulter</Button>
          </>
        )
      }
    >
      {msg ? (
        <div className="space-y-3 text-sm">
          <DefinitionList
            items={[
              ['Commande', msg.order.reference],
              ['Auteur', msg.sender ? msg.sender.displayName : msg.senderType],
              ['Envoyé le', formatDateTime(msg.createdAt)],
              ['Empreinte SHA-256', <span className="break-all font-mono text-xs">{msg.sha256}</span>]
            ]}
          />
          <p className="whitespace-pre-line rounded-lg bg-slate-50 p-3">{msg.body || <em className="text-slate-500">(message sans texte)</em>}</p>
          {msg.attachment && <p className="text-slate-600">Pièce jointe : {msg.attachment.name} (consultable uniquement dans le cadre d'un litige).</p>}
        </div>
      ) : (
        <div className="space-y-3">
          <Alert tone="info">Seul le message signalé est affiché, pas la conversation. La consultation est journalisée avec votre motif.</Alert>
          <Field label="Motif de la consultation" hint="10 caractères minimum.">
            {(p) => <Textarea {...p} rows={3} value={justification} onChange={(e) => setJustification(e.target.value)} maxLength={500} />}
          </Field>
          {m.error ? <Alert tone="danger">{errorMessage(m.error)}</Alert> : null}
        </div>
      )}
    </Modal>
  );
}

function ResolveModal({ report, onClose }: { report: ReportRow | null; onClose: () => void }) {
  const { can } = useAdmin();
  const qc = useQueryClient();
  const toast = useToast();
  const [outcome, setOutcome] = useState<'ACTION_TAKEN' | 'DISMISSED'>('ACTION_TAKEN');
  const [resolution, setResolution] = useState('');
  const [suspend, setSuspend] = useState(false);
  const close = () => {
    setResolution('');
    setSuspend(false);
    m.reset();
    onClose();
  };
  const m = useMutation({
    mutationFn: () => api.post(`/admin-api/moderation/reports/${report!.id}/resolve`, { outcome, resolution, suspendListing: outcome === 'ACTION_TAKEN' && suspend }),
    onSuccess: () => {
      toast('success', 'Signalement traité. Son auteur est notifié.');
      void qc.invalidateQueries({ queryKey: ['admin-reports'] });
      void qc.invalidateQueries({ queryKey: ['admin-listings'] });
      close();
    }
  });
  return (
    <Modal
      open={report !== null}
      onClose={close}
      title="Traiter le signalement"
      footer={
        <>
          <Button variant="ghost" onClick={close}>Annuler</Button>
          <Button loading={m.isPending} disabled={resolution.trim().length < 10} onClick={() => m.mutate()}>Enregistrer</Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Suite donnée">
          {(p) => (
            <Select {...p} value={outcome} onChange={(e) => setOutcome(e.target.value as typeof outcome)}>
              <option value="ACTION_TAKEN">Mesure prise</option>
              <option value="DISMISSED">Classé sans suite</option>
            </Select>
          )}
        </Field>
        {outcome === 'ACTION_TAKEN' && report?.listing && can('marketplace.moderate') && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={suspend} onChange={(e) => setSuspend(e.target.checked)} /> Suspendre l'annonce « {report.listing.title} »
          </label>
        )}
        <Field label="Motif" hint="10 caractères minimum. Journalisé ; communiqué au vendeur en cas de suspension.">{(p) => <Textarea {...p} rows={3} value={resolution} onChange={(e) => setResolution(e.target.value)} maxLength={1000} />}</Field>
        {m.error ? <Alert tone="danger">{errorMessage(m.error)}</Alert> : null}
      </div>
    </Modal>
  );
}
