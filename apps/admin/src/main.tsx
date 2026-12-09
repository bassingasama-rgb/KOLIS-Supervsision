import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router';
import { ToastProvider } from '@kolis/ui';
import { AdminAuthProvider } from './lib/auth.tsx';
import { StepUpProvider } from './lib/stepUp.tsx';
import { router } from './router.tsx';
import './index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: (n, e: any) => n < 2 && !(e?.status >= 400 && e?.status < 500), staleTime: 10_000, refetchOnWindowFocus: false }
  }
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AdminAuthProvider>
          <StepUpProvider>
            <RouterProvider router={router} />
          </StepUpProvider>
        </AdminAuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>
);
