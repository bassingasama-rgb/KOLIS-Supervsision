import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Eye, ImagePlus, Plus, Send, Store, Trash2 } from 'lucide-react';
import { LISTING_STATUS_LABEL, MAIN_CITIES, UEMOA_COUNTRIES } from '@kolis/shared';
import {
  Alert,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageHeader,
  Pagination,
  Select,
  Spinner,
  StatusBadge,
  Textarea,
  errorMessage,
  fileToBase64,
  formatDate,
  formatXof,
  useToast
} from '@kolis/ui';
import { ApiError } from '@kolis/ui';
import { api } from '../lib/api.ts';
import { isKycApproved, useAuth } from '../lib/auth.tsx';
import { useCategories } from './Marketplace.tsx';

interface MyListing {
  id: string;
  title: string;
  kind: 'PRODUCT' | 'SERVICE';
  priceXof: number;
  status: string;
  quantity: number;
  availability: string;
  city: string;
  countryCode: string;
  categoryId: string;
  categoryName: string;
  coverImage: string | null;
  moderationReason: string | null;
  updatedAt: string;
  description?: string;
  images?: Array<{ id: string; url: string }>;
}

export function MyListingsPage() {
  const me = useAuth().me?.user;
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['my-listings', status, page], queryFn: () => api.get<{ items: MyListing[]; total: number; pageSize: number }>('/api/my/listings', { status: status || undefined, page }) });
  return (
    <>
      <PageHeader
        title="Mes annonces"
        subtitle="Produits et services que vous proposez sur la marketplace."
        actions={
          <Link to="/app/listings/new">
            <Button>
              <Plus className="size-4" aria-hidden /> Nouvelle annonce
            </Button>
          </Link>
        }
      />
      {!isKycApproved(me) && (
        <Alert tone="info" className="mb-4">
          Vous pouvez préparer des brouillons dès maintenant. La publication nécessite une identité vérifiée : <Link to="/app/kyc" className="underline">vérifier mon identité</Link>.
        </Alert>
      )}
      <Select value={status} onChange={(e) => (setStatus(e.target.value), setPage(1))} className="mb-4 w-48" aria-label="Filtrer par statut">
        <option value="">Toutes</option>
        {Object.entries(LISTING_STATUS_LABEL).map(([k, v]) => (
          <option key={k} value={k}>{v}</option>
        ))}
      </Select>
      {q.isLoading ? (
        <Spinner />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data!.items.length === 0 ? (
        <EmptyState icon={<Store className="size-8" />} title="Aucune annonce" action={<Link to="/app/listings/new"><Button>Créer une annonce</Button></Link>}>
          Publiez votre premier produit ou service : le paiement de vos clients sera sécurisé par le séquestre.
        </EmptyState>
      ) : (
        <>
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Annonce</th>
                  <th className="px-4 py-3">Prix</th>
                  <th className="hidden px-4 py-3 sm:table-cell">Stock</th>
                  <th className="px-4 py-3">Statut</th>
                  <th className="hidden px-4 py-3 md:table-cell">Mise à jour</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {q.data!.items.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <Link to={`/app/listings/${l.id}`} className="flex items-center gap-3 font-medium text-slate-900 hover:text-brand-700">
                        {l.coverImage ? <img src={l.coverImage} alt="" className="size-10 rounded object-cover" /> : <span className="size-10 rounded bg-slate-100" />}
                        <span>
                          {l.title}
                          <span className="block text-xs font-normal text-slate-500">{l.categoryName}</span>
                        </span>
                      </Link>
                      {l.status === 'SUSPENDED' && l.moderationReason && <p className="mt-1 text-xs text-red-700">Modération : {l.moderationReason}</p>}
                    </td>
                    <td className="tabular px-4 py-3">{formatXof(l.priceXof)}</td>
                    <td className="hidden px-4 py-3 sm:table-cell">{l.kind === 'SERVICE' ? '—' : l.quantity}</td>
                    <td className="px-4 py-3"><StatusBadge status={l.status} labels={LISTING_STATUS_LABEL} /></td>
                    <td className="hidden px-4 py-3 text-slate-500 md:table-cell">{formatDate(l.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={page} pageSize={q.data!.pageSize} total={q.data!.total} onPage={setPage} />
        </>
      )}
    </>
  );
}

interface FormState {
  title: string;
  description: string;
  kind: 'PRODUCT' | 'SERVICE';
  categoryId: string;
  priceXof: string;
  quantity: string;
  availability: string;
  city: string;
  countryCode: string;
}

const EMPTY: FormState = { title: '', description: '', kind: 'PRODUCT', categoryId: '', priceXof: '', quantity: '1', availability: 'IN_STOCK', city: 'Ouagadougou', countryCode: 'BF' };

export function ListingEditorPage() {
  const { id } = useParams();
  const isNew = !id || id === 'new';
  const q = useQuery({ queryKey: ['my-listing', id], enabled: !isNew, queryFn: () => api.get<{ listing: MyListing }>(`/api/my/listings/${id}`).then((r) => r.listing) });
  if (!isNew && q.isLoading) return <Spinner />;
  if (!isNew && q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return <ListingEditor key={id} listing={isNew ? null : q.data!} />;
}

function ListingEditor({ listing }: { listing: MyListing | null }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const me = useAuth().me?.user;
  const cats = useCategories();
  const [f, setF] = useState<FormState>(
    listing
      ? { title: listing.title, description: listing.description ?? '', kind: listing.kind, categoryId: listing.categoryId, priceXof: String(listing.priceXof), quantity: String(listing.quantity), availability: listing.availability, city: listing.city, countryCode: listing.countryCode }
      : EMPTY
  );
  const set = (k: keyof FormState) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const body = () => ({ ...f, priceXof: Number(f.priceXof), quantity: Number(f.quantity) });
  const fieldErrors = (e: unknown) => (e instanceof ApiError ? e.fields ?? {} : {});

  const save = useMutation({
    mutationFn: (publish: boolean) =>
      listing ? api.patch<{ listing: MyListing }>(`/api/my/listings/${listing.id}`, body()) : api.post<{ listing: MyListing }>('/api/my/listings', { ...body(), publish }),
    onSuccess: (r) => {
      toast('success', listing ? 'Annonce enregistrée.' : r.listing.status === 'ACTIVE' ? 'Annonce publiée.' : 'Brouillon enregistré.');
      void qc.invalidateQueries({ queryKey: ['my-listings'] });
      void qc.invalidateQueries({ queryKey: ['my-listing', r.listing.id] });
      if (!listing) nav(`/app/listings/${r.listing.id}`, { replace: true });
    }
  });
  const status = useMutation({
    mutationFn: (s: 'ACTIVE' | 'ARCHIVED' | 'DRAFT') => api.post(`/api/my/listings/${listing!.id}/status`, { status: s }),
    onSuccess: () => {
      toast('success', 'Statut mis à jour.');
      void qc.invalidateQueries({ queryKey: ['my-listing', listing!.id] });
      void qc.invalidateQueries({ queryKey: ['my-listings'] });
    }
  });
  const errs = fieldErrors(save.error) as Record<string, string>;
  const suspended = listing?.status === 'SUSPENDED';

  return (
    <>
      <PageHeader
        title={listing ? listing.title : 'Nouvelle annonce'}
        subtitle={listing ? <StatusBadge status={listing.status} labels={LISTING_STATUS_LABEL} /> : 'Décrivez précisément votre offre : une annonce claire limite les litiges.'}
        actions={
          listing?.status === 'ACTIVE' ? (
            <Link to={`/listings/${listing.id}`}>
              <Button variant="outline">
                <Eye className="size-4" aria-hidden /> Voir en ligne
              </Button>
            </Link>
          ) : undefined
        }
      />
      {suspended && <Alert tone="danger" className="mb-4" title="Annonce suspendue par la modération">{listing?.moderationReason}</Alert>}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate(false);
            }}
          >
            <Field label="Titre" required error={errs.title}>{(p) => <Input {...p} value={f.title} onChange={set('title')} maxLength={120} disabled={suspended} />}</Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Type" required>
                {(p) => (
                  <Select {...p} value={f.kind} onChange={set('kind')} disabled={suspended}>
                    <option value="PRODUCT">Produit</option>
                    <option value="SERVICE">Service</option>
                  </Select>
                )}
              </Field>
              <Field label="Catégorie" required error={errs.categoryId}>
                {(p) => (
                  <Select {...p} value={f.categoryId} onChange={set('categoryId')} disabled={suspended}>
                    <option value="">Choisir…</option>
                    {cats.data?.categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
            <Field label="Description" required error={errs.description} hint="20 caractères minimum : état, caractéristiques, conditions de livraison ou de prestation.">
              {(p) => <Textarea {...p} rows={7} value={f.description} onChange={set('description')} maxLength={5000} disabled={suspended} />}
            </Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Prix (FCFA)" required error={errs.priceXof}>{(p) => <Input {...p} type="number" min={1} step={1} value={f.priceXof} onChange={set('priceXof')} disabled={suspended} />}</Field>
              <Field label="Quantité" error={errs.quantity}>{(p) => <Input {...p} type="number" min={0} step={1} value={f.quantity} onChange={set('quantity')} disabled={suspended} />}</Field>
              <Field label="Disponibilité">
                {(p) => (
                  <Select {...p} value={f.availability} onChange={set('availability')} disabled={suspended}>
                    <option value="IN_STOCK">En stock</option>
                    <option value="ON_ORDER">Sur commande</option>
                    <option value="UNAVAILABLE">Indisponible</option>
                  </Select>
                )}
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Ville" required error={errs.city}>
                {(p) => (
                  <>
                    <Input {...p} list="kolis-cities" value={f.city} onChange={set('city')} maxLength={80} disabled={suspended} />
                    <datalist id="kolis-cities">
                      {MAIN_CITIES.map((c) => (
                        <option key={c} value={c} />
                      ))}
                    </datalist>
                  </>
                )}
              </Field>
              <Field label="Pays">
                {(p) => (
                  <Select {...p} value={f.countryCode} onChange={set('countryCode')} disabled={suspended}>
                    {UEMOA_COUNTRIES.map((c) => (
                      <option key={c.code} value={c.code}>{c.name}</option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
            {save.error && !Object.keys(errs).length ? <Alert tone="danger">{errorMessage(save.error)}</Alert> : null}
            {!suspended && (
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant={listing ? 'primary' : 'outline'} loading={save.isPending && save.variables === false}>
                  {listing ? 'Enregistrer' : 'Enregistrer comme brouillon'}
                </Button>
                {!listing && (
                  <Button type="button" disabled={!isKycApproved(me)} loading={save.isPending && save.variables === true} onClick={() => save.mutate(true)} title={isKycApproved(me) ? undefined : 'Identité vérifiée requise'}>
                    <Send className="size-4" aria-hidden /> Publier
                  </Button>
                )}
              </div>
            )}
          </form>
        </Card>
        {listing && (
          <div className="space-y-6">
            {!suspended && (
              <Card title="Publication">
                <div className="flex flex-col gap-2">
                  {listing.status !== 'ACTIVE' && (
                    <Button onClick={() => status.mutate('ACTIVE')} loading={status.isPending && status.variables === 'ACTIVE'} disabled={!isKycApproved(me)}>
                      <Send className="size-4" aria-hidden /> Publier
                    </Button>
                  )}
                  {listing.status === 'ACTIVE' && (
                    <Button variant="outline" onClick={() => status.mutate('DRAFT')} loading={status.isPending && status.variables === 'DRAFT'}>
                      Repasser en brouillon
                    </Button>
                  )}
                  {listing.status !== 'ARCHIVED' && (
                    <Button variant="ghost" onClick={() => status.mutate('ARCHIVED')} loading={status.isPending && status.variables === 'ARCHIVED'}>
                      <Archive className="size-4" aria-hidden /> Archiver
                    </Button>
                  )}
                </div>
                {!isKycApproved(me) && listing.status !== 'ACTIVE' && (
                  <p className="mt-3 text-xs text-slate-500">
                    La publication nécessite une identité vérifiée. <Link to="/app/kyc" className="underline">Vérifier mon identité</Link>
                  </p>
                )}
                {status.error ? <Alert tone="danger" className="mt-3">{errorMessage(status.error)}</Alert> : null}
              </Card>
            )}
            <ImagesCard listing={listing} disabled={suspended} />
          </div>
        )}
      </div>
    </>
  );
}

function ImagesCard({ listing, disabled }: { listing: MyListing; disabled: boolean }) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ['my-listing', listing.id] });
  const add = useMutation({ mutationFn: async (file: File) => api.post(`/api/my/listings/${listing.id}/images`, { image: await fileToBase64(file) }), onSuccess: refresh });
  const del = useMutation({ mutationFn: (imageId: string) => api.del(`/api/my/listings/${listing.id}/images/${imageId}`), onSuccess: refresh });
  return (
    <Card title="Photos">
      <div className="grid grid-cols-3 gap-2">
        {listing.images?.map((img) => (
          <div key={img.id} className="group relative">
            <img src={img.url} alt="" className="aspect-square w-full rounded-lg object-cover" />
            {!disabled && (
              <button type="button" onClick={() => del.mutate(img.id)} className="absolute right-1 top-1 rounded bg-white/90 p-1 text-red-600 opacity-0 shadow group-hover:opacity-100 focus:opacity-100" aria-label="Supprimer la photo">
                <Trash2 className="size-4" />
              </button>
            )}
          </div>
        ))}
        {!disabled && (
          <label className="flex aspect-square cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 text-xs text-slate-500 hover:border-brand-400 hover:text-brand-700">
            {add.isPending ? <Spinner label="Envoi…" /> : <><ImagePlus className="size-6" aria-hidden /> Ajouter</>}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) add.mutate(file);
                e.target.value = '';
              }}
            />
          </label>
        )}
      </div>
      <p className="mt-2 text-xs text-slate-500">JPEG, PNG ou WebP, 4 Mo maximum. La première photo sert de couverture.</p>
      {add.error || del.error ? <Alert tone="danger" className="mt-2">{errorMessage(add.error ?? del.error)}</Alert> : null}
    </Card>
  );
}
