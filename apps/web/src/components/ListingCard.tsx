import { Link } from 'react-router';
import { BadgeCheck, ImageOff, MapPin } from 'lucide-react';
import { formatUsdCents, formatXof } from '@kolis/ui';

export interface ListingSummary {
  id: string;
  title: string;
  kind: 'PRODUCT' | 'SERVICE';
  priceXof: number;
  priceUsdCents: number;
  city: string;
  categoryName: string;
  categorySlug: string;
  status: string;
  quantity: number;
  availability: string;
  coverImage: string | null;
  seller: { id: string; displayName: string; kycVerified: boolean; city: string | null };
  createdAt: string;
  isDemo: boolean;
}

export function ListingCard({ listing: l }: { listing: ListingSummary }) {
  return (
    <Link to={`/listings/${l.id}`} className="group flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
      <div className="relative aspect-[4/3] bg-slate-100">
        {l.coverImage ? (
          <img src={l.coverImage} alt="" loading="lazy" className="size-full object-cover" />
        ) : (
          <div className="flex size-full items-center justify-center text-slate-400">
            <ImageOff className="size-8" aria-hidden />
          </div>
        )}
        {l.isDemo && <span className="absolute top-2 left-2 rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-amber-950">DÉMO</span>}
        <span className="absolute top-2 right-2 rounded bg-white/90 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">{l.kind === 'SERVICE' ? 'Service' : l.categoryName}</span>
      </div>
      <div className="flex flex-1 flex-col p-4">
        <h3 className="line-clamp-2 font-medium text-slate-900 group-hover:text-brand-700">{l.title}</h3>
        <p className="mt-2 text-lg font-bold text-slate-900">{formatXof(l.priceXof)}</p>
        <p className="text-xs text-slate-500">≈ {formatUsdCents(l.priceUsdCents)} en stablecoin</p>
        <div className="mt-auto flex items-center justify-between pt-3 text-xs text-slate-500">
          <span className="flex items-center gap-1">
            <MapPin className="size-3" aria-hidden /> {l.city}
          </span>
          <span className="flex items-center gap-1 truncate">
            {l.seller.kycVerified && <BadgeCheck className="size-3.5 text-brand-600" aria-label="Vendeur vérifié" />}
            {l.seller.displayName}
          </span>
        </div>
      </div>
    </Link>
  );
}
