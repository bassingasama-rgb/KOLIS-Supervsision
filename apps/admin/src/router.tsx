import { createBrowserRouter, Link, Navigate, Outlet } from 'react-router';
import { EmptyState } from '@kolis/ui';
import { AdminLayout, MAIN_NAV } from './components/Layout.tsx';
import { RequireAdmin, RequireOwner, useAdmin } from './lib/auth.tsx';
import type { PermissionKey } from '@kolis/shared';
import { ChangePasswordPage, LoginPage } from './pages/Login.tsx';
import { DashboardPage, StatsPage } from './pages/Overview.tsx';
import { KycDetailPage, KycListPage } from './pages/Kyc.tsx';
import { UserDetailPage, UsersPage } from './pages/Users.tsx';
import { TransactionDetailPage, TransactionsPage } from './pages/Transactions.tsx';
import { DisputeDetailPage, DisputesPage } from './pages/Disputes.tsx';
import { ModerationDetailPage, ModerationPage, ReportsPage } from './pages/Moderation.tsx';
import { AuditPage } from './pages/Audit.tsx';
import { RolesPage, SettingsPage, SystemPage, TeamPage } from './pages/Owner.tsx';
import { AccountPage, NotificationsPage } from './pages/Account.tsx';

/** Garde d'ergonomie : le serveur refuse de toute façon (PERMISSION_DENIED) ce qui n'est pas autorisé. */
function Can({ perm }: { perm: PermissionKey | PermissionKey[] }) {
  const { can } = useAdmin();
  if (!can(perm)) return <Forbidden />;
  return <Outlet />;
}

function Forbidden() {
  return <EmptyState title="Accès non autorisé" action={<Link to="/" className="underline">Retour</Link>}>Votre rôle ne donne pas accès à cette section. Les permissions sont attribuées par le propriétaire.</EmptyState>;
}

/** Accueil : tableau de bord, ou première section autorisée pour un rôle restreint. */
function Home() {
  const { can } = useAdmin();
  if (can('dashboard.view')) return <DashboardPage />;
  const first = MAIN_NAV.find((i) => i.perm && can(i.perm));
  if (first) return <Navigate to={first.to} replace />;
  return <EmptyState title="Aucune section attribuée">Votre compte n'a encore aucun rôle. Contactez le propriétaire de la plateforme.</EmptyState>;
}

function NotFound() {
  return <EmptyState title="Page introuvable" action={<Link to="/" className="underline">Retour à l'accueil</Link>} />;
}

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  { path: '/password', element: <ChangePasswordPage /> },
  {
    element: (
      <RequireAdmin>
        <AdminLayout />
      </RequireAdmin>
    ),
    children: [
      { index: true, element: <Home /> },
      { element: <Can perm="stats.view" />, children: [{ path: 'stats', element: <StatsPage /> }] },
      {
        element: <Can perm="kyc.view" />,
        children: [
          { path: 'kyc', element: <KycListPage /> },
          { path: 'kyc/:id', element: <KycDetailPage /> }
        ]
      },
      {
        element: <Can perm={['users.view', 'support.view']} />,
        children: [
          { path: 'users', element: <UsersPage /> },
          { path: 'users/:id', element: <UserDetailPage /> }
        ]
      },
      {
        element: <Can perm={['transactions.view', 'support.view']} />,
        children: [
          { path: 'transactions', element: <TransactionsPage /> },
          { path: 'transactions/:id', element: <TransactionDetailPage /> }
        ]
      },
      {
        element: <Can perm="disputes.view" />,
        children: [
          { path: 'disputes', element: <DisputesPage /> },
          { path: 'disputes/:id', element: <DisputeDetailPage /> }
        ]
      },
      {
        element: <Can perm="marketplace.moderate" />,
        children: [
          { path: 'moderation', element: <ModerationPage /> },
          { path: 'moderation/:id', element: <ModerationDetailPage /> }
        ]
      },
      {
        element: <Can perm="reports.manage" />,
        children: [
          { path: 'reports', element: <ReportsPage /> },
          { path: 'reports/:id', element: <ReportsPage /> }
        ]
      },
      { element: <Can perm="audit.view" />, children: [{ path: 'audit', element: <AuditPage /> }] },
      {
        path: 'owner',
        element: (
          <RequireOwner>
            <Outlet />
          </RequireOwner>
        ),
        children: [
          { index: true, element: <Navigate to="team" replace /> },
          { path: 'team', element: <TeamPage /> },
          { path: 'roles', element: <RolesPage /> },
          { path: 'settings', element: <SettingsPage /> },
          { path: 'system', element: <SystemPage /> }
        ]
      },
      { path: 'notifications', element: <NotificationsPage /> },
      { path: 'account', element: <AccountPage /> },
      { path: '*', element: <NotFound /> }
    ]
  }
]);
