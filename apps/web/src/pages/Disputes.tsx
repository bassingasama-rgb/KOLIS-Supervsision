import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Gavel, Paperclip, ShieldAlert, Wallet } from 'lucide-react';
import { DISPUTE_REASON_LABEL, DISPUTE_STATUS_LABEL, ESCROW_STATUS_LABEL } from '@kolis/shared';
import { Alert, Badge, Button, Card, DefinitionList, EmptyState, ErrorState, Field, Input, PageHeader, Spinner, StatusBadge, Textarea, errorMessage, fileToBase64, formatDateTime, useToast } from '@kolis/ui';
import { api } from '../lib/api.ts';
import { useChainTx } from '../lib/useChainTx.ts';
import { callEscrow } from '../lib/wallet.ts';
import type { OrderDetailData } from './OrderDetail.tsx';

const reasonLabel = (r: string) => DISPUTE_REASON_LABEL[r as keyof typeof DISPUTE_REASON_LABEL] ?? r;

export function DisputesPage() {
  const q = useQuery({ queryKey: ['disputes'], queryFn: () => api.get<{ items: Array<{ id: string; orderId: string; reason: string; status: string; openedByRole: string; onchainOpened: boolean; createdAt: string; updatedAt: string }> }>('/api/disputes') });
  return (
    <>
      <PageHeader title="Litiges" subtitle="Vos dossiers en cours et clos. Les fonds restent bloqués dans le séquestre d'origine jusqu'à la décision." />
      {q.isLoading ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data!.items.length === 0 ? (
        <EmptyState icon={<Gavel className="size-8" />} title="Aucun litige">Un litige s'ouvre depuis la page d'une commande payée, pendant la période de protection.</EmptyState>
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
          {q.data!.items.map((d) => (
            <li key={d.id}>
              <Link to={`/app/disputes/${d.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50">
                <span>
                  <span className="block font-medium text-slate-900">{reasonLabel(d.reason)}</span>
                  <span className="text-xs text-slate-500">Ouvert le {formatDateTime(d.createdAt)} par {d.openedByRole === 'BUYER' ? 'l\'acheteur' : 'le vendeur'}</span>
                </span>
                <span className="flex items-center gap-2">
                  {!d.onchainOpened && d.status !== 'CLOSED' && <Badge tone="warning">Non enregistré en chaîne</Badge>}
                  <StatusBadge status={d.status} labels={DISPUTE_STATUS_LABEL} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

interface DisputeView {
  id: string;
  orderId: string;
  orderReference: string;
  role: 'BUYER' | 'SELLER';
  openedByRole: string;
  reason: string;
  description: string;
  deliveryReference: string | null;
  status: string;
  responseDeadline: string | null;
  infoRequest: string | null;
  onchainOpened: boolean;
  escrowStatus: string;
  onchainRef: `0x${string}` | null;
  evidenceHash: `0x${string}`;
  evidence: Array<{ id: string; authorType: string; text: string | null; attachment: { id: string; name: string } | null; sha256: string; createdAt: string }>;
  timeline: Array<{ type: string; actor: string; message: string; createdAt: string }>;
  decisions: Array<{ id: string; round: number; buyerPercent: number; justification: string; status: string; approvedAt: string | null; executedAt: string | null }>;
  notice: string;
  createdAt: string;
  closedAt: string | null;
}

const AUTHOR: Record<string, string> = { BUYER: 'Acheteur', SELLER: 'Vendeur', ADMIN: 'Administration', SYSTEM: 'Système' };

export function DisputeDetailPage() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['dispute', id], queryFn: () => api.get<{ dispute: DisputeView }>(`/api/disputes/${id}`).then((r) => r.dispute) });
  const orderId = q.data?.orderId ?? '';
  const order = useQuery({ queryKey: ['order', orderId], enabled: !!orderId, queryFn: () => api.get<{ order: OrderDetailData }>(`/api/orders/${orderId}`).then((r) => r.order) });
  const chainTx = useChainTx(orderId);
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const evidence = useMutation({
    mutationFn: async () => api.post(`/api/disputes/${id}/evidence`, { text: text.trim() || undefined, attachment: file ? { name: file.name, data: await fileToBase64(file) } : undefined }),
    onSuccess: () => {
      setText('');
      setFile(null);
      toast('success', 'Élément ajouté au dossier.');
      void qc.invalidateQueries({ queryKey: ['dispute', id] });
    }
  });

  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data!;
  const chain = order.data?.transaction.chain;
  const myAddress = d.role === 'BUYER' ? order.data?.transaction.buyerAddress : order.data?.transaction.sellerAddress;
  const lastDecision = d.decisions.at(-1);

  async function signChain(fn: 'openDispute' | 'appeal' | 'executeRuling', success: string) {
    if (!chain || !d.onchainRef) return;
    const args: `0x${string}`[] = fn === 'openDispute' ? [d.onchainRef, d.evidenceHash] : [d.onchainRef];
    const ok = await chainTx.run(() => callEscrow({ ...chain, expectedAddress: fn === 'executeRuling' ? null : myAddress, fn, args }), success);
    if (ok) void qc.invalidateQueries({ queryKey: ['dispute', id] });
  }

  return (
    <>
      <Link to="/app/disputes" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="size-4" aria-hidden /> Litiges
      </Link>
      <PageHeader
        title={reasonLabel(d.reason)}
        subtitle={
          <Link to={`/app/orders/${d.orderId}`} className="font-mono underline">
            {d.orderReference}
          </Link>
        }
        actions={<StatusBadge status={d.status} labels={DISPUTE_STATUS_LABEL} />}
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {!d.onchainOpened && d.escrowStatus === 'FUNDED' && d.status !== 'CLOSED' && (
            <Alert tone="warning" title="Litige non encore enregistré par le contrat">
              <p>Tant que vous ne signez pas l'ouverture du litige dans le contrat, la libération automatique au vendeur reste possible à la fin de la période de protection.</p>
              <Button className="mt-2" onClick={() => signChain('openDispute', 'Litige enregistré : les fonds sont bloqués jusqu\'à la décision.')} loading={chainTx.busy} disabled={!chain}>
                <Wallet className="size-4" aria-hidden /> Signer l'ouverture du litige
              </Button>
            </Alert>
          )}
          {d.infoRequest && d.status === 'INFO_REQUESTED' && <Alert tone="warning" title="L'équipe d'arbitrage demande des informations">{d.infoRequest}</Alert>}
          {chainTx.message && <Alert tone={chainTx.phase === 'error' ? 'danger' : chainTx.phase === 'done' ? 'success' : 'info'}>{chainTx.message}</Alert>}
          <Card title="Exposé du litige">
            <p className="whitespace-pre-line text-sm text-slate-800">{d.description}</p>
            {d.deliveryReference && <p className="mt-2 text-sm text-slate-600">Référence de livraison : {d.deliveryReference}</p>}
          </Card>
          <Card title={`Preuves (${d.evidence.length})`}>
            <p className="mb-3 text-xs text-slate-500">Les éléments déposés sont horodatés et ne peuvent plus être modifiés ni supprimés (empreinte SHA-256 conservée).</p>
            <ul className="space-y-3">
              {d.evidence.map((e) => (
                <li key={e.id} className="rounded-lg border border-slate-200 p-3">
                  <p className="text-xs font-semibold text-slate-600">
                    {AUTHOR[e.authorType] ?? e.authorType} · {formatDateTime(e.createdAt)}
                  </p>
                  {e.text && <p className="mt-1 whitespace-pre-line text-sm">{e.text}</p>}
                  {e.attachment && (
                    <a href={api.url(`/api/disputes/${d.id}/evidence/${e.id}/file`)} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-sm text-brand-700 underline">
                      <Paperclip className="size-3" aria-hidden /> {e.attachment.name}
                    </a>
                  )}
                  <p className="mt-1 truncate font-mono text-[10px] text-slate-400" title={e.sha256}>sha256 {e.sha256}</p>
                </li>
              ))}
            </ul>
            {d.status !== 'CLOSED' && (
              <form
                className="mt-4 space-y-2 border-t border-slate-100 pt-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  evidence.mutate();
                }}
              >
                <Field label="Ajouter une réponse ou une preuve">{(p) => <Textarea {...p} rows={3} value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} />}</Field>
                <Input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="Pièce jointe" />
                {evidence.error ? <Alert tone="danger">{errorMessage(evidence.error)}</Alert> : null}
                <Button type="submit" loading={evidence.isPending} disabled={!text.trim() && !file}>Déposer</Button>
              </form>
            )}
          </Card>
        </div>
        <div className="space-y-6">
          <Card title="Dossier">
            <DefinitionList
              items={[
                ['Ouvert par', d.openedByRole === 'BUYER' ? 'Acheteur' : 'Vendeur'],
                ['Votre rôle', d.role === 'BUYER' ? 'Acheteur' : 'Vendeur'],
                ['Séquestre', <StatusBadge key="e" status={d.escrowStatus} labels={ESCROW_STATUS_LABEL} />],
                ['Enregistré en chaîne', d.onchainOpened ? 'Oui' : 'Non'],
                ['Délai de réponse', d.responseDeadline ? formatDateTime(d.responseDeadline) : '—'],
                ['Ouvert le', formatDateTime(d.createdAt)],
                ['Clos le', d.closedAt ? formatDateTime(d.closedAt) : '—']
              ]}
            />
          </Card>
          <Card title="Décision">
            <p className="mb-3 flex items-start gap-2 text-xs text-slate-500">
              <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {d.notice}
            </p>
            {d.decisions.length === 0 ? (
              <p className="text-sm text-slate-600">Aucune décision pour le moment.</p>
            ) : (
              <ul className="space-y-3">
                {d.decisions.map((x) => (
                  <li key={x.id} className="rounded-lg bg-slate-50 p-3 text-sm">
                    <p className="font-medium">
                      Tour {x.round} — {x.buyerPercent} % acheteur / {100 - x.buyerPercent} % vendeur
                    </p>
                    <p className="mt-1 whitespace-pre-line text-slate-700">{x.justification}</p>
                    <p className="mt-1 text-xs text-slate-500">{x.status === 'EXECUTED' ? `Exécutée le ${formatDateTime(x.executedAt)}` : x.status === 'APPEALED' ? 'Contestée (appel)' : `Approuvée le ${formatDateTime(x.approvedAt)}`}</p>
                  </li>
                ))}
              </ul>
            )}
            {lastDecision?.status === 'APPROVED' && d.escrowStatus === 'DISPUTED' && chain && (
              <div className="mt-3 flex flex-col gap-2">
                <p className="text-xs text-slate-600">Une fois la décision validée en chaîne par le quorum d'arbitres, chaque partie peut faire appel pendant le délai prévu, puis n'importe qui peut demander son exécution au contrat.</p>
                <Button variant="outline" onClick={() => signChain('appeal', 'Appel enregistré : un nouveau tour d\'arbitrage, avec un quorum renforcé, est nécessaire.')} loading={chainTx.busy}>
                  Faire appel
                </Button>
                <Button onClick={() => signChain('executeRuling', 'Décision exécutée par le contrat.')} loading={chainTx.busy}>
                  Exécuter la décision
                </Button>
              </div>
            )}
          </Card>
          <Card title="Chronologie">
            <ol className="space-y-2 text-sm">
              {d.timeline.map((e, i) => (
                <li key={i}>
                  <p>{e.message}</p>
                  <p className="text-xs text-slate-500">{formatDateTime(e.createdAt)} · {AUTHOR[e.actor] ?? e.actor}</p>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    </>
  );
}
