/**
 * Session utilisateur : l'état vient TOUJOURS du serveur (GET /api/auth/me).
 * Aucun jeton n'est conservé côté navigateur (cookie httpOnly).
 */
import { createContext, useCallback, useContext, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, useLocation } from 'react-router';
import { ApiError, Spinner } from '@kolis/ui';
import { api } from './api.ts';

export interface User {
  id: string;
  email: string;
  phone: string;
  firstName: string;
  lastName: string;
  emailVerified: boolean;
  phoneVerified: boolean;
  kycStatus: string;
  accountStatus: string;
  statusReason: string | null;
  mfaEnabled: boolean;
  createdAt: string;
}

interface Me {
  user: User;
  profile: { displayName: string; city: string | null; countryCode: string | null; bio: string | null } | null;
  unreadNotifications: number;
}

interface AuthState {
  me: Me | null;
  loading: boolean;
  refresh: () => Promise<unknown>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthState>({ me: null, loading: true, refresh: async () => {}, logout: async () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return await api.get<Me>('/api/auth/me');
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return null;
        throw e;
      }
    },
    staleTime: 30_000,
    refetchInterval: 60_000
  });
  const refresh = useCallback(() => qc.invalidateQueries({ queryKey: ['me'] }), [qc]);
  const logout = useCallback(async () => {
    await api.post('/api/auth/logout').catch(() => undefined);
    qc.clear();
    qc.setQueryData(['me'], null);
  }, [qc]);
  return <Ctx.Provider value={{ me: q.data ?? null, loading: q.isLoading, refresh, logout }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  return useContext(Ctx);
}

/**
 * Protège l'espace connecté. Comme le serveur (`assertContactVerified`), il suffit
 * qu'UN canal (e-mail OU téléphone) soit vérifié : le second reste proposé, sans
 * bloquer l'accès (un fournisseur SMS peut ne pas être disponible).
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { me, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Spinner />;
  if (!me) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (!me.user.emailVerified && !me.user.phoneVerified && loc.pathname !== '/verify') return <Navigate to="/verify" replace />;
  return <>{children}</>;
}

export const isKycApproved = (u: User | undefined | null) => u?.kycStatus === 'APPROVED';
