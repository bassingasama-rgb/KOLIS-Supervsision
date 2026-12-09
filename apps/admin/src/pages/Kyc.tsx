import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Eye, FileText, Lock } from 'lucide-react';
import { KYC_DOCUMENT_LABEL, KYC_STATUS_LABEL, countryLabel, type KycDocumentType } from '@kolis/shared';
import { Alert, Badge, Button, Card, DefinitionList, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Pagination, Spinner, StatusBadge, Tabs, Textarea, errorMessage, formatDate, formatDateTime, useToast } from '@kolis/ui';
import { api } from '../lib/api.ts';
import { useAdmin } from '../lib/auth.tsx';

const FLAG_LABEL: Record<string, string> = {
  DUPLICATE_DOCUMENT_NUMBER: 'Numéro de document déjà utilisé par un autre compte',
  DUPLICATE_IMAGE: 'Image déjà soumise par un autre compte',
  NAME_DIFFERS_FROM_ACCOUNT: 'Nom différent de celui du compte',
  DOCUMENT_EXPIRES_SOON: 'Document expirant dans moins de 90 jours'
};

interface KycItem {
  id: string;
  email: string;
  phone: string;
  fullName: string;
  status: string;
  documentType: KycDocumentType;
  countryCode: string;
  countryOther: string | null;
  flags: string[];
  submittedAt: string;
}

export function KycListPage() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const search = params.get('search') ?? '';
  const page = Number(params.get('page') ?? 1);
  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    if (k !== 'page') p.delete('page');
    setParams(p);
  };
  const q = useQuery({ queryKey: ['admin-kyc', status, search, page], queryFn: () => api.get<{ items: KycItem[]; total: number; pageSize: number; counts: Record<string, number> }>('/admin-api/kyc', { status, search, page }) });
  const tabs = ['', 'PENDING', 'IN_REVIEW', 'INFO_REQUESTED', 'APPROVED', 'REJECTED'];
  return (
    <>
      <PageHeader title="Vérifications d'identité" subtitle="Les demandes les plus anciennes en attente apparaissent en premier." />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs
          value={status}
          onChange={(v) => set('status', v)}
          items={tabs.map((t) => ({ value: t, label: <>{t ? KYC_STATUS_LABEL[t as keyof typeof KYC_STATUS_LABEL] : 'Toutes'}{t && q.data?.counts[t] ? <span className="ml-1 text-slate-400">({q.data.counts[t]})</span> : null}</> }))}
        />
        <form
          className="ml-auto"
          onSubmit={(e) => {
            e.preventDefault();
            set('search', String(new FormData(e.currentTarget).get('search') ?? '').trim());
          }}
        >
          <Input name="search" defaultValue={search} placeholder="Nom, e-mail, téléphone…" className="w-64" aria-label="Rechercher" />
        </form>
      </div>
      {q.isLoading ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data!.items.length === 0 ? (
        <EmptyState title="Aucune demande">Aucune demande ne correspond à ces critères.</EmptyState>
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Demandeur</th>
                  <th className="px-4 py-3">Document</th>
                  <th className="px-4 py-3">Pays</th>
                  <th className="px-4 py-3">Soumise</th>
                  <th className="px-4 py-3">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {q.data!.items.map((k) => (
                  <tr key={k.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <Link to={`/kyc/${k.id}`} className="font-medium text-slate-900 hover:underline">{k.fullName}</Link>
                      <p className="text-xs text-slate-500">{k.email}</p>
                    </td>
                    <td className="px-4 py-3">{KYC_DOCUMENT_LABEL[k.documentType]}</td>
                    <td className="px-4 py-3">{countryLabel(k.countryCode, k.countryOther)}</td>
                    <td className="px-4 py-3 text-slate-600">{formatDateTime(k.submittedAt)}</td>
                    <td className="px-4 py-3">
                      <span className="flex items-center gap-2">
                        <StatusBadge status={k.status} labels={KYC_STATUS_LABEL} />
                        {k.flags.length > 0 && (
                          <span title={k.flags.map((f) => FLAG_LABEL[f] ?? f).join('\n')}>
                            <AlertTriangle className="size-4 text-red-600" aria-label={`${k.flags.length} alerte(s)`} />
                          </span>
                        )}
                      </span>
                    </td>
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

interface KycDetail {
  submission: {
    id: string;
    userId: string;
    status: string;
    firstName: string;
    lastName: string;
    birthDate: string;
    countryCode: string;
    countryOther: string | null;
    address: string;
    documentType: KycDocumentType;
    documentNumber: string;
    documentExpiry: string | null;
    flags: string[];
    reviewer: string | null;
    reviewStartedAt: string | null;
    decidedAt: string | null;
    decisionReason: string | null;
    infoRequest: string | null;
    submittedAt: string;
  };
  user: { email: string; phone: string; accountName: string; createdAt: string; kycStatus: string; accountStatus: string };
  documents: Array<{ kind: 'FRONT' | 'BACK' | 'SELFIE'; mimeType: string; sizeBytes: number; sha256: string }>;
  canViewDocuments: boolean;
  history: Array<{ id: string; status: string; document_type: string; submitted_at: string; decided_at: string | null; decision_reason: string | null; info_request: string | null }>;
}

const DOC_LABEL = { FRONT: 'Recto', BACK: 'Verso', SELFIE: 'Selfie' };

export function KycDetailPage() {
  const { id = '' } = useParams();
  const { can } = useAdmin();
  const qc = useQueryClient();
  const toast = useToast();
  const [doc, setDoc] = useState<KycDetail['documents'][number] | null>(null);
  const [decision, setDecision] = useState<'APPROVE' | 'REJECT' | 'REQUEST_INFO' | null>(null);
  const [reason, setReason] = useState('');
  const q = useQuery({ queryKey: ['admin-kyc', id], queryFn: () => api.get<KycDetail>(`/admin-api/kyc/${id}`) });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['admin-kyc'] });
    void qc.invalidateQueries({ queryKey: ['admin-dashboard'] });
  };
  const start = useMutation({ mutationFn: () => api.post(`/admin-api/kyc/${id}/start-review`), onSuccess: () => (toast('success', 'Examen démarré.'), refresh()) });
  const decide = useMutation({
    mutationFn: () => api.post(`/admin-api/kyc/${id}/decision`, { decision, reason: reason.trim() || undefined }),
    onSuccess: () => {
      toast('success', 'Décision enregistrée et notifiée à l\'utilisateur.');
      setDecision(null);
      setReason('');
      refresh();
    }
  });
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { submission: s, user, documents, canViewDocuments, history } = q.data!;
  const open = ['PENDING', 'IN_REVIEW'].includes(s.status);
  const canDecide = can('kyc.decide');
  return (
    <>
      <Link to="/kyc" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="size-4" aria-hidden /> Vérifications
      </Link>
      <PageHeader
        title={`${s.firstName} ${s.lastName}`}
        subtitle={`Demande soumise le ${formatDateTime(s.submittedAt)}`}
        actions={<StatusBadge status={s.status} labels={KYC_STATUS_LABEL} />}
      />
      {s.flags.length > 0 && (
        <Alert tone="danger" className="mb-4" title="Alertes antifraude (à vérifier, non bloquantes)">
          <ul className="list-disc pl-4">
            {s.flags.map((f) => (
              <li key={f}>{FLAG_LABEL[f] ?? f}</li>
            ))}
          </ul>
        </Alert>
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Documents" actions={<span className="flex items-center gap-1 text-xs text-slate-500"><Lock className="size-3" aria-hidden /> Chaque ouverture est journalisée</span>}>
            {!canViewDocuments ? (
              <Alert tone="info">Votre rôle ne permet pas d'ouvrir les documents d'identité (permission « kyc.documents »).</Alert>
            ) : (
              <div className="grid gap-3 sm:grid-cols-3">
                {documents.map((d) => (
                  <button key={d.kind} type="button" onClick={() => setDoc(d)} className="flex flex-col items-center gap-2 rounded-lg border border-slate-200 p-4 text-sm hover:border-slate-400 hover:bg-slate-50">
                    {d.mimeType === 'application/pdf' ? <FileText className="size-8 text-slate-400" aria-hidden /> : <Eye className="size-8 text-slate-400" aria-hidden />}
                    <span className="font-medium">{DOC_LABEL[d.kind]}</span>
                    <span className="text-xs text-slate-500">{(d.sizeBytes / 1024).toFixed(0)} Ko</span>
                  </button>
                ))}
              </div>
            )}
          </Card>
          <Card title="Informations déclarées">
            <DefinitionList
              items={[
                ['Nom déclaré', `${s.firstName} ${s.lastName}`],
                ['Nom du compte', user.accountName],
                ['Date de naissance', formatDate(s.birthDate)],
                ['Pays', countryLabel(s.countryCode, s.countryOther)],
                ['Adresse', s.address],
                ['Document', KYC_DOCUMENT_LABEL[s.documentType]],
                ['Numéro', <span key="n" className="font-mono">{s.documentNumber}</span>],
                ['Expiration', s.documentExpiry ? formatDate(s.documentExpiry) : 'Non renseignée']
              ]}
            />
          </Card>
          {history.length > 1 && (
            <Card title="Demandes précédentes">
              <ul className="divide-y divide-slate-100 text-sm">
                {history.filter((h) => h.id !== s.id).map((h) => (
                  <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      <Link to={`/kyc/${h.id}`} className="hover:underline">{formatDateTime(h.submitted_at)}</Link>
                      {(h.decision_reason || h.info_request) && <span className="block text-xs text-slate-500">{h.decision_reason ?? h.info_request}</span>}
                    </span>
                    <StatusBadge status={h.status} labels={KYC_STATUS_LABEL} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
        <div className="space-y-6">
          <Card title="Décision">
            {!open ? (
              <div className="space-y-2 text-sm">
                <p>Traitée {s.decidedAt ? `le ${formatDateTime(s.decidedAt)}` : ''} {s.reviewer ? `par ${s.reviewer}` : ''}.</p>
                {s.decisionReason && <p className="text-slate-600">Motif : {s.decisionReason}</p>}
                {s.infoRequest && <p className="text-slate-600">Complément demandé : {s.infoRequest}</p>}
              </div>
            ) : !canDecide ? (
              <p className="text-sm text-slate-600">Lecture seule (permission « kyc.decide » requise pour décider).</p>
            ) : (
              <div className="space-y-3">
                {s.status === 'PENDING' && (
                  <Button variant="outline" className="w-full" onClick={() => start.mutate()} loading={start.isPending}>
                    Prendre en charge l'examen
                  </Button>
                )}
                {s.reviewer && <p className="text-xs text-slate-500">Examen par {s.reviewer} depuis le {formatDateTime(s.reviewStartedAt)}.</p>}
                <Button className="w-full" onClick={() => setDecision('APPROVE')}>Approuver</Button>
                <Button variant="outline" className="w-full" onClick={() => setDecision('REQUEST_INFO')}>Demander un complément</Button>
                <Button variant="danger" className="w-full" onClick={() => setDecision('REJECT')}>Rejeter</Button>
                {start.error ? <Alert tone="danger">{errorMessage(start.error)}</Alert> : null}
              </div>
            )}
          </Card>
          <Card title="Compte">
            <DefinitionList
              items={[
                ['E-mail', user.email],
                ['Téléphone', user.phone],
                ['Statut du compte', <StatusBadge key="a" status={user.accountStatus} />],
                ['Inscrit le', formatDate(user.createdAt)]
              ]}
            />
            {can(['users.view', 'support.view']) && (
              <Link to={`/users/${s.userId}`} className="mt-3 inline-block text-sm underline">Fiche utilisateur</Link>
            )}
          </Card>
        </div>
      </div>
      <Modal open={!!doc} onClose={() => setDoc(null)} title={doc ? `${DOC_LABEL[doc.kind]} — ${KYC_DOCUMENT_LABEL[s.documentType]}` : ''} wide>
        {doc &&
          (doc.mimeType === 'application/pdf' ? (
            <iframe title="Document" src={api.url(`/admin-api/kyc/${s.id}/documents/${doc.kind.toLowerCase()}`)} className="h-[70vh] w-full rounded border" />
          ) : (
            <img src={api.url(`/admin-api/kyc/${s.id}/documents/${doc.kind.toLowerCase()}`)} alt={`${DOC_LABEL[doc.kind]} du document`} className="mx-auto max-h-[70vh] rounded" referrerPolicy="no-referrer" />
          ))}
        {doc && <p className="mt-2 break-all font-mono text-[10px] text-slate-400">sha256 {doc.sha256}</p>}
      </Modal>
      <Modal
        open={!!decision}
        onClose={() => setDecision(null)}
        title={decision === 'APPROVE' ? 'Approuver l\'identité' : decision === 'REJECT' ? 'Rejeter la demande' : 'Demander un complément'}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDecision(null)}>Annuler</Button>
            <Button variant={decision === 'REJECT' ? 'danger' : 'primary'} loading={decide.isPending} disabled={decision !== 'APPROVE' && reason.trim().length < 10} onClick={() => decide.mutate()}>
              Confirmer
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {decision === 'APPROVE' && (
            <Alert tone="info">
              Confirmez avoir vérifié la concordance entre le document, le selfie et les informations déclarées. L'utilisateur pourra vendre et enregistrer des adresses de réception.
              {s.flags.length > 0 && <Badge tone="danger" className="ml-1">{s.flags.length} alerte(s)</Badge>}
            </Alert>
          )}
          <Field label={decision === 'APPROVE' ? 'Commentaire interne (facultatif)' : decision === 'REJECT' ? 'Motif communiqué à l\'utilisateur' : 'Informations demandées à l\'utilisateur'} hint={decision === 'APPROVE' ? undefined : '10 caractères minimum. Ce texte est transmis à l\'utilisateur.'}>
            {(p) => <Textarea {...p} rows={4} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />}
          </Field>
          {decide.error ? <Alert tone="danger">{errorMessage(decide.error)}</Alert> : null}
        </div>
      </Modal>
    </>
  );
}

