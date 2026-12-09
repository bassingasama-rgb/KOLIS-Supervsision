import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, BadgeCheck, FileLock2, Gavel, PackageCheck, ShieldCheck, Truck, Wallet } from 'lucide-react';
import { KolisMark } from '@kolis/ui';
import { api } from '../lib/api.ts';
import { ListingCard, type ListingSummary } from '../components/ListingCard.tsx';

export const ESCROW_STEPS = [
  { icon: PackageCheck, title: 'Commande', text: 'Vous choisissez une annonce d\'un vendeur dont l\'identité a été vérifiée et passez commande.' },
  { icon: Wallet, title: 'Paiement en séquestre', text: 'Depuis VOTRE wallet, vous signez le dépôt : les fonds vont directement dans le smart contract, pas chez KOLIS.' },
  { icon: Truck, title: 'Expédition et suivi', text: 'Le vendeur expédie et renseigne le suivi. Vous voyez chaque étape de la livraison.' },
  { icon: BadgeCheck, title: 'Confirmation', text: 'À réception, vous confirmez depuis votre wallet : le contrat libère le paiement vers l\'adresse enregistrée du vendeur.' },
  { icon: Gavel, title: 'En cas de problème', text: 'Vous ouvrez un litige : les fonds restent bloqués dans le même contrat jusqu\'à une décision humaine motivée.' }
];

export function Landing() {
  const latest = useQuery({ queryKey: ['listings', 'latest'], queryFn: () => api.get<{ items: ListingSummary[] }>('/api/listings', { pageSize: 8, sort: 'recent' }) });
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api.get<{ categories: Array<{ id: string; slug: string; name: string; activeListings: number }> }>('/api/categories') });
  return (
    <>
      <section className="relative overflow-hidden bg-brand-gradient text-white">
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-16 md:grid-cols-2 md:py-24">
          <div>
            <p className="mb-4 inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-medium">
              <ShieldCheck className="size-4" aria-hidden /> Paiement protégé par smart contract
            </p>
            <h1 className="font-display text-4xl leading-tight font-extrabold text-white md:text-5xl">Achetez et vendez au Burkina Faso, sans craindre l'arnaque.</h1>
            <p className="mt-5 max-w-xl text-lg text-white/90">
              Votre paiement reste bloqué dans un contrat de séquestre jusqu'à la réception de la commande. KOLIS ne détient jamais vos fonds, ni vos clés.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/marketplace" className="inline-flex h-12 items-center gap-2 rounded-lg bg-white px-6 font-semibold text-brand-800 hover:bg-brand-50">
                Explorer la marketplace <ArrowRight className="size-4" aria-hidden />
              </Link>
              <Link to="/register" className="inline-flex h-12 items-center rounded-lg border border-white/40 px-6 font-semibold text-white hover:bg-white/10">
                Vendre sur KOLIS
              </Link>
            </div>
          </div>
          <div className="hidden justify-center md:flex">
            <div className="relative w-full max-w-sm rounded-2xl bg-white/10 p-6 ring-1 ring-white/20 backdrop-blur">
              <div className="flex items-center gap-3">
                <KolisMark className="size-12" />
                <div>
                  <p className="text-sm text-white/80">Commande KB-2026-…</p>
                  <p className="font-semibold">Fonds sécurisés dans le séquestre</p>
                </div>
              </div>
              <ol className="mt-6 space-y-3 text-sm">
                {['Dépôt signé par l\'acheteur', 'Expédié — suivi renseigné', 'Réception confirmée', 'Libération par le contrat'].map((s, i) => (
                  <li key={s} className="flex items-center gap-3">
                    <span className={i < 2 ? 'flex size-6 items-center justify-center rounded-full bg-white text-xs font-bold text-brand-700' : 'flex size-6 items-center justify-center rounded-full border border-white/50 text-xs'}>{i + 1}</span>
                    <span className={i < 2 ? '' : 'text-white/70'}>{s}</span>
                  </li>
                ))}
              </ol>
              <p className="mt-6 text-xs text-white/70">Illustration du parcours — pas une commande réelle.</p>
            </div>
          </div>
        </div>
      </section>

      <section id="fonctionnement" className="mx-auto max-w-7xl px-4 py-16">
        <h2 className="text-center text-3xl font-bold">Comment fonctionne le séquestre ?</h2>
        <p className="mx-auto mt-3 max-w-2xl text-center text-slate-600">Le principe : ni l'acheteur ni le vendeur ne prend de risque seul. Le contrat garde l'argent et applique des règles connues à l'avance.</p>
        <ol className="mt-10 grid gap-4 md:grid-cols-5">
          {ESCROW_STEPS.map((s, i) => (
            <li key={s.title} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-2">
                <span className="flex size-8 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                  <s.icon className="size-4" aria-hidden />
                </span>
                <span className="text-xs font-semibold text-slate-400">Étape {i + 1}</span>
              </div>
              <h3 className="mt-3 font-semibold">{s.title}</h3>
              <p className="mt-1 text-sm text-slate-600">{s.text}</p>
            </li>
          ))}
        </ol>
        <p className="mt-6 text-center text-sm">
          <Link to="/comment-ca-marche" className="font-medium text-brand-700 hover:underline">
            Tout savoir sur les délais, les frais et les litiges →
          </Link>
        </p>
      </section>

      <section className="bg-white">
        <div className="mx-auto grid max-w-7xl gap-6 px-4 py-16 md:grid-cols-3">
          {[
            { icon: FileLock2, title: 'Non-custodial', text: 'Vous gardez la maîtrise de votre wallet. KOLIS ne demande jamais de phrase de récupération, de clé privée ni d\'approbation illimitée.' },
            { icon: BadgeCheck, title: 'Vendeurs vérifiés', text: 'Publier une annonce exige une vérification d\'identité (CNI, permis ou passeport) examinée par notre équipe.' },
            { icon: Gavel, title: 'Litiges encadrés', text: 'Preuves horodatées et non modifiables, double validation humaine, puis exécution par le contrat. Les fonds ne quittent jamais le séquestre d\'origine.' }
          ].map((f) => (
            <div key={f.title} className="rounded-xl bg-slate-50 p-6">
              <f.icon className="size-6 text-brand-600" aria-hidden />
              <h3 className="mt-3 text-lg font-semibold">{f.title}</h3>
              <p className="mt-2 text-sm text-slate-600">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-16">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold">Dernières annonces</h2>
            <p className="mt-1 text-sm text-slate-600">Annonces publiées par des vendeurs vérifiés.</p>
          </div>
          <Link to="/marketplace" className="text-sm font-medium text-brand-700 hover:underline">
            Voir toute la marketplace →
          </Link>
        </div>
        {cats.data && (
          <div className="mt-6 flex flex-wrap gap-2">
            {cats.data.categories.map((c) => (
              <Link key={c.id} to={`/marketplace?category=${c.slug}`} className="rounded-full border border-slate-200 bg-white px-3 py-1 text-sm text-slate-700 hover:border-brand-300 hover:text-brand-700">
                {c.name}
              </Link>
            ))}
          </div>
        )}
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {latest.data?.items.map((l) => <ListingCard key={l.id} listing={l} />)}
        </div>
        {latest.data && latest.data.items.length === 0 && (
          <p className="mt-6 rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">
            Aucune annonce publiée pour l'instant. <Link to="/register" className="font-medium text-brand-700">Soyez le premier vendeur</Link>.
          </p>
        )}
      </section>

      <section className="bg-slate-900 text-white">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-14 md:grid-cols-[1fr_auto] md:items-center">
          <div>
            <h2 className="text-2xl font-bold text-white">Actifs acceptés</h2>
            <p className="mt-2 max-w-2xl text-sm text-slate-300">
              USDT et USDC sur BNB Smart Chain (BEP20), USDT sur TRON (TRC20). Chaque réseau a son propre contrat de séquestre : vérifiez toujours le réseau avant de signer.
              Pendant la phase actuelle, seuls des réseaux et jetons de TEST sont utilisés.
            </p>
          </div>
          <Link to="/register" className="inline-flex h-12 items-center justify-center rounded-lg bg-brand-500 px-6 font-semibold text-white hover:bg-brand-600">
            Créer mon compte
          </Link>
        </div>
      </section>
    </>
  );
}
