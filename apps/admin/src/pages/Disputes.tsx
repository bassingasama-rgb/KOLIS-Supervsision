import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Eye, FileLock2, Gavel, Paperclip, PenLine, RefreshCw, UserCheck, Wallet } from 'lucide-react';
import { ACCOUNT_STATUS_LABEL, DISPUTE_REASON_LABEL, DISPUTE_STATUS_LABEL, ESCROW_STATUS_LABEL, KYC_STATUS_LABEL, ORDER_STATUS_LABEL, PAYMENT_ASSET_INFO, type PaymentAsset } from '@kolis/shared';
import { Alert, Badge, Button, Card, DefinitionList, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Pagination, Select, Spinner, StatusBadge, Tabs, Textarea, errorMessage, formatBaseUnits, formatDateTime, formatUsdCents, useToast } from '@kolis/ui';
import { callEscrow, walletError, type Family } from '@kolis/ui/wallet';
import { api } from '../lib/api.ts';
import { useAdmin } from '../lib/auth.tsx';
import { useElevated } from '../lib/stepUp.tsx';

const reasonLabel = (r: string) => DISPUTE_REASON_LABEL[r as keyof typeof DISPUTE_REASON_LABEL] ?? r;
const DECISION_STATUS_LABEL: Record<string, string> = { PROPOSED: 'Proposée', APPROVED: 'Validée — signatures d\'arbitres attendues', REJECTED: 'Refusée', EXECUTED: 'Exécutée par le contrat', APPEALED: 'Contestée (appel)', SUPERSEDED: 'Remplacée' };
const AUTHOR: Record<string, string> = { BUYER: 'Acheteur', SELLER: 'Vendeur', ADMIN: 'Administration', SYSTEM: 'Système', CHAIN: 'Blockchain', USER: 'Utilisateur' };

interface DisputeRow {
  id: string;
  orderId: string;
  orderReference: string;
  totalUsdCents: number;
  asset: string | null;
  reason: string;
  status: string;
  escrowStatus: string;
  onchainOpened: boolean;
  openedByRole: string;
  responseDeadline: string | null;
  assignedAdmin: { id: string; name: string } | null;
  createdAt: string;
}

export function DisputesPage() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? 'ACTIVE';
  const mine = params.get('mine') === '1';
  const page = Number(params.get('page') ?? 1);
  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    if (k !== 'page') p.delete('page');
    setParams(p);
  };
  const q = useQuery({ queryKey: ['admin-disputes', status, mine, page], queryFn: () => api.get<{ items: DisputeRow[]; total: number; pageSize: number }>('/admin-api/disputes', { status: status === 'ALL' ? undefined : status, mine: mine ? '1' : undefined, page }) });
  const now = new Date().toISOString();
  return (
    <>
      <PageHeader title="Litiges & arbitrage" subtitle="Les fonds restent dans le séquestre d'origine. Toute décision exige deux administrateurs, puis le quorum d'arbitres en chaîne." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Select value={status} onChange={(e) => set('status', e.target.value)} className="w-56" aria-label="Statut">
          <option value="ACTIVE">Litiges en cours</option>
          <option value="ALL">Tous</option>
          {Object.entries(DISPUTE_STATUS_LABEL).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </Select>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={mine} onChange={(e) => set('mine', e.target.checked ? '1' : '')} /> Attribués à moi
        </label>
      </div>
      {q.isLoading ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data!.items.length === 0 ? (
        <EmptyState icon={<Gavel className="size-8" />} title="Aucun litige" />
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Commande</th>
                  <th className="px-4 py-3">Motif</th>
                  <th className="px-4 py-3">Montant</th>
                  <th className="px-4 py-3">Séquestre</th>
                  <th className="px-4 py-3">Échéance</th>
                  <th className="px-4 py-3">Attribué</th>
                  <th className="px-4 py-3">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {q.data!.items.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <Link to={`/disputes/${d.id}`} className="font-mono font-medium hover:underline">{d.orderReference}</Link>
                      <p className="text-xs text-slate-500">Ouvert par {d.openedByRole === 'BUYER' ? 'l\'acheteur' : 'le vendeur'} · {formatDateTime(d.createdAt)}</p>
                    </td>
                    <td className="px-4 py-3">{reasonLabel(d.reason)}</td>
                    <td className="tabular px-4 py-3">{formatUsdCents(d.totalUsdCents)}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={d.escrowStatus} labels={ESCROW_STATUS_LABEL} />
                      {!d.onchainOpened && d.status !== 'CLOSED' && <span className="block text-xs text-amber-700">non bloqué en chaîne</span>}
                    </td>
                    <td className={`px-4 py-3 ${d.responseDeadline && d.responseDeadline < now && d.status !== 'CLOSED' ? 'font-medium text-red-700' : 'text-slate-600'}`}>{d.responseDeadline ? formatDateTime(d.responseDeadline) : '—'}</td>
                    <td className="px-4 py-3 text-slate-600">{d.assignedAdmin?.name ?? '—'}</td>
                    <td className="px-4 py-3"><StatusBadge status={d.status} labels={DISPUTE_STATUS_LABEL} /></td>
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

interface Decision {
  id: string;
  round: number;
  buyerBps: number;
  buyerPercent: number;
  justification: string;
  rulingHash: `0x${string}`;
  status: string;
  proposedBy: { id: string; name: string } | null;
  approvedBy: { id: string; name: string } | null;
  rejectedReason: string | null;
  createdAt: string;
  approvedAt: string | null;
  executedAt: string | null;
  executionTx: { hash: string; url: string | null } | null;
}

interface DisputeDetail {
  dispute: {
    id: string;
    reason: string;
    description: string;
    deliveryReference: string | null;
    status: string;
    openedByRole: string;
    responseDeadline: string | null;
    infoRequest: string | null;
    onchainOpened: boolean;
    evidenceHash: string;
    assignedAdmin: { id: string; name: string } | null;
    evidenceCount: number;
    timeline: Array<{ type: string; actor: string; message: string; createdAt: string }>;
    createdAt: string;
    closedAt: string | null;
  };
  order: { id: string; reference: string; status: string; listing: { title?: string }; quantity: number; totalUsdCents: number; createdAt: string };
  buyer: { id: string; displayName: string; email: string; kycStatus: string; accountStatus: string };
  seller: { id: string; displayName: string; email: string; kycStatus: string; accountStatus: string };
  transaction: { reference: string; asset: string | null; totalBaseUnits: string | null; decimals: number | null; paymentStatus: string; escrowStatus: string };
  decisions: Decision[];
  chain: {
    network: string | null;
    family: Family | null;
    chainId: string | null;
    networkLabel: string | null;
    isTestnet: boolean;
    escrowAddress: string | null;
    onchainRef: `0x${string}` | null;
    escrowStatus: string;
    steps: Array<{ function: string; by: string }>;
    notice: string;
  };
  canViewEvidence: boolean;
  canDecide: boolean;
}

export function DisputeDetailPage() {
  const { id = '' } = useParams();
  const { me, can } = useAdmin();
  const qc = useQueryClient();
  const toast = useToast();
  const elevated = useElevated();
  const [modal, setModal] = useState<null | 'consult' | 'info' | 'note' | 'propose' | 'reject' | 'sync'>(null);
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [chainMsg, setChainMsg] = useState<{ tone: 'info' | 'success' | 'danger'; text: string } | null>(null);
  const [signing, setSigning] = useState(false);
  const q = useQuery({ queryKey: ['admin-dispute', id], queryFn: () => api.get<DisputeDetail>(`/admin-api/disputes/${id}`) });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['admin-dispute', id] });
    void qc.invalidateQueries({ queryKey: ['admin-disputes'] });
  };
  const assign = useMutation({ mutationFn: () => api.post(`/admin-api/disputes/${id}/assign`, {}), onSuccess: () => (toast('success', 'Dossier pris en charge.'), refresh()) });
  const approve = useMutation({
    mutationFn: (decisionId: string) => elevated(() => api.post(`/admin-api/disputes/${id}/decisions/${decisionId}/approve`, {})),
    onSuccess: () => (toast('success', 'Décision validée. Les arbitres peuvent maintenant la signer en chaîne.'), refresh())
  });

  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { dispute: d, order, buyer, seller, transaction: t, decisions, chain } = q.data!;
  const closed = d.status === 'CLOSED';
  const pending = decisions.find((x) => x.status === 'PROPOSED');
  const approved = decisions.find((x) => x.status === 'APPROVED');
  const admin = me!.admin;
  const myArbitratorAddress = chain.family === 'BSC' ? admin.arbitratorAddressBsc : chain.family === 'TRON' ? admin.arbitratorAddressTron : null;

  async function sign(fn: 'approveRuling' | 'executeRuling') {
    if (!chain.family || !chain.chainId || !chain.escrowAddress || !chain.onchainRef || !chain.network) return;
    setSigning(true);
    setChainMsg({ tone: 'info', text: 'Validez l\'opération dans votre wallet…' });
    try {
      const args = fn === 'approveRuling' ? [chain.onchainRef, approved!.buyerBps, approved!.rulingHash] : [chain.onchainRef];
      const hash = await callEscrow({ family: chain.family, networkId: chain.network, chainId: chain.chainId, escrowAddress: chain.escrowAddress, expectedAddress: fn === 'approveRuling' ? myArbitratorAddress : null, fn, args });
      setChainMsg({ tone: 'info', text: `Transaction envoyée (${hash.slice(0, 12)}…). Vérification par le serveur…` });
      if (can('disputes.manage')) {
        for (let i = 0; i < 20; i++) {
          const r = await api.post<{ status: string }>(`/admin-api/disputes/${id}/sync-tx`, { txHash: hash });
          if (r.status === 'CONFIRMED') break;
          if (r.status === 'REVERTED') throw new Error('Transaction annulée par le contrat (quorum, délai d\'appel ou droits d\'arbitre).');
          await new Promise((res) => setTimeout(res, 4000));
        }
      }
      setChainMsg({ tone: 'success', text: fn === 'approveRuling' ? 'Signature d\'arbitre enregistrée par le contrat.' : 'Décision exécutée par le contrat.' });
      refresh();
    } catch (e) {
      setChainMsg({ tone: 'danger', text: walletError(e) });
    } finally {
      setSigning(false);
    }
  }

  return (
    <>
      <Link to="/disputes" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="size-4" aria-hidden /> Litiges
      </Link>
      <PageHeader
        title={`${reasonLabel(d.reason)} — ${order.listing.title ?? order.reference}`}
        subtitle={<span className="font-mono">{order.reference}</span>}
        actions={<StatusBadge status={d.status} labels={DISPUTE_STATUS_LABEL} />}
      />
      {!d.onchainOpened && !closed && (
        <Alert tone="warning" className="mb-4" title="Litige non enregistré par le contrat">
          Les fonds ne sont pas encore bloqués en chaîne : la partie qui a ouvert le litige doit signer l'ouverture depuis son wallet. Aucune décision exécutable ne peut être proposée avant.
        </Alert>
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Exposé">
            <p className="whitespace-pre-line text-sm">{d.description}</p>
            {d.deliveryReference && <p className="mt-2 text-sm text-slate-600">Référence de livraison : {d.deliveryReference}</p>}
            {d.infoRequest && <Alert tone="info" className="mt-3" title="Dernière demande d'informations">{d.infoRequest}</Alert>}
          </Card>
          <Card
            title={`Preuves et conversation (${d.evidenceCount} élément(s) déposé(s))`}
            actions={q.data!.canViewEvidence ? <Button size="sm" variant="outline" onClick={() => setModal('consult')}><Eye className="size-4" aria-hidden /> Consulter</Button> : undefined}
          >
            <p className="flex items-start gap-2 text-sm text-slate-600">
              <FileLock2 className="mt-0.5 size-4 shrink-0" aria-hidden />
              {q.data!.canViewEvidence ? 'L\'accès aux preuves et aux messages exige un motif ; chaque consultation est inscrite au journal d\'audit.' : 'Votre rôle ne permet pas d\'ouvrir les preuves (permission « disputes.evidence »).'}
            </p>
          </Card>
          <Card title="Décisions d'arbitrage">
            {decisions.length === 0 ? (
              <p className="text-sm text-slate-500">Aucune décision proposée.</p>
            ) : (
              <ul className="space-y-3">
                {decisions.map((x) => (
                  <li key={x.id} className="rounded-lg border border-slate-200 p-4 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold">Tour {x.round} — {x.buyerPercent} % à l'acheteur / {100 - x.buyerPercent} % au vendeur</p>
                      <StatusBadge status={x.status} labels={DECISION_STATUS_LABEL} />
                    </div>
                    <p className="mt-2 whitespace-pre-line text-slate-700">{x.justification}</p>
                    <p className="mt-2 text-xs text-slate-500">
                      Proposée par {x.proposedBy?.name ?? '—'} le {formatDateTime(x.createdAt)}
                      {x.approvedBy && ` · validée par ${x.approvedBy.name} le ${formatDateTime(x.approvedAt)}`}
                      {x.executedAt && ` · exécutée le ${formatDateTime(x.executedAt)}`}
                    </p>
                    {x.rejectedReason && <p className="mt-1 text-xs text-red-700">Refusée : {x.rejectedReason}</p>}
                    <p className="mt-1 break-all font-mono text-[10px] text-slate-400">rulingHash {x.rulingHash}</p>
                    {x.status === 'PROPOSED' && q.data!.canDecide && (
                      x.proposedBy?.id === admin.id ? (
                        <p className="mt-3 text-xs text-amber-700">En attente de la validation d'un second administrateur (vous ne pouvez pas valider votre propre proposition).</p>
                      ) : (
                        <div className="mt-3 flex gap-2">
                          <Button size="sm" onClick={() => approve.mutate(x.id)} loading={approve.isPending}>Valider (2ᵉ administrateur)</Button>
                          <Button size="sm" variant="ghost" onClick={() => (setRejectId(x.id), setModal('reject'))}>Refuser</Button>
                        </div>
                      )
                    )}
                  </li>
                ))}
              </ul>
            )}
            {approve.error ? <Alert tone="danger" className="mt-3">{errorMessage(approve.error)}</Alert> : null}
            {q.data!.canDecide && !closed && !pending && !approved && (
              <Button className="mt-4" onClick={() => setModal('propose')} disabled={t.escrowStatus !== 'DISPUTED'} title={t.escrowStatus !== 'DISPUTED' ? 'Le litige doit d\'abord être enregistré par le contrat' : undefined}>
                <Gavel className="size-4" aria-hidden /> Proposer une décision
              </Button>
            )}
          </Card>
          {approved && t.escrowStatus === 'DISPUTED' && (
            <Card title="Exécution en chaîne">
              <Alert tone="info" className="mb-3">{chain.notice}</Alert>
              <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm">
                {chain.steps.map((s) => (
                  <li key={s.function}><span className="font-mono">{s.function}</span> — {s.by}</li>
                ))}
              </ol>
              <div className="flex flex-wrap gap-2">
                {myArbitratorAddress ? (
                  <Button onClick={() => sign('approveRuling')} loading={signing}>
                    <Wallet className="size-4" aria-hidden /> Signer comme arbitre ({myArbitratorAddress.slice(0, 8)}…)
                  </Button>
                ) : (
                  <p className="text-sm text-slate-600">Aucune adresse d'arbitre {chain.family === 'TRON' ? 'TRON' : 'BNB Smart Chain'} n'est associée à votre compte : la signature doit venir d'un arbitre habilité par le contrat.</p>
                )}
                <Button variant="outline" onClick={() => sign('executeRuling')} loading={signing}>Exécuter (après le délai d'appel)</Button>
                {can('disputes.manage') && (
                  <Button variant="ghost" onClick={() => setModal('sync')}><RefreshCw className="size-4" aria-hidden /> Synchroniser une transaction</Button>
                )}
              </div>
            </Card>
          )}
          {/* Hors de la carte : celle-ci disparaît dès que le contrat a exécuté la décision. */}
          {chainMsg && <Alert tone={chainMsg.tone}>{chainMsg.text}</Alert>}
          <Card title="Chronologie">
            <ol className="space-y-2 text-sm">
              {d.timeline.map((e, i) => (
                <li key={i} className="border-l-2 border-slate-200 pl-3">
                  <p className="whitespace-pre-line">{e.message}</p>
                  <p className="text-xs text-slate-500">{formatDateTime(e.createdAt)} · {AUTHOR[e.actor] ?? e.actor}</p>
                </li>
              ))}
            </ol>
          </Card>
        </div>
        <div className="space-y-6">
          {can('disputes.manage') && !closed && (
            <Card title="Instruction">
              <div className="flex flex-col gap-2">
                {d.assignedAdmin?.id !== admin.id && (
                  <Button variant="outline" onClick={() => assign.mutate()} loading={assign.isPending}><UserCheck className="size-4" aria-hidden /> Prendre en charge</Button>
                )}
                <Button variant="outline" onClick={() => setModal('info')}>Demander des informations</Button>
                <Button variant="ghost" onClick={() => setModal('note')}><PenLine className="size-4" aria-hidden /> Note interne</Button>
              </div>
              <p className="mt-3 text-xs text-slate-500">Attribué à : {d.assignedAdmin?.name ?? 'personne'}</p>
            </Card>
          )}
          <Card title="Dossier">
            <DefinitionList
              items={[
                ['Ouvert par', d.openedByRole === 'BUYER' ? 'Acheteur' : 'Vendeur'],
                ['Ouvert le', formatDateTime(d.createdAt)],
                ['Échéance de réponse', d.responseDeadline ? formatDateTime(d.responseDeadline) : '—'],
                ['Enregistré en chaîne', d.onchainOpened ? 'Oui' : 'Non'],
                ['Clos le', d.closedAt ? formatDateTime(d.closedAt) : '—']
              ]}
            />
          </Card>
          <Card title="Séquestre">
            <DefinitionList
              items={[
                ['Montant', t.totalBaseUnits ? `${formatBaseUnits(t.totalBaseUnits, t.decimals)} ${PAYMENT_ASSET_INFO[t.asset as PaymentAsset]?.label ?? ''}` : formatUsdCents(order.totalUsdCents)],
                ['Réseau', chain.networkLabel ? <span key="n">{chain.networkLabel} {chain.isTestnet && <Badge tone="warning">Test</Badge>}</span> : '—'],
                ['Séquestre', <StatusBadge key="e" status={t.escrowStatus} labels={ESCROW_STATUS_LABEL} />],
                ['Commande', <StatusBadge key="o" status={order.status} labels={ORDER_STATUS_LABEL} />]
              ]}
            />
            {can(['transactions.view', 'support.view']) && <Link to={`/transactions/${order.id}`} className="mt-3 inline-block text-sm underline">Détail de la transaction</Link>}
          </Card>
          {[['Acheteur', buyer], ['Vendeur', seller]].map(([label, p]) => {
            const party = p as DisputeDetail['buyer'];
            return (
              <Card key={label as string} title={label as string}>
                <p className="font-medium">{can(['users.view', 'support.view']) ? <Link to={`/users/${party.id}`} className="underline">{party.displayName}</Link> : party.displayName}</p>
                <p className="text-sm text-slate-600">{party.email}</p>
                <p className="mt-1 flex flex-wrap gap-2"><StatusBadge status={party.kycStatus} labels={KYC_STATUS_LABEL} /> <StatusBadge status={party.accountStatus} labels={ACCOUNT_STATUS_LABEL} /></p>
              </Card>
            );
          })}
        </div>
      </div>
      <ConsultModal open={modal === 'consult'} onClose={() => setModal(null)} disputeId={id} />
      <InfoModal open={modal === 'info'} onClose={() => setModal(null)} disputeId={id} onDone={refresh} />
      <NoteModal open={modal === 'note'} onClose={() => setModal(null)} disputeId={id} onDone={refresh} />
      <ProposeModal open={modal === 'propose'} onClose={() => setModal(null)} disputeId={id} onDone={refresh} />
      <RejectModal open={modal === 'reject'} onClose={() => setModal(null)} disputeId={id} decisionId={rejectId} onDone={refresh} />
      <SyncModal open={modal === 'sync'} onClose={() => setModal(null)} disputeId={id} onDone={refresh} />
    </>
  );
}

interface Consultation {
  evidence: Array<{ id: string; authorType: string; text: string | null; attachment: { id: string; name: string } | null; sha256: string; createdAt: string }>;
  messages: Array<{ id: string; senderType: string; body: string; attachment: { id: string; name: string } | null; createdAt: string }>;
}

function ConsultModal({ open, onClose, disputeId }: { open: boolean; onClose: () => void; disputeId: string }) {
  const [justification, setJustification] = useState('');
  const [tab, setTab] = useState<'evidence' | 'messages'>('evidence');
  const m = useMutation({ mutationFn: () => api.post<Consultation>(`/admin-api/disputes/${disputeId}/consult`, { justification }) });
  const close = () => {
    m.reset();
    setJustification('');
    onClose();
  };
  return (
    <Modal open={open} onClose={close} title="Consultation des preuves" wide>
      {!m.data ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Alert tone="warning">Accès encadré : indiquez le motif de la consultation. Il est inscrit au journal d'audit avec votre identité.</Alert>
          <Field label="Motif de la consultation" hint="10 caractères minimum.">{(p) => <Textarea {...p} rows={2} value={justification} onChange={(e) => setJustification(e.target.value)} maxLength={500} />}</Field>
          {m.error ? <Alert tone="danger">{errorMessage(m.error)}</Alert> : null}
          <Button type="submit" loading={m.isPending} disabled={justification.trim().length < 10}>Consulter</Button>
        </form>
      ) : (
        <div>
          <Tabs value={tab} onChange={setTab} items={[{ value: 'evidence', label: `Preuves (${m.data.evidence.length})` }, { value: 'messages', label: `Messages (${m.data.messages.length})` }]} />
          <div className="mt-4 max-h-[60vh] space-y-3 overflow-y-auto">
            {tab === 'evidence'
              ? m.data.evidence.map((e) => (
                  <div key={e.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                    <p className="text-xs font-semibold text-slate-600">{AUTHOR[e.authorType] ?? e.authorType} · {formatDateTime(e.createdAt)}</p>
                    {e.text && <p className="mt-1 whitespace-pre-line">{e.text}</p>}
                    {e.attachment && (
                      <a href={api.url(`/admin-api/disputes/${disputeId}/evidence/${e.id}/file`)} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 underline">
                        <Paperclip className="size-3" aria-hidden /> {e.attachment.name}
                      </a>
                    )}
                    <p className="mt-1 break-all font-mono text-[10px] text-slate-400">sha256 {e.sha256}</p>
                  </div>
                ))
              : m.data.messages.length === 0
                ? <p className="text-sm text-slate-500">Aucun message.</p>
                : m.data.messages.map((msg) => (
                    <div key={msg.id} className="rounded-lg bg-slate-50 p-3 text-sm">
                      <p className="text-xs font-semibold text-slate-600">{AUTHOR[msg.senderType] ?? msg.senderType} · {formatDateTime(msg.createdAt)}</p>
                      <p className="mt-1 whitespace-pre-line">{msg.body}</p>
                      {msg.attachment && (
                        <a href={api.url(`/admin-api/disputes/${disputeId}/messages/${msg.id}/file`)} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 underline">
                          <Paperclip className="size-3" aria-hidden /> {msg.attachment.name}
                        </a>
                      )}
                    </div>
                  ))}
          </div>
        </div>
      )}
    </Modal>
  );
}

function useAction(onDone: () => void, onClose: () => void, success: string, fn: () => Promise<unknown>) {
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      toast('success', success);
      onDone();
      onClose();
    }
  });
}

function InfoModal({ open, onClose, disputeId, onDone }: { open: boolean; onClose: () => void; disputeId: string; onDone: () => void }) {
  const [message, setMessage] = useState('');
  const [to, setTo] = useState('BOTH');
  const m = useAction(onDone, onClose, 'Demande envoyée aux parties.', () => api.post(`/admin-api/disputes/${disputeId}/request-info`, { message, to }));
  return (
    <Modal open={open} onClose={onClose} title="Demander des informations" footer={<><Button variant="ghost" onClick={onClose}>Annuler</Button><Button loading={m.isPending} disabled={message.trim().length < 10} onClick={() => m.mutate()}>Envoyer</Button></>}>
      <div className="space-y-3">
        <Field label="Destinataire">
          {(p) => (
            <Select {...p} value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="BOTH">Les deux parties</option>
              <option value="BUYER">L'acheteur</option>
              <option value="SELLER">Le vendeur</option>
            </Select>
          )}
        </Field>
        <Field label="Message" hint="10 caractères minimum. Transmis aux parties.">{(p) => <Textarea {...p} rows={4} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={1000} />}</Field>
        {m.error ? <Alert tone="danger">{errorMessage(m.error)}</Alert> : null}
      </div>
    </Modal>
  );
}

function NoteModal({ open, onClose, disputeId, onDone }: { open: boolean; onClose: () => void; disputeId: string; onDone: () => void }) {
  const [note, setNote] = useState('');
  const m = useAction(onDone, onClose, 'Note ajoutée.', () => api.post(`/admin-api/disputes/${disputeId}/notes`, { note }));
  return (
    <Modal open={open} onClose={onClose} title="Note interne" footer={<><Button variant="ghost" onClick={onClose}>Annuler</Button><Button loading={m.isPending} disabled={note.trim().length < 3} onClick={() => m.mutate()}>Ajouter</Button></>}>
      <Field label="Note (visible par l'équipe KOLIS uniquement, jamais par les parties)">{(p) => <Textarea {...p} rows={4} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />}</Field>
      {m.error ? <Alert tone="danger" className="mt-3">{errorMessage(m.error)}</Alert> : null}
    </Modal>
  );
}

function ProposeModal({ open, onClose, disputeId, onDone }: { open: boolean; onClose: () => void; disputeId: string; onDone: () => void }) {
  const elevated = useElevated();
  const [percent, setPercent] = useState('100');
  const [justification, setJustification] = useState('');
  const bps = Math.round(Number(percent) * 100);
  const valid = Number.isFinite(bps) && bps >= 0 && bps <= 10_000 && justification.trim().length >= 30;
  const m = useAction(onDone, onClose, 'Décision proposée. Un second administrateur doit la valider.', () => elevated(() => api.post(`/admin-api/disputes/${disputeId}/decisions`, { buyerBps: bps, justification })));
  return (
    <Modal open={open} onClose={onClose} title="Proposer une décision" wide footer={<><Button variant="ghost" onClick={onClose}>Annuler</Button><Button loading={m.isPending} disabled={!valid} onClick={() => m.mutate()}>Proposer</Button></>}>
      <div className="space-y-3">
        <Alert tone="info">La décision doit être motivée par l'examen des preuves. Elle devra être validée par un second administrateur, puis signée en chaîne par le quorum d'arbitres ; les parties disposent d'un délai d'appel fixé par le contrat.</Alert>
        <Field label="Part remboursée à l'acheteur (%)" hint={`Le vendeur reçoit ${Number.isFinite(bps) ? (100 - bps / 100).toFixed(2) : '—'} % (déduction faite des frais, selon les règles du contrat).`}>
          {(p) => <Input {...p} type="number" min={0} max={100} step={0.01} value={percent} onChange={(e) => setPercent(e.target.value)} className="w-40" />}
        </Field>
        <Field label="Motivation" hint="30 caractères minimum. Communiquée aux parties.">{(p) => <Textarea {...p} rows={6} value={justification} onChange={(e) => setJustification(e.target.value)} maxLength={4000} />}</Field>
        {m.error ? <Alert tone="danger">{errorMessage(m.error)}</Alert> : null}
      </div>
    </Modal>
  );
}

function RejectModal({ open, onClose, disputeId, decisionId, onDone }: { open: boolean; onClose: () => void; disputeId: string; decisionId: string | null; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const m = useAction(onDone, onClose, 'Proposition refusée.', () => api.post(`/admin-api/disputes/${disputeId}/decisions/${decisionId}/reject`, { reason }));
  return (
    <Modal open={open} onClose={onClose} title="Refuser la proposition" footer={<><Button variant="ghost" onClick={onClose}>Annuler</Button><Button variant="danger" loading={m.isPending} disabled={reason.trim().length < 10} onClick={() => m.mutate()}>Refuser</Button></>}>
      <Field label="Motif du refus" hint="10 caractères minimum.">{(p) => <Textarea {...p} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />}</Field>
      {m.error ? <Alert tone="danger" className="mt-3">{errorMessage(m.error)}</Alert> : null}
    </Modal>
  );
}

function SyncModal({ open, onClose, disputeId, onDone }: { open: boolean; onClose: () => void; disputeId: string; onDone: () => void }) {
  const [txHash, setTxHash] = useState('');
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => api.post<{ status: string; confirmations?: number; required?: number }>(`/admin-api/disputes/${disputeId}/sync-tx`, { txHash: txHash.trim() }),
    onSuccess: (r) => {
      toast(r.status === 'CONFIRMED' ? 'success' : 'info', r.status === 'CONFIRMED' ? 'Transaction vérifiée et appliquée.' : r.status === 'REVERTED' ? 'Transaction annulée par le réseau.' : `En attente de confirmations (${r.confirmations ?? 0}/${r.required ?? '?'}).`);
      onDone();
      if (r.status !== 'PENDING') onClose();
    }
  });
  return (
    <Modal open={open} onClose={onClose} title="Synchroniser une transaction d'arbitre" footer={<><Button variant="ghost" onClick={onClose}>Fermer</Button><Button loading={m.isPending} disabled={txHash.trim().length < 64} onClick={() => m.mutate()}>Vérifier</Button></>}>
      <p className="mb-3 text-sm text-slate-600">Si un arbitre a signé depuis un autre appareil, collez le hash de sa transaction : le serveur la vérifie lui-même sur la chaîne (l'indexeur le ferait aussi automatiquement).</p>
      <Field label="Hash de transaction">{(p) => <Input {...p} value={txHash} onChange={(e) => setTxHash(e.target.value)} className="w-full font-mono" />}</Field>
      {m.error ? <Alert tone="danger" className="mt-3">{errorMessage(m.error)}</Alert> : null}
    </Modal>
  );
}
