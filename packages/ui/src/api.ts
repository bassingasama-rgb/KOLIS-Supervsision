/**
 * Client HTTP minimal vers le backend central.
 *
 * - cookies de session httpOnly (credentials: 'include') : aucun jeton en JS ;
 * - en-tête `X-Kolis-Client` exigé par la protection anti-CSRF du serveur ;
 * - erreurs normalisées ({ error: { code, message, fields } }) en `ApiError`.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string> = {}
  ) {
    super(message);
  }
}

export interface ApiClient {
  get<T = any>(path: string, query?: Record<string, string | number | boolean | undefined | null>): Promise<T>;
  post<T = any>(path: string, body?: unknown): Promise<T>;
  patch<T = any>(path: string, body?: unknown): Promise<T>;
  del<T = any>(path: string): Promise<T>;
  /** URL absolue d'une ressource (fichier protégé servi par l'API avec le cookie). */
  url(path: string): string;
}

export function createApi(opts: { base: string; client: 'web' | 'admin'; onUnauthorized?: () => void }): ApiClient {
  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${opts.base}${path}`, {
        method,
        credentials: 'include',
        headers: { 'X-Kolis-Client': opts.client, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined
      });
    } catch {
      throw new ApiError(0, 'NETWORK_ERROR', 'Serveur injoignable. Vérifiez votre connexion puis réessayez.');
    }
    const text = await res.text();
    let data: any = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    if (!res.ok) {
      const e = data?.error ?? {};
      if (res.status === 401) opts.onUnauthorized?.();
      throw new ApiError(res.status, e.code ?? 'HTTP_ERROR', e.message ?? `Erreur ${res.status}`, e.fields ?? {});
    }
    return data as T;
  }
  return {
    get(path, query) {
      const q = query
        ? Object.entries(query)
            .filter(([, v]) => v !== undefined && v !== null && v !== '')
            .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
            .join('&')
        : '';
      return request('GET', q ? `${path}?${q}` : path);
    },
    post: (path, body) => request('POST', path, body ?? {}),
    patch: (path, body) => request('PATCH', path, body ?? {}),
    del: (path) => request('DELETE', path),
    url: (path) => `${opts.base}${path}`
  };
}

/** Message lisible pour n'importe quelle erreur (affichage utilisateur). */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return 'Une erreur inattendue est survenue.';
}

/** Lit un fichier choisi par l'utilisateur en base64 (sans préfixe data:) pour l'API. */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^;]*;base64,/, ''));
    r.onerror = () => reject(new Error('Lecture du fichier impossible.'));
    r.readAsDataURL(file);
  });
}
