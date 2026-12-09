import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { BadgeCheck, Flag, MapPin, Search, ShieldCheck, SlidersHorizontal, Store } from 'lucide-react';
import { Alert, Badge, Button, EmptyState, ErrorState, Field, Input, Modal, Pagination, Select, Spinner, Textarea, cx, errorMessage, formatDate, formatUsdCents, formatXof, useToast } from '@kolis/ui';
import { api } from '../lib/api.ts';
import { isKycApproved, useAuth } from '../lib/auth.tsx';
import { ListingCard, type ListingSummary } from '../components/ListingCard.tsx';

interface Category {
  id: string;
  slug: string;
  name: string;
  activeListings: number;
}

export function useCategories() {
  return useQuery({ queryKey: ['categories'], queryFn: () => api.get<{ categories: Category[] }>('/api/categories'), staleTime: 300_000 });
}

export function Marketplace() {
  const [params, setParams] = useSearchParams();
  const [showFilters, setShowFilters] = useState(false);
  const cats = useCategories();
  const query = Object.fromEntries(params.entries());
  const page = Number(params.get('page') ?? 1);
  const list = useQuery({
    queryKey: ['listings', query],
    queryFn: () => api.get<{ items: ListingSummary[]; total: number; page: number; pageSize: number }>('/api/listings', { pageSize: 24, ...query })
  });
  const set = (k: string, v: string | null) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    if (k !== 'page') p.delete('page');
    setParams(p);
  };
  const onSearch = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const q = String(new FormData(e.currentTarget).get('q') ?? '').trim();
    set('q', q || null);
  };
  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <h1 className="text-2xl font-bold">Marketplace</h1>
      <form onSubmit={onSearch} className="mt-4 flex gap-2" role="search">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <Input name="q" defaultValue={params.get('q') ?? ''} placeholder="Rechercher un produit, un service, une ville…" className="pl-9" aria-label="Recherche" />
        </div>
        <Button type="submit">Rechercher</Button>
        <Button variant="outline" onClick={() => setShowFilters(!showFilters)} aria-expanded={showFilters} className="md:hidden" aria-label="Filtres">
          <SlidersHorizontal className="size-4" />
        </Button>
      </form>
      <div className="mt-6 grid gap-6 md:grid-cols-[220px_1fr]">
        <aside className={showFilters ? 'block' : 'hidden md:block'} aria-label="Filtres">
          <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-4 text-sm">
            <div>
              <p className="mb-2 font-medium text-slate-900">Catégorie</p>
              <ul className="space-y-1">
                <li>
                  <button type="button" onClick={() => set('category', null)} className={cx('text-left', !params.get('category') ? 'font-medium text-brand-700' : 'text-slate-600 hover:text-slate-900')}>
                    Toutes
                  </button>
                </li>
                {cats.data?.categories.map((c) => (
                  <li key={c.id}>
                    <button type="button" onClick={() => set('category', c.slug)} className={cx('text-left', params.get('category') === c.slug ? 'font-medium text-brand-700' : 'text-slate-600 hover:text-slate-900')}>
                      {c.name} <span className="text-slate-400">({c.activeListings})</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <Field label="Type">
              {(p) => (
                <Select {...p} value={params.get('kind') ?? ''} onChange={(e) => set('kind', e.target.value || null)}>
                  <option value="">Produits et services</option>
                  <option value="PRODUCT">Produits</option>
                  <option value="SERVICE">Services</option>
                </Select>
              )}
            </Field>
            <Field label="Ville">{(p) => <Input {...p} defaultValue={params.get('city') ?? ''} onBlur={(e) => set('city', e.target.value.trim() || null)} placeholder="Ex. Ouagadougou" />}</Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Prix min (FCFA)">{(p) => <Input {...p} type="number" min={0} defaultValue={params.get('minXof') ?? ''} onBlur={(e) => set('minXof', e.target.value || null)} />}</Field>
              <Field label="Prix max">{(p) => <Input {...p} type="number" min={0} defaultValue={params.get('maxXof') ?? ''} onBlur={(e) => set('maxXof', e.target.value || null)} />}</Field>
            </div>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={params.get('verifiedOnly') === 'true'} onChange={(e) => set('verifiedOnly', e.target.checked ? 'true' : null)} className="size-4 accent-brand-600" />
              Vendeurs vérifiés uniquement
            </label>
          </div>
        </aside>
        <section>
          <div className="mb-4 flex items-center justify-between gap-4 text-sm text-slate-600">
            <span className="whitespace-nowrap">{list.data ? `${list.data.total} annonce${list.data.total > 1 ? 's' : ''}` : ' '}</span>
            <Select value={params.get('sort') ?? 'recent'} onChange={(e) => set('sort', e.target.value)} className="w-48" aria-label="Trier">
              <option value="recent">Plus récentes</option>
              <option value="price_asc">Prix croissant</option>
              <option value="price_desc">Prix décroissant</option>
              {params.get('q') && <option value="relevance">Pertinence</option>}
            </Select>
          </div>
          {list.isLoading ? (
            <Spinner />
          ) : list.isError ? (
            <ErrorState error={list.error} onRetry={() => list.refetch()} />
          ) : list.data!.items.length === 0 ? (
            <EmptyState title="Aucune annonce ne correspond à votre recherche">Essayez d'élargir les filtres ou une autre formulation.</EmptyState>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {list.data!.items.map((l) => (
                  <ListingCard key={l.id} listing={l} />
                ))}
              </div>
              <Pagination page={page} pageSize={list.data!.pageSize} total={list.data!.total} onPage={(p) => set('page', String(p))} />
            </>
          )}
        </section>
      </div>
    </div>
  );
}

interface ListingDetailData extends ListingSummary {
  description: string;
  images: Array<{ id: string; url: string }>;
  moderationReason: string | null;
}

export function ListingDetail() {
  const { id } = useParams();
  const { me } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [img, setImg] = useState(0);
  const [buying, setBuying] = useState(false);
  const [reporting, setReporting] = useState(false);
  const q = useQuery({ queryKey: ['listing', id], queryFn: () => api.get<{ listing: ListingDetailData }>(`/api/listings/${id}`) });
  const order = useMutation({
    mutationFn: (body: { listingId: string; quantity: number; shippingAddress?: string; buyerNote?: string }) => api.post<{ order: { id: string } }>('/api/orders', body),
    onSuccess: (r) => {
      toast('success', 'Commande créée. Étape suivante : le paiement en séquestre.');
      navigate(`/app/orders/${r.order.id}`);
    }
  });
  const report = useMutation({
    mutationFn: (body: { reason: string; details: string }) => api.post('/api/reports', { targetType: 'LISTING', listingId: id, ...body }),
    onSuccess: () => {
      setReporting(false);
      toast('success', 'Signalement transmis à la modération. Merci.');
    }
  });
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <div className="mx-auto max-w-3xl px-4"><ErrorState error={q.error} onRetry={() => q.refetch()} /></div>;
  const l = q.data!.listing;
  const own = me?.user.id === l.seller.id;
  const images = l.images.length ? l.images : [];
  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <nav className="mb-4 text-sm text-slate-500">
        <Link to="/marketplace" className="hover:text-slate-900">Marketplace</Link> / <Link to={`/marketplace?category=${l.categorySlug}`} className="hover:text-slate-900">{l.categoryName}</Link>
      </nav>
      {l.status !== 'ACTIVE' && (
        <Alert tone="warning" className="mb-4" title={`Annonce non publiée (${l.status})`}>
          {l.moderationReason ? `Motif de modération : ${l.moderationReason}` : 'Seul le vendeur peut voir cette annonce.'}
        </Alert>
      )}
      <div className="grid gap-8 lg:grid-cols-[1fr_380px]">
        <div>
          <div className="aspect-[4/3] overflow-hidden rounded-xl bg-slate-100">
            {images[img] ? <img src={images[img]!.url} alt={l.title} className="size-full object-contain" /> : <div className="flex size-full items-center justify-center text-slate-400">Aucune photo</div>}
          </div>
          {images.length > 1 && (
            <div className="mt-3 flex gap-2 overflow-x-auto">
              {images.map((im, i) => (
                <button key={im.id} type="button" onClick={() => setImg(i)} className={`size-16 shrink-0 overflow-hidden rounded-lg ring-2 ${i === img ? 'ring-brand-600' : 'ring-transparent'}`} aria-label={`Photo ${i + 1}`}>
                  <img src={im.url} alt="" className="size-full object-cover" />
                </button>
              ))}
            </div>
          )}
          <h2 className="mt-8 text-lg font-semibold">Description</h2>
          <p className="mt-2 whitespace-pre-line text-slate-700">{l.description}</p>
        </div>
        <aside className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            {l.isDemo && <Badge tone="warning">Donnée de démonstration</Badge>}
            <h1 className="mt-1 text-2xl font-bold">{l.title}</h1>
            <p className="mt-3 text-3xl font-extrabold">{formatXof(l.priceXof)}</p>
            <p className="text-sm text-slate-500">≈ {formatUsdCents(l.priceUsdCents)} en stablecoin (hors frais acheteur)</p>
            <p className="mt-3 flex items-center gap-1 text-sm text-slate-600">
              <MapPin className="size-4" aria-hidden /> {l.city}
              <span className="mx-2">·</span>
              {l.kind === 'SERVICE' ? 'Service' : l.quantity > 0 ? `${l.quantity} en stock` : 'Rupture de stock'}
            </p>
            <div className="mt-5">
              {own ? (
                <Link to={`/app/listings/${l.id}`} className="inline-flex h-11 w-full items-center justify-center rounded-lg bg-slate-900 font-medium text-white hover:bg-slate-800">
                  Gérer mon annonce
                </Link>
              ) : !me ? (
                <Link to={`/login?next=/listings/${l.id}`} className="inline-flex h-11 w-full items-center justify-center rounded-lg bg-brand-600 font-medium text-white hover:bg-brand-700">
                  Se connecter pour commander
                </Link>
              ) : (
                <Button size="lg" className="w-full" disabled={l.status !== 'ACTIVE' || l.quantity < 1} onClick={() => setBuying(true)}>
                  Commander avec paiement sécurisé
                </Button>
              )}
            </div>
            <p className="mt-3 flex gap-2 text-xs text-slate-500">
              <ShieldCheck className="size-4 shrink-0 text-brand-600" aria-hidden /> Paiement conservé dans un contrat de séquestre jusqu'à votre confirmation de réception.
            </p>
          </div>
          <Link to={`/sellers/${l.seller.id}`} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 hover:border-brand-300">
            <span className="flex size-10 items-center justify-center rounded-full bg-brand-50 font-semibold text-brand-700">{l.seller.displayName.slice(0, 1)}</span>
            <span className="flex-1">
              <span className="flex items-center gap-1 font-medium">
                {l.seller.displayName} {l.seller.kycVerified && <BadgeCheck className="size-4 text-brand-600" aria-label="Identité vérifiée" />}
              </span>
              <span className="text-xs text-slate-500">{l.seller.kycVerified ? 'Identité vérifiée par KOLIS' : 'Identité non vérifiée'}</span>
            </span>
          </Link>
          {me && !own && (
            <button type="button" onClick={() => setReporting(true)} className="flex items-center gap-1 text-xs text-slate-500 hover:text-red-600">
              <Flag className="size-3" aria-hidden /> Signaler cette annonce
            </button>
          )}
        </aside>
      </div>
      <OrderModal open={buying} onClose={() => setBuying(false)} listing={l} kycOk={isKycApproved(me?.user)} pending={order.isPending} error={order.error} onSubmit={(b) => order.mutate({ listingId: l.id, ...b })} />
      <ReportModal open={reporting} onClose={() => setReporting(false)} pending={report.isPending} error={report.error} onSubmit={(b) => report.mutate(b)} />
    </div>
  );
}

function OrderModal({ open, onClose, listing, onSubmit, pending, error, kycOk }: { open: boolean; onClose: () => void; listing: ListingDetailData; onSubmit: (b: { quantity: number; shippingAddress?: string; buyerNote?: string }) => void; pending: boolean; error: unknown; kycOk: boolean }) {
  const [quantity, setQuantity] = useState(1);
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Passer commande"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Annuler</Button>
          <Button loading={pending} disabled={!kycOk} onClick={() => onSubmit({ quantity, shippingAddress: address.trim() || undefined, buyerNote: note.trim() || undefined })}>
            Créer la commande
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {!kycOk && (
          <Alert tone="warning" title="Vérification d'identité requise">
            Pour commander, votre identité doit être vérifiée. <Link to="/app/kyc" className="font-medium underline">Lancer la vérification</Link>
          </Alert>
        )}
        <p className="text-sm text-slate-600">
          {listing.title} — {formatXof(listing.priceXof)} l'unité. Les frais de service et le montant exact en stablecoin seront affichés à l'étape de paiement, avant toute signature.
        </p>
        {listing.kind === 'PRODUCT' && (
          <Field label="Quantité">{(p) => <Input {...p} type="number" min={1} max={listing.quantity} value={quantity} onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))} />}</Field>
        )}
        <Field label={listing.kind === 'SERVICE' ? 'Lieu de la prestation' : 'Adresse de livraison'} hint="Quartier, ville, repère.">
          {(p) => <Textarea {...p} rows={2} value={address} onChange={(e) => setAddress(e.target.value)} />}
        </Field>
        <Field label="Note au vendeur (facultatif)">{(p) => <Textarea {...p} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
        {error ? <Alert tone="danger">{errorMessage(error)}</Alert> : null}
      </div>
    </Modal>
  );
}

const REPORT_REASONS = { FRAUD: 'Fraude ou arnaque', PROHIBITED: 'Produit interdit', MISLEADING: 'Annonce trompeuse', OFFENSIVE: 'Contenu choquant', SPAM: 'Spam', OTHER: 'Autre' };

export function ReportModal({ open, onClose, onSubmit, pending, error }: { open: boolean; onClose: () => void; onSubmit: (b: { reason: string; details: string }) => void; pending: boolean; error: unknown }) {
  const [reason, setReason] = useState('MISLEADING');
  const [details, setDetails] = useState('');
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Signaler"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Annuler</Button>
          <Button variant="danger" loading={pending} onClick={() => onSubmit({ reason, details })}>
            Envoyer le signalement
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Motif">
          {(p) => (
            <Select {...p} value={reason} onChange={(e) => setReason(e.target.value)}>
              {Object.entries(REPORT_REASONS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Précisions">{(p) => <Textarea {...p} rows={3} maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} />}</Field>
        {error ? <Alert tone="danger">{errorMessage(error)}</Alert> : null}
      </div>
    </Modal>
  );
}

export function SellerProfile() {
  const { id } = useParams();
  const s = useQuery({ queryKey: ['seller', id], queryFn: () => api.get<{ seller: { id: string; displayName: string; bio: string | null; city: string | null; kycVerified: boolean; memberSince: string; completedSales: number; disputes: number; activeListings: number } }>(`/api/sellers/${id}`) });
  const listings = useQuery({ queryKey: ['listings', { sellerId: id }], queryFn: () => api.get<{ items: ListingSummary[] }>('/api/listings', { sellerId: id, pageSize: 48 }) });
  if (s.isLoading) return <Spinner />;
  if (s.isError) return <div className="mx-auto max-w-3xl px-4"><ErrorState error={s.error} /></div>;
  const v = s.data!.seller;
  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-white p-6">
        <span className="flex size-16 items-center justify-center rounded-full bg-brand-50 text-2xl font-bold text-brand-700">{v.displayName.slice(0, 1)}</span>
        <div className="flex-1">
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            {v.displayName} {v.kycVerified && <BadgeCheck className="size-5 text-brand-600" aria-label="Identité vérifiée" />}
          </h1>
          <p className="text-sm text-slate-600">
            {v.city ?? 'Ville non renseignée'} · membre depuis {formatDate(v.memberSince)}
          </p>
          {v.bio && <p className="mt-2 text-sm text-slate-700">{v.bio}</p>}
        </div>
        <dl className="grid grid-cols-3 gap-6 text-center">
          <div><dt className="text-xs text-slate-500">Ventes terminées</dt><dd className="text-xl font-semibold">{v.completedSales}</dd></div>
          <div><dt className="text-xs text-slate-500">Annonces</dt><dd className="text-xl font-semibold">{v.activeListings}</dd></div>
          <div><dt className="text-xs text-slate-500">Litiges</dt><dd className="text-xl font-semibold">{v.disputes}</dd></div>
        </dl>
      </div>
      <h2 className="mt-8 mb-4 text-lg font-semibold">Annonces du vendeur</h2>
      {listings.data?.items.length ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{listings.data.items.map((l) => <ListingCard key={l.id} listing={l} />)}</div>
      ) : (
        <EmptyState title="Aucune annonce active" icon={<Store className="size-8" />} />
      )}
    </div>
  );
}
