import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, Bell, Crown, FileSearch, Gavel, IdCard, LayoutDashboard, LogOut, Menu, ScrollText, Server, Settings2, ShieldCheck, Store, UserCog, Users, Wallet, X } from 'lucide-react';
import type { PermissionKey } from '@kolis/shared';
import { Badge, KolisMark, TestnetBanner, cx } from '@kolis/ui';
import { api } from '../lib/api.ts';
import { useAdmin } from '../lib/auth.tsx';

export interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  perm?: PermissionKey | PermissionKey[];
  end?: boolean;
}

export const MAIN_NAV: NavItem[] = [
  { to: '/', label: 'Tableau de bord', icon: LayoutDashboard, perm: 'dashboard.view', end: true },
  { to: '/kyc', label: 'Vérifications KYC', icon: IdCard, perm: 'kyc.view' },
  { to: '/users', label: 'Utilisateurs', icon: Users, perm: ['users.view', 'support.view'] },
  { to: '/transactions', label: 'Transactions & séquestres', icon: Wallet, perm: ['transactions.view', 'support.view'] },
  { to: '/disputes', label: 'Litiges & arbitrage', icon: Gavel, perm: 'disputes.view' },
  { to: '/moderation', label: 'Modération', icon: Store, perm: 'marketplace.moderate' },
  { to: '/reports', label: 'Signalements', icon: FileSearch, perm: 'reports.manage' },
  { to: '/stats', label: 'Statistiques', icon: BarChart3, perm: 'stats.view' },
  { to: '/audit', label: 'Journal d\'audit', icon: ScrollText, perm: 'audit.view' }
];

const OWNER: NavItem[] = [
  { to: '/owner/team', label: 'Administrateurs', icon: UserCog },
  { to: '/owner/roles', label: 'Rôles & permissions', icon: ShieldCheck },
  { to: '/owner/settings', label: 'Paramètres', icon: Settings2 },
  { to: '/owner/system', label: 'Supervision technique', icon: Server }
];

function NavList({ items, onNavigate }: { items: NavItem[]; onNavigate: () => void }) {
  return (
    <ul className="space-y-0.5">
      {items.map((i) => (
        <li key={i.to}>
          <NavLink
            to={i.to}
            end={i.end}
            onClick={onNavigate}
            className={({ isActive }) => cx('flex items-center gap-3 rounded-md px-3 py-2 text-sm', isActive ? 'bg-slate-800 text-white' : 'text-slate-300 hover:bg-slate-800/60 hover:text-white')}
          >
            <i.icon className="size-4 shrink-0" />
            {i.label}
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

export function AdminLayout() {
  const { me, can, logout } = useAdmin();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const notif = useQuery({ queryKey: ['admin-notifications', 'count'], queryFn: () => api.get<{ unread: number }>('/admin-api/notifications', { pageSize: 1 }), refetchInterval: 60_000 });
  const admin = me!.admin;
  const items = MAIN_NAV.filter((i) => !i.perm || can(i.perm));
  const close = () => setOpen(false);
  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 px-4 py-5">
        <KolisMark admin className="size-9" />
        <div>
          <p className="font-display text-sm font-semibold text-white">KOLIS Supervision</p>
          <p className="text-xs text-slate-400">Administration privée</p>
        </div>
      </div>
      <nav className="flex-1 space-y-6 overflow-y-auto px-3 pb-4" aria-label="Navigation principale">
        <NavList items={items} onNavigate={close} />
        {admin.isOwner && (
          <div>
            <p className="mb-2 flex items-center gap-2 px-3 text-xs font-semibold uppercase tracking-wider text-amber-300">
              <Crown className="size-3.5" aria-hidden /> Espace propriétaire
            </p>
            <NavList items={OWNER} onNavigate={close} />
          </div>
        )}
      </nav>
      <div className="border-t border-slate-800 p-3">
        <NavLink to="/notifications" onClick={close} className="flex items-center justify-between rounded-md px-3 py-2 text-sm text-slate-300 hover:bg-slate-800/60 hover:text-white">
          <span className="flex items-center gap-3"><Bell className="size-4" /> Notifications</span>
          {!!notif.data?.unread && <Badge tone="warning">{notif.data.unread}</Badge>}
        </NavLink>
        <NavLink to="/account" onClick={close} className="mt-1 block rounded-md px-3 py-2 hover:bg-slate-800/60">
          <p className="truncate text-sm font-medium text-white">{admin.fullName}</p>
          <p className="truncate text-xs text-slate-400">{admin.isOwner ? 'Propriétaire (Super Admin)' : 'Administrateur'} · {admin.email}</p>
        </NavLink>
        <button
          type="button"
          onClick={async () => {
            await logout();
            nav('/login', { replace: true });
          }}
          className="mt-1 flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm text-slate-300 hover:bg-slate-800/60 hover:text-white"
        >
          <LogOut className="size-4" /> Déconnexion
        </button>
      </div>
    </div>
  );
  return (
    <div className="min-h-screen bg-slate-100 lg:flex lg:h-screen lg:flex-col">
      <TestnetBanner />
      <div className="flex lg:min-h-0 lg:flex-1">
        <aside className="hidden w-64 shrink-0 bg-slate-900 lg:block">{sidebar}</aside>
        {open && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <button type="button" className="absolute inset-0 bg-slate-900/50" onClick={close} aria-label="Fermer le menu" />
            <aside className="relative h-full w-72 bg-slate-900">{sidebar}</aside>
          </div>
        )}
        <div className="min-w-0 flex-1 lg:overflow-y-auto">
          <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 lg:hidden">
            <span className="flex items-center gap-2 font-display text-sm font-semibold">
              <KolisMark admin className="size-7" /> KOLIS Supervision
            </span>
            <button type="button" onClick={() => setOpen(!open)} aria-label="Menu" className="rounded p-2 hover:bg-slate-100">
              {open ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>
          </header>
          <main className="mx-auto max-w-7xl px-4 py-6 lg:px-8">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
}
