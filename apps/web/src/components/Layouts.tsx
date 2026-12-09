import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Bell, Gavel, Home, IdCard, LayoutDashboard, LogOut, Menu, Package, Settings, ShoppingBag, Store, Wallet, X } from 'lucide-react';
import { KolisMark, TestnetBanner, cx } from '@kolis/ui';
import { useAuth } from '../lib/auth.tsx';
import { api } from '../lib/api.ts';

function Brand() {
  return (
    <Link to="/" className="flex items-center gap-2">
      <KolisMark className="size-9" />
      <span className="font-display text-lg font-bold tracking-tight text-slate-900">
        KOLIS<span className="text-brand-600">-BF</span>
      </span>
    </Link>
  );
}

export function PublicLayout() {
  const { me } = useAuth();
  const [open, setOpen] = useState(false);
  const nav = [
    { to: '/marketplace', label: 'Marketplace' },
    { to: '/comment-ca-marche', label: 'Comment ça marche' },
    { to: '/securite', label: 'Sécurité' }
  ];
  return (
    <div className="flex min-h-screen flex-col">
      <TestnetBanner />
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4">
          <Brand />
          <nav className="hidden items-center gap-6 md:flex" aria-label="Navigation principale">
            {nav.map((n) => (
              <NavLink key={n.to} to={n.to} className={({ isActive }) => cx('text-sm font-medium', isActive ? 'text-brand-700' : 'text-slate-600 hover:text-slate-900')}>
                {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="hidden items-center gap-2 md:flex">
            {me ? (
              <Link to="/app" className="inline-flex h-10 items-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700">
                Mon espace
              </Link>
            ) : (
              <>
                <Link to="/login" className="inline-flex h-10 items-center rounded-lg px-4 text-sm font-medium text-slate-700 hover:bg-slate-100">
                  Connexion
                </Link>
                <Link to="/register" className="inline-flex h-10 items-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700">
                  Créer un compte
                </Link>
              </>
            )}
          </div>
          <button type="button" className="rounded p-2 md:hidden" onClick={() => setOpen(!open)} aria-label="Menu" aria-expanded={open}>
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
        {open && (
          <nav className="border-t border-slate-200 bg-white px-4 py-3 md:hidden" onClick={() => setOpen(false)}>
            {[...nav, ...(me ? [{ to: '/app', label: 'Mon espace' }] : [{ to: '/login', label: 'Connexion' }, { to: '/register', label: 'Créer un compte' }])].map((n) => (
              <Link key={n.to} to={n.to} className="block py-2 text-sm font-medium text-slate-700">
                {n.label}
              </Link>
            ))}
          </nav>
        )}
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
      <Footer />
    </div>
  );
}

function Footer() {
  return (
    <footer className="border-t border-slate-200 bg-white">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 text-sm text-slate-600 md:grid-cols-4">
        <div className="md:col-span-2">
          <Brand />
          <p className="mt-3 max-w-md">
            Marketplace avec paiement en séquestre par smart contract. KOLIS ne détient jamais vos fonds ni vos clés : le contrat applique les règles de libération et de remboursement.
          </p>
        </div>
        <div>
          <p className="font-semibold text-slate-900">Plateforme</p>
          <ul className="mt-2 space-y-1">
            <li><Link to="/marketplace" className="hover:text-slate-900">Marketplace</Link></li>
            <li><Link to="/comment-ca-marche" className="hover:text-slate-900">Comment ça marche</Link></li>
            <li><Link to="/securite" className="hover:text-slate-900">Sécurité et limites</Link></li>
          </ul>
        </div>
        <div>
          <p className="font-semibold text-slate-900">Actifs pris en charge (test)</p>
          <ul className="mt-2 space-y-1">
            <li>USDT BEP20 · BNB Smart Chain</li>
            <li>USDC BEP20 · BNB Smart Chain</li>
            <li>USDT TRC20 · TRON</li>
          </ul>
        </div>
      </div>
      <p className="border-t border-slate-100 py-4 text-center text-xs text-slate-500">
        © {new Date().getFullYear()} KOLIS-BF — Version de test. L'exploitation réelle des paiements est soumise à validation juridique et réglementaire (UEMOA).
      </p>
    </footer>
  );
}

const APP_NAV = [
  { to: '/app', label: 'Tableau de bord', icon: LayoutDashboard, end: true },
  { to: '/app/orders', label: 'Mes commandes', icon: ShoppingBag },
  { to: '/app/listings', label: 'Mes annonces', icon: Store },
  { to: '/app/disputes', label: 'Litiges', icon: Gavel },
  { to: '/app/wallets', label: 'Wallets', icon: Wallet },
  { to: '/app/kyc', label: 'Vérification d\'identité', icon: IdCard },
  { to: '/app/notifications', label: 'Notifications', icon: Bell },
  { to: '/app/settings', label: 'Paramètres', icon: Settings }
];

export function AppLayout() {
  const { me, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const unread = useQuery({ queryKey: ['notifications', 'count'], queryFn: () => api.get<{ unread: number }>('/api/notifications', { pageSize: 1 }), refetchInterval: 30_000 });
  const unreadCount = (unread.data as any)?.unread ?? me?.unreadNotifications ?? 0;
  const sidebar = (
    <nav className="flex flex-col gap-1" aria-label="Espace personnel" onClick={() => setOpen(false)}>
      {APP_NAV.map((n) => (
        <NavLink
          key={n.to}
          to={n.to}
          end={n.end}
          className={({ isActive }) => cx('flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium', isActive ? 'bg-brand-50 text-brand-800' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900')}
        >
          <n.icon className="size-4" aria-hidden />
          <span className="flex-1">{n.label}</span>
          {n.to === '/app/notifications' && unreadCount > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-xs text-white">{unreadCount}</span>}
        </NavLink>
      ))}
      <Link to="/marketplace" className="mt-2 flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
        <Home className="size-4" aria-hidden /> Marketplace
      </Link>
      <button
        type="button"
        onClick={async () => {
          await logout();
          navigate('/');
        }}
        className="flex items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-600 hover:bg-slate-100"
      >
        <LogOut className="size-4" aria-hidden /> Déconnexion
      </button>
    </nav>
  );
  return (
    <div className="flex min-h-screen flex-col">
      <TestnetBanner />
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white px-4 lg:hidden">
        <Brand />
        <button type="button" className="rounded p-2" onClick={() => setOpen(!open)} aria-label="Menu" aria-expanded={open}>
          {open ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </header>
      {open && <div className="border-b border-slate-200 bg-white p-3 lg:hidden">{sidebar}</div>}
      <div className="mx-auto flex w-full max-w-7xl flex-1 gap-8 px-4 py-6">
        <aside className="hidden w-60 shrink-0 lg:block">
          <div className="sticky top-6 space-y-6">
            <Brand />
            <div className="rounded-lg bg-slate-100 px-3 py-2 text-sm">
              <p className="font-medium text-slate-900">{me?.profile?.displayName ?? me?.user.firstName}</p>
              <p className="truncate text-xs text-slate-500">{me?.user.email}</p>
            </div>
            {sidebar}
          </div>
        </aside>
        <main className="min-w-0 flex-1">
          {me && me.user.accountStatus !== 'ACTIVE' && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">
              Votre compte est {me.user.accountStatus === 'RESTRICTED' ? 'restreint : les achats et ventes sont temporairement bloqués' : 'suspendu'}.
              {me.user.statusReason && <> Motif : {me.user.statusReason}</>}
            </div>
          )}
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export { Package };
