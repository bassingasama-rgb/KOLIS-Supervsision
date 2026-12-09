import { createBrowserRouter, Link, Outlet } from 'react-router';
import { Button, EmptyState } from '@kolis/ui';
import { AppLayout, PublicLayout } from './components/Layouts.tsx';
import { RequireAuth } from './lib/auth.tsx';
import { Landing } from './pages/Landing.tsx';
import { HowItWorks, SecurityPage } from './pages/Info.tsx';
import { ListingDetail, Marketplace, SellerProfile } from './pages/Marketplace.tsx';
import { ForgotPassword, Login, Register, Verify } from './pages/Auth.tsx';
import { OrdersPage } from './pages/Orders.tsx';
import { OrderDetailPage } from './pages/OrderDetail.tsx';
import { ListingEditorPage, MyListingsPage } from './pages/MyListings.tsx';
import { WalletsPage } from './pages/Wallets.tsx';
import { KycPage } from './pages/Kyc.tsx';
import { DisputeDetailPage, DisputesPage } from './pages/Disputes.tsx';
import { DashboardPage, NotificationsPage, SettingsPage } from './pages/Account.tsx';

function NotFound() {
  return (
    <div className="mx-auto max-w-xl px-4 py-16">
      <EmptyState
        title="Page introuvable"
        action={
          <Link to="/">
            <Button>Retour à l'accueil</Button>
          </Link>
        }
      >
        Le lien est peut-être incomplet ou la page a été déplacée.
      </EmptyState>
    </div>
  );
}

export const router = createBrowserRouter([
  {
    element: <PublicLayout />,
    errorElement: <NotFound />,
    children: [
      { index: true, element: <Landing /> },
      { path: 'marketplace', element: <Marketplace /> },
      { path: 'listings/:id', element: <ListingDetail /> },
      { path: 'sellers/:id', element: <SellerProfile /> },
      { path: 'comment-ca-marche', element: <HowItWorks /> },
      { path: 'securite', element: <SecurityPage /> },
      { path: 'login', element: <Login /> },
      { path: 'register', element: <Register /> },
      { path: 'verify', element: <Verify /> },
      { path: 'forgot-password', element: <ForgotPassword /> },
      { path: '*', element: <NotFound /> }
    ]
  },
  {
    path: 'app',
    element: (
      <RequireAuth>
        <AppLayout />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'orders', element: <OrdersPage /> },
      { path: 'orders/:id', element: <OrderDetailPage /> },
      { path: 'listings', element: <MyListingsPage /> },
      { path: 'listings/:id', element: <ListingEditorPage /> },
      { path: 'disputes', element: <DisputesPage /> },
      { path: 'disputes/:id', element: <DisputeDetailPage /> },
      { path: 'wallets', element: <WalletsPage /> },
      { path: 'kyc', element: <KycPage /> },
      { path: 'notifications', element: <NotificationsPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: '*', element: <Outlet /> }
    ]
  }
]);
