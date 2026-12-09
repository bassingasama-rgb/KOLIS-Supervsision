/**
 * Session administrateur : l'état vient TOUJOURS du serveur (GET /admin-api/auth/me),
 * cookie httpOnly distinct de KOLIS-BF. Les permissions affichées ne servent qu'à
 * l'ergonomie : chaque route est contrôlée côté serveur.
 */
import { createContext, useCallback, useContext, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, useLocation } from 'react-router';
import type { PermissionKey } from '@kolis/shared';
import { ApiError, Spinner } from '@kolis/ui';
import { api } from './api.ts';

export interface Admin {
  id: string;
  email: string;
  fullName: string;
  isOwner: boolean;
  status: string;
  mfaEnabled: boolean;
  mustChangePassword: boolean;
  arbitratorAddressBsc: string | null;
  arbitratorAddressTron: string | null;
  permissions: PermissionKey[];
  createdAt: string;
}

interface Me {
  admin: Admin;
  mfaPassed: boolean;
  unreadNotifications: number;
}

interface AuthState {
  me: Me | null;
  loading: boolean;
  refresh: () => Promise<unknown>;
  logout: () => Promise<void>;
  can: (p: PermissionKey | PermissionKey[]) => boolean;
}

const Ctx = createContext<AuthState>({ me: null, loading: true, refresh: async () => {}, logout: async () => {}, can: () => false });

export function AdminAuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['admin-me'],
    queryFn: async () => {
      try {
        return await api.get<Me>('/admin-api/auth/me');
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return null;
        throw e;
      }
    },
    staleTime: 20_000,
    refetchInterval: 60_000
  });
  const refresh = useCallback(() => qc.invalidateQueries({ queryKey: ['admin-me'] }), [qc]);
  const logout = useCallback(async () => {
    await api.post('/admin-api/auth/logout').catch(() => undefined);
    qc.clear();
    qc.setQueryData(['admin-me'], null);
  }, [qc]);
  const me = q.data ?? null;
  const can = useCallback(
    (p: PermissionKey | PermissionKey[]) => {
      if (!me) return false;
      const list = Array.isArray(p) ? p : [p];
      return list.some((x) => me.admin.permissions.includes(x));
    },
    [me]
  );
  return <Ctx.Provider value={{ me, loading: q.isLoading, refresh, logout, can }}>{children}</Ctx.Provider>;
}

export function useAdmin() {
  return useContext(Ctx);
}

/** Espace protégé : session + MFA validée + mot de passe définitif. */
export function RequireAdmin({ children }: { children: ReactNode }) {
  const { me, loading } = useAdmin();
  const loc = useLocation();
  if (loading) return <Spinner />;
  if (!me) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (!me.mfaPassed) return <Navigate to="/login" replace />;
  if (me.admin.mustChangePassword) return <Navigate to="/password" replace />;
  return <>{children}</>;
}

export function RequireOwner({ children }: { children: ReactNode }) {
  const { me } = useAdmin();
  if (!me?.admin.isOwner) return <Navigate to="/" replace />;
  return <>{children}</>;
}
