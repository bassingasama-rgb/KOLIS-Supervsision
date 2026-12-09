import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, ExternalLink, Gavel, PackageCheck, ShieldCheck, Truck, Undo2, Wallet } from 'lucide-react';
import { DELIVERY_STATUS_LABEL, DISPUTE_REASONS, DISPUTE_REASON_LABEL, DISPUTE_STATUS_LABEL, ESCROW_STATUS_LABEL, ORDER_STATUS_LABEL, PAYMENT_STATUS_LABEL } from '@kolis/shared';
import {
  Alert,
  Badge,
  Button,
  Card,
  DefinitionList,
  ErrorState,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Spinner,
  StatusBadge,
  Tabs,
  Textarea,
  errorMessage,
  fileToBase64,
  formatBaseUnits,
  formatDateTime,
  formatUsdCents,
  formatXof,
  shortAddress,
  useToast
} from '@kolis/ui';
import { api } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';
import { useChainTx } from '../lib/useChainTx.ts';
import { callEscrow, payIntoEscrow, walletError, type EscrowFunction, type Family, type PaymentPayload, type PayStep } from '../lib/wallet.ts';
import { connectWallet } from '../lib/walletProof.ts';
import { OrderMessages } from '../components/Messages.tsx';

interface Chain {
  family: Family;
  networkId: string;
  networkLabel: string;
  chainId: string;
  escrowAddress: string;
  isTestnet: boolean;
}

export interface OrderDetailData {
  id: string;
  reference: string;
  role: 'BUYER' | 'SELLER';
  listingId: string;
  listing: { title: string; kind?: string; city?: string };
  quantity: number;
  unitPriceXof: number;
  subtotalUsdCents: number;
  feeUsdCents: number;
  totalUsdCents: number;
  status: string;
  deliveryStatus: string;
  shippingAddress: string | null;
  buyerNote: string | null;
  cancelReason: string | null;
  buyer: { id: string; displayName: string };
  seller: { id: string; displayName: string };
  transaction: {
    reference: string;
    asset: string | null;
    assetLabel: string | null;
    networkId: string | null;
    onchainRef: `0x${string}` | null;
    decimals: number | null;
    amount: string | null;
    fee: string | null;
    total: string | null;
    sellerAmount: string | null;
    buyerAddress: string | null;
    sellerAddress: string | null;
    paymentStatus: string;
    escrowStatus: string;
    authorizationExpiresAt: string | null;
    releaseAfter: string | null;
    fundingTxHash: string | null;
    fundingTxUrl: string | null;
    settlementTxHash: string | null;
    settlementTxUrl: string | null;
    chain: Chain | null;
  };
  delivery: { carrier: string | null; trackingNumber: string | null; shippedAt: string | null; inTransitAt: string | null; deliveredAt: string | null; note: string | null } | null;
  dispute: { id: string; status: string; reason: string; onchainOpened: boolean } | null;
  unreadMessages: number;
  actions: string[];
  events: Array<{ type: string; from: string | null; to: string | null; actor: string; message: string; createdAt: string }>;
  createdAt: string;
  isDemo: boolean;
}

const ACTOR_LABEL: Record<string, string> = { BUYER: 'Acheteur', SELLER: 'Vendeur', SYSTEM: 'Système', CHAIN: 'Blockchain', ADMIN: 'Administration' };

export function OrderDetailPage() {
  const { id = '' } = useParams();
  const me = useAuth().me?.user;
  // Les notifications « Nouveau message » pointent vers ?tab=messages.
  const [params] = useSearchParams();
  const [tab, setTab] = useState<'suivi' | 'messages'>(params.get('tab') === 'messages' ? 'messages' : 'suivi');
  const q = useQuery({ queryKey: ['order', id], queryFn: () => api.get<{ order: OrderDetailData }>(`/api/orders/${id}`).then((r) => r.order), refetchInterval: 30_000 });
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const o = q.data!;
  const t = o.transaction;
  return (
    <>
      <Link to="/app/orders" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="size-4" aria-hidden /> Mes commandes
      </Link>
      <PageHeader
        title={o.listing.title}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{o.reference}</span>
            <Badge tone={o.role === 'BUYER' ? 'info' : 'brand'}>{o.role === 'BUYER' ? 'Achat' : 'Vente'}</Badge>
            {o.isDemo && <Badge tone="warning">Démonstration</Badge>}
          </span>
        }
        actions={<StatusBadge status={o.status} labels={ORDER_STATUS_LABEL} />}
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <ActionsPanel o={o} />
          <Card>
            <Tabs
              value={tab}
              onChange={setTab}
              items={[
                { value: 'suivi', label: 'Historique' },
                { value: 'messages', label: <>Messages {o.unreadMessages > 0 && <Badge tone="brand">{o.unreadMessages}</Badge>}</> }
              ]}
            />
            <div className="mt-4">
              {tab === 'suivi' ? (
                <ol className="relative space-y-4 border-l border-slate-200 pl-5">
                  {o.events.map((e, i) => (
                    <li key={i}>
                      <span className="absolute -left-1.5 mt-1.5 size-3 rounded-full bg-brand-500 ring-4 ring-white" aria-hidden />
                      <p className="text-sm text-slate-900">{e.message}</p>
                      <p className="text-xs text-slate-500">
                        {formatDateTime(e.createdAt)} · {ACTOR_LABEL[e.actor] ?? e.actor}
                      </p>
                    </li>
                  ))}
                </ol>
              ) : (
                <OrderMessages orderId={o.id} viewerId={me!.id} />
              )}
            </div>
          </Card>
        </div>
        <div className="space-y-6">
          <Card title="Récapitulatif">
            <DefinitionList
              items={[
                ['Quantité', o.quantity],
                ['Prix unitaire', formatXof(o.unitPriceXof)],
                ['Sous-total', formatUsdCents(o.subtotalUsdCents)],
                ['Frais de service', formatUsdCents(o.feeUsdCents)],
                ['Total', <strong key="t">{formatUsdCents(o.totalUsdCents)}</strong>],
                [o.role === 'BUYER' ? 'Vendeur' : 'Acheteur', o.role === 'BUYER' ? <Link key="s" className="text-brand-700 underline" to={`/sellers/${o.seller.id}`}>{o.seller.displayName}</Link> : o.buyer.displayName],
                ['Créée le', formatDateTime(o.createdAt)]
              ]}
            />
            <Link to={`/listings/${o.listingId}`} className="mt-3 inline-block text-sm text-brand-700 underline">
              Voir l'annonce
            </Link>
          </Card>
          <Card title="Séquestre">
            <DefinitionList
              items={[
                ['Paiement', <StatusBadge key="p" status={t.paymentStatus} labels={PAYMENT_STATUS_LABEL} />],
                ['Séquestre', <StatusBadge key="e" status={t.escrowStatus} labels={ESCROW_STATUS_LABEL} />],
                ['Actif', t.assetLabel ?? '—'],
                ['Réseau', t.chain ? <span key="n">{t.chain.networkLabel} {t.chain.isTestnet && <Badge tone="warning">Test</Badge>}</span> : '—'],
                ['Montant', t.total ? `${formatBaseUnits(t.total, t.decimals)} (dont frais ${formatBaseUnits(t.fee, t.decimals)})` : '—'],
                ['Contrat', t.chain ? <span key="c" className="font-mono text-xs" title={t.chain.escrowAddress}>{shortAddress(t.chain.escrowAddress)}</span> : '—'],
                ['Adresse acheteur', t.buyerAddress ? <span key="b" className="font-mono text-xs">{shortAddress(t.buyerAddress)}</span> : '—'],
                ['Adresse vendeur', t.sellerAddress ? <span key="s" className="font-mono text-xs">{shortAddress(t.sellerAddress)}</span> : '—'],
                ['Fin de protection', t.releaseAfter ? formatDateTime(t.releaseAfter) : '—']
              ]}
            />
            <div className="mt-3 space-y-1 text-sm">
              {t.fundingTxUrl && (
                <a className="flex items-center gap-1 text-brand-700 underline" href={t.fundingTxUrl} target="_blank" rel="noreferrer">
                  Transaction de dépôt <ExternalLink className="size-3" aria-hidden />
                </a>
              )}
              {t.settlementTxUrl && (
                <a className="flex items-center gap-1 text-brand-700 underline" href={t.settlementTxUrl} target="_blank" rel="noreferrer">
                  Transaction de règlement <ExternalLink className="size-3" aria-hidden />
                </a>
              )}
            </div>
          </Card>
          <Card title="Livraison">
            <DefinitionList
              items={[
                ['État', <StatusBadge key="d" status={o.deliveryStatus} labels={DELIVERY_STATUS_LABEL} />],
                ['Adresse', o.shippingAddress ?? '—'],
                ['Transporteur', o.delivery?.carrier ?? '—'],
                ['N° de suivi', o.delivery?.trackingNumber ?? '—'],
                ['Expédiée', o.delivery?.shippedAt ? formatDateTime(o.delivery.shippedAt) : '—'],
                ['Livrée', o.delivery?.deliveredAt ? formatDateTime(o.delivery.deliveredAt) : '—']
              ]}
            />
            {o.delivery?.note && <p className="mt-2 text-sm text-slate-600">{o.delivery.note}</p>}
          </Card>
        </div>
      </div>
    </>
  );
}

/* ---------------------------------------------------------------- Actions */

function ActionsPanel({ o }: { o: OrderDetailData }) {
  const has = (a: string) => o.actions.includes(a);
  const chainTx = useChainTx(o.id);
  const t = o.transaction;
  const chain = t.chain;

  function sign(fn: EscrowFunction, args: `0x${string}`[], expected: string | null, success: string) {
    if (!chain) return;
    void chainTx.run(() => callEscrow({ ...chain, expectedAddress: expected, fn, args }), success);
  }
  const ref = t.onchainRef;

  return (
    <Card title="Prochaines étapes">
      {o.status === 'CANCELLED' && <Alert tone="info">Commande annulée{o.cancelReason ? ` : ${o.cancelReason}` : ''}.</Alert>}
      {o.actions.length === 0 && o.status !== 'CANCELLED' && <p className="text-sm text-slate-600">Aucune action n'est attendue de votre part pour le moment.</p>}
      {has('PAY') && <PaymentPanel o={o} />}
      <div className="mt-2 flex flex-wrap gap-2">
        {has('CONFIRM_RECEIPT') && ref && (
          <ConfirmButton
            label="Confirmer la réception"
            icon={<CheckCircle2 className="size-4" aria-hidden />}
            title="Confirmer la réception ?"
            text={`Le contrat libérera ${formatBaseUnits(t.sellerAmount, t.decimals)} ${t.assetLabel ?? ''} vers l'adresse du vendeur ${shortAddress(t.sellerAddress)}. Cette action est définitive. Vous la signez depuis votre wallet (${t.buyerAddress ? shortAddress(t.buyerAddress) : ''}).`}
            busy={chainTx.busy}
            onConfirm={() => sign('confirmReceipt', [ref], t.buyerAddress, 'Réception confirmée : les fonds ont été libérés au vendeur.')}
          />
        )}
        {has('DECLARE_DELIVERED') && <DeliveryButton o={o} status="DELIVERED" label="J'ai reçu le colis (sans libérer)" />}
        {has('MARK_PREPARING') && <DeliveryButton o={o} status="PREPARING" label="Marquer en préparation" />}
        {has('MARK_SHIPPED') && <DeliveryButton o={o} status="SHIPPED" label="Marquer expédiée" withTracking />}
        {has('MARK_IN_DELIVERY') && <DeliveryButton o={o} status="IN_DELIVERY" label="En cours de livraison" />}
        {has('MARK_DELIVERED') && <DeliveryButton o={o} status="DELIVERED" label="Marquer livrée" />}
        {has('REFUND') && ref && (
          <ConfirmButton
            variant="outline"
            label="Rembourser l'acheteur"
            icon={<Undo2 className="size-4" aria-hidden />}
            title="Rembourser intégralement l'acheteur ?"
            text={`Le contrat renverra la totalité du dépôt (${formatBaseUnits(t.total, t.decimals)} ${t.assetLabel ?? ''}) à l'adresse de l'acheteur. Signez depuis votre wallet vendeur ${shortAddress(t.sellerAddress)}.`}
            busy={chainTx.busy}
            onConfirm={() => sign('refundBySeller', [ref], t.sellerAddress, 'Remboursement effectué par le contrat.')}
          />
        )}
        {has('RELEASE_AFTER_TIMEOUT') && ref && (
          <ConfirmButton
            variant="outline"
            label="Libérer (fin de protection)"
            icon={<ShieldCheck className="size-4" aria-hidden />}
            title="Libérer les fonds au vendeur ?"
            text="La période de protection est terminée sans litige : n'importe qui peut demander au contrat de libérer les fonds vers l'adresse du vendeur. Les frais de réseau sont à votre charge."
            busy={chainTx.busy}
            onConfirm={() => sign('releaseAfterTimeout', [ref], null, 'Fonds libérés au vendeur par le contrat.')}
          />
        )}
        {has('CANCEL') && <CancelButton orderId={o.id} />}
        {has('OPEN_DISPUTE') && !o.dispute && <DisputeButton o={o} onSign={(args) => sign('openDispute', args, o.role === 'BUYER' ? t.buyerAddress : t.sellerAddress, 'Litige enregistré par le contrat : les fonds sont bloqués jusqu\'à la décision.')} busy={chainTx.busy} />}
      </div>
      {o.dispute && (
        <Alert tone="warning" className="mt-4" title={`Litige — ${DISPUTE_STATUS_LABEL[o.dispute.status as keyof typeof DISPUTE_STATUS_LABEL] ?? o.dispute.status}`}>
          <p>{DISPUTE_REASON_LABEL[o.dispute.reason as keyof typeof DISPUTE_REASON_LABEL] ?? o.dispute.reason}</p>
          {!o.dispute.onchainOpened && t.escrowStatus === 'FUNDED' && (
            <p className="mt-1">Le litige n'est pas encore enregistré par le contrat : signez-le depuis la page du litige pour bloquer la libération automatique.</p>
          )}
          <Link to={`/app/disputes/${o.dispute.id}`} className="mt-2 inline-flex items-center gap-1 font-medium underline">
            <Gavel className="size-4" aria-hidden /> Ouvrir le dossier
          </Link>
        </Alert>
      )}
      {chainTx.message && (
        <Alert tone={chainTx.phase === 'error' ? 'danger' : chainTx.phase === 'done' ? 'success' : 'info'} className="mt-4">
          {chainTx.phase === 'wallet' ? 'Validez l\'opération dans votre wallet…' : chainTx.message}
        </Alert>
      )}
      {chainTx.phase === 'wallet' && !chainTx.message && <Alert className="mt-4">Validez l'opération dans votre wallet…</Alert>}
    </Card>
  );
}

function ConfirmButton({ label, icon, title, text, onConfirm, busy, variant = 'primary' }: { label: string; icon: React.ReactNode; title: string; text: string; onConfirm: () => void; busy: boolean; variant?: 'primary' | 'outline' }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)} loading={busy}>
        {icon} {label}
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={title}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>Annuler</Button>
            <Button
              onClick={() => {
                setOpen(false);
                onConfirm();
              }}
            >
              Signer dans mon wallet
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-700">{text}</p>
      </Modal>
    </>
  );
}

function useOrderMutation<T>(orderId: string, fn: (b: T) => Promise<unknown>, success: string) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      toast('success', success);
      void qc.invalidateQueries({ queryKey: ['order', orderId] });
      void qc.invalidateQueries({ queryKey: ['orders'] });
    }
  });
}

function DeliveryButton({ o, status, label, withTracking }: { o: OrderDetailData; status: 'PREPARING' | 'SHIPPED' | 'IN_DELIVERY' | 'DELIVERED'; label: string; withTracking?: boolean }) {
  const [open, setOpen] = useState(false);
  const [carrier, setCarrier] = useState('');
  const [tracking, setTracking] = useState('');
  const [note, setNote] = useState('');
  const m = useOrderMutation(o.id, () => api.post(`/api/orders/${o.id}/delivery`, { status, carrier: carrier || undefined, trackingNumber: tracking || undefined, note: note || undefined }), 'Suivi de livraison mis à jour.');
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {status === 'DELIVERED' ? <PackageCheck className="size-4" aria-hidden /> : <Truck className="size-4" aria-hidden />} {label}
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={label}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>Annuler</Button>
            <Button loading={m.isPending} onClick={() => m.mutate(undefined, { onSuccess: () => setOpen(false) })}>Valider</Button>
          </>
        }
      >
        <div className="space-y-3">
          {status === 'DELIVERED' && o.role === 'BUYER' && (
            <Alert tone="info">Cette déclaration n'envoie aucun fonds. Pour payer le vendeur, utilisez « Confirmer la réception » une fois le produit vérifié.</Alert>
          )}
          {withTracking && (
            <>
              <Field label="Transporteur">{(p) => <Input {...p} value={carrier} onChange={(e) => setCarrier(e.target.value)} maxLength={80} />}</Field>
              <Field label="Numéro de suivi" hint="Obligatoire, sauf remise en main propre décrite ci-dessous.">{(p) => <Input {...p} value={tracking} onChange={(e) => setTracking(e.target.value)} maxLength={80} />}</Field>
            </>
          )}
          <Field label="Note (facultatif)">{(p) => <Textarea {...p} rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />}</Field>
          {m.error ? <Alert tone="danger">{errorMessage(m.error)}</Alert> : null}
        </div>
      </Modal>
    </>
  );
}

function CancelButton({ orderId }: { orderId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const m = useOrderMutation(orderId, () => api.post(`/api/orders/${orderId}/cancel`, { reason }), 'Commande annulée.');
  return (
    <>
      <Button variant="ghost" onClick={() => setOpen(true)}>Annuler la commande</Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Annuler la commande"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>Retour</Button>
            <Button variant="danger" disabled={reason.trim().length < 3} loading={m.isPending} onClick={() => m.mutate(undefined, { onSuccess: () => setOpen(false) })}>
              Confirmer l'annulation
            </Button>
          </>
        }
      >
        <Field label="Motif" required>{(p) => <Textarea {...p} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />}</Field>
        {m.error ? <Alert tone="danger" className="mt-3">{errorMessage(m.error)}</Alert> : null}
      </Modal>
    </>
  );
}

export function DisputeButton({ o, onSign, busy }: { o: OrderDetailData; onSign: (args: `0x${string}`[]) => void; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<string>(DISPUTE_REASONS[0]);
  const [description, setDescription] = useState('');
  const [deliveryReference, setDeliveryReference] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [chainArgs, setChainArgs] = useState<`0x${string}`[] | null>(null);
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: async () =>
      api.post<{ dispute: { id: string }; chainAction: { args: `0x${string}`[] } | null; warning: string | null }>(`/api/orders/${o.id}/dispute`, {
        reason,
        description,
        deliveryReference: deliveryReference || undefined,
        attachment: file ? { name: file.name, data: await fileToBase64(file) } : undefined
      }),
    onSuccess: (r) => {
      // Si une signature est attendue, la commande n'est rafraîchie qu'à la fermeture de la
      // fenêtre : le rafraîchissement ferait disparaître ce bouton (litige existant) et l'étape de signature.
      if (r.chainAction) setChainArgs(r.chainAction.args);
      else close();
    }
  });
  function close() {
    setOpen(false);
    void qc.invalidateQueries({ queryKey: ['order', o.id] });
  }
  return (
    <>
      <Button variant="danger" onClick={() => setOpen(true)} loading={busy}>
        <Gavel className="size-4" aria-hidden /> Ouvrir un litige
      </Button>
      <Modal
        open={open}
        onClose={close}
        title={chainArgs ? 'Enregistrer le litige dans le contrat' : 'Ouvrir un litige'}
        wide
        footer={
          chainArgs ? (
            <>
              <Button variant="ghost" onClick={close}>Plus tard</Button>
              <Button
                onClick={() => {
                  close();
                  onSign(chainArgs);
                }}
              >
                <Wallet className="size-4" aria-hidden /> Signer dans mon wallet
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" onClick={() => setOpen(false)}>Annuler</Button>
              <Button variant="danger" disabled={description.trim().length < 20} loading={m.isPending} onClick={() => m.mutate()}>
                Déposer le dossier
              </Button>
            </>
          )
        }
      >
        {chainArgs ? (
          <div className="space-y-3 text-sm text-slate-700">
            <Alert tone="success">Dossier enregistré. Les parties et l'équipe d'arbitrage sont notifiées.</Alert>
            <p>
              Étape suivante : signez l'ouverture du litige dans le contrat de séquestre ({o.transaction.chain?.networkLabel}). Tant que ce n'est pas fait, la libération automatique reste possible à la fin de la période de protection.
            </p>
            <p className="font-mono text-xs break-all">Empreinte du dossier : {chainArgs[1]}</p>
          </div>
        ) : (
          <div className="space-y-3">
            <Alert tone="info">
              Les fonds restent dans le contrat de séquestre d'origine. Le dossier est examiné par au moins deux administrateurs, puis la décision doit être validée en chaîne par un quorum d'arbitres. Le contrat ne peut pas vérifier lui-même la livraison : vos preuves sont essentielles.
            </Alert>
            <Field label="Motif" required>
              {(p) => (
                <Select {...p} value={reason} onChange={(e) => setReason(e.target.value)}>
                  {DISPUTE_REASONS.map((r) => (
                    <option key={r} value={r}>{DISPUTE_REASON_LABEL[r]}</option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Description détaillée" required hint="20 caractères minimum. Décrivez les faits, les dates et ce que vous attendez.">
              {(p) => <Textarea {...p} rows={5} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={4000} />}
            </Field>
            <Field label="Référence de livraison (facultatif)">{(p) => <Input {...p} value={deliveryReference} onChange={(e) => setDeliveryReference(e.target.value)} maxLength={120} />}</Field>
            <Field label="Pièce justificative (facultatif)" hint="Image ou PDF, 8 Mo maximum. Les preuves déposées ne peuvent plus être modifiées.">
              {(p) => <Input {...p} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />}
            </Field>
            {m.error ? <Alert tone="danger">{errorMessage(m.error)}</Alert> : null}
          </div>
        )}
      </Modal>
    </>
  );
}

/* ---------------------------------------------------------------- Paiement */

interface AssetOption {
  asset: string;
  label: string;
  warning: string;
  family: Family;
  available: boolean;
  networkLabel?: string;
  reason?: string;
}

const STEP_LABEL: Record<PayStep, string> = {
  connect: 'Connexion au wallet…',
  network: 'Vérification du réseau de test…',
  approve: 'Approbation du montant exact — validez dans votre wallet…',
  deposit: 'Dépôt dans le séquestre — validez dans votre wallet…',
  sent: 'Transaction envoyée, vérification par le serveur…'
};

function PaymentPanel({ o }: { o: OrderDetailData }) {
  const toast = useToast();
  const qc = useQueryClient();
  const chainTx = useChainTx(o.id);
  const [asset, setAsset] = useState(o.transaction.asset ?? '');
  const [payment, setPayment] = useState<PaymentPayload | null>(null);
  const [step, setStep] = useState<PayStep | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const assets = useQuery({ queryKey: ['payment-assets'], queryFn: () => api.get<{ assets: AssetOption[] }>('/api/orders/payment-assets/available').then((r) => r.assets) });
  const wallets = useQuery({ queryKey: ['wallets'], queryFn: () => api.get<{ connections: Array<{ id: string; family: Family; address: string; walletType: string }> }>('/api/wallets') });
  const selected = assets.data?.find((a) => a.asset === asset);
  const connections = wallets.data?.connections.filter((c) => c.family === selected?.family) ?? [];
  const [buyerAddress, setBuyerAddress] = useState('');
  const effectiveAddress = buyerAddress || connections[0]?.address || '';

  async function connect() {
    if (!selected) return;
    setError(null);
    try {
      const c = await connectWallet(selected.family);
      setBuyerAddress(c.address);
      await qc.invalidateQueries({ queryKey: ['wallets'] });
      toast('success', 'Wallet connecté et vérifié. Aucune dépense n\'est autorisée par cette signature.');
    } catch (e) {
      setError(walletError(e));
    }
  }

  async function prepare() {
    setError(null);
    setPreparing(true);
    try {
      const r = await api.post<{ payment: PaymentPayload }>(`/api/orders/${o.id}/payment`, { asset, buyerAddress: effectiveAddress });
      setPayment(r.payment);
      void qc.invalidateQueries({ queryKey: ['order', o.id] });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPreparing(false);
    }
  }

  async function pay() {
    if (!payment) return;
    setError(null);
    const ok = await chainTx.run(
      () =>
        payIntoEscrow(payment, setStep).finally(() => setStep(null)),
      'Paiement confirmé : les fonds sont sécurisés dans le contrat de séquestre.'
    );
    if (ok) setPayment(null);
  }

  if (assets.isLoading || wallets.isLoading) return <Spinner />;
  if (assets.isError) return <ErrorState error={assets.error} />;

  return (
    <div className="rounded-lg border border-brand-200 bg-brand-50/40 p-4">
      <h3 className="mb-2 flex items-center gap-2 font-semibold text-slate-900">
        <ShieldCheck className="size-5 text-brand-600" aria-hidden /> Payer en séquestre
      </h3>
      <p className="mb-4 text-sm text-slate-600">
        Les fonds sont déposés directement dans le contrat de séquestre, jamais sur un compte KOLIS. Ils sont libérés au vendeur après votre confirmation, ou à la fin de la période de protection en l'absence de litige.
      </p>
      {!payment ? (
        <div className="space-y-3">
          <Field label="Moyen de paiement">
            {(p) => (
              <Select {...p} value={asset} onChange={(e) => (setAsset(e.target.value), setBuyerAddress(''))}>
                <option value="">Choisir…</option>
                {assets.data!.map((a) => (
                  <option key={a.asset} value={a.asset} disabled={!a.available}>
                    {a.label}
                    {!a.available ? ' — indisponible' : ''}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {selected && !selected.available && <Alert tone="warning">{selected.reason ?? 'Ce moyen de paiement n\'est pas configuré sur ce serveur.'}</Alert>}
          {selected?.available && (
            <>
              <Alert tone="warning">{selected.warning}</Alert>
              {connections.length ? (
                <Field label="Wallet payeur (vérifié)">
                  {(p) => (
                    <Select {...p} value={effectiveAddress} onChange={(e) => setBuyerAddress(e.target.value)}>
                      {connections.map((c) => (
                        <option key={c.id} value={c.address}>
                          {c.walletType} — {shortAddress(c.address)}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              ) : (
                <p className="text-sm text-slate-600">Connectez d'abord votre wallet : vous signerez un simple message de preuve de propriété, sans aucune autorisation de dépense.</p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button variant={connections.length ? 'outline' : 'primary'} onClick={connect}>
                  <Wallet className="size-4" aria-hidden /> {connections.length ? 'Connecter un autre wallet' : 'Connecter mon wallet'}
                </Button>
                {connections.length > 0 && (
                  <Button onClick={prepare} loading={preparing}>
                    Préparer le paiement
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {payment.isTestToken && <Alert tone="warning" title="Réseau de test">Jeton « TEST — sans valeur réelle » ({payment.networkLabel}). Aucun fonds réel n'est utilisé.</Alert>}
          <DefinitionList
            items={[
              ['Action', 'Dépôt dans le contrat de séquestre'],
              ['Jeton', payment.label],
              ['Réseau', payment.networkLabel],
              ['Montant total', `${formatBaseUnits(payment.approveAmount, payment.decimals, 6)} (dont frais ${formatBaseUnits(payment.fee, payment.decimals, 6)})`],
              ['Contrat de séquestre', <span key="e" className="font-mono text-xs break-all">{payment.escrowAddress}</span>],
              ['Contrat du jeton', <span key="t" className="font-mono text-xs break-all">{payment.tokenAddress}</span>],
              ['Wallet payeur', <span key="b" className="font-mono text-xs break-all">{payment.buyerAddress}</span>],
              ['Autorisation valable jusqu\'au', formatDateTime(payment.expiresAt)]
            ]}
          />
          <p className="text-xs text-slate-500">
            Deux signatures peuvent être demandées : l'approbation du montant EXACT ci-dessus (jamais illimitée), puis le dépôt. Vérifiez les adresses affichées par votre wallet.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={pay} loading={chainTx.busy}>
              Payer {formatBaseUnits(payment.approveAmount, payment.decimals)} {payment.label}
            </Button>
            <Button variant="ghost" onClick={() => setPayment(null)} disabled={chainTx.busy}>
              Retour
            </Button>
          </div>
        </div>
      )}
      {step && <Alert className="mt-3">{STEP_LABEL[step]}</Alert>}
      {!step && chainTx.message && <Alert className="mt-3" tone={chainTx.phase === 'error' ? 'danger' : chainTx.phase === 'done' ? 'success' : 'info'}>{chainTx.message}</Alert>}
      {error && <Alert className="mt-3" tone="danger">{error}</Alert>}
    </div>
  );
}
