/**
 * Socle HTTP : validation, cookies, protections transverses (CSRF, origine),
 * format d'erreur unique.
 */
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { AppError, badRequest, forbidden } from '../lib/errors.ts';
import { config } from '../config.ts';

/* ---------------------------------------------------------------- Validation */

export function validate<S extends z.ZodType>(schema: S, data: unknown): z.infer<S> {
  const r = schema.safeParse(data);
  if (!r.success) {
    const fields: Record<string, string> = {};
    for (const issue of r.error.issues) {
      const key = issue.path.map(String).join('.') || '_';
      if (!fields[key]) fields[key] = issue.message;
    }
    throw badRequest('VALIDATION_ERROR', 'Certaines informations sont invalides.', { fields });
  }
  return r.data;
}

/**
 * Messages Zod en français pour les cas courants (zod 4 : `z.config({ customError })`).
 * Un message défini sur le schéma lui-même reste prioritaire.
 */
z.config({
  customError: (issue) => {
    switch (issue.code) {
      case 'invalid_type':
        return issue.input === undefined ? 'Champ obligatoire.' : 'Format invalide.';
      case 'too_small':
        return issue.origin === 'string' ? `Au moins ${issue.minimum} caractère(s).` : `Valeur minimale : ${issue.minimum}.`;
      case 'too_big':
        return issue.origin === 'string' ? `Au plus ${issue.maximum} caractère(s).` : `Valeur maximale : ${issue.maximum}.`;
      case 'invalid_format':
        return issue.format === 'email' ? 'Adresse e-mail invalide.' : 'Format invalide.';
      case 'invalid_value':
        return 'Valeur non autorisée.';
      default:
        return undefined;
    }
  }
});

export const pageSchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20)
});

/* ------------------------------------------------------------------- Cookies */

export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function setSessionCookie(res: Response, name: string, value: string, maxAgeSeconds: number): void {
  const secure = config.isProduction ? '; Secure' : '';
  res.append('Set-Cookie', `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure}`);
}

export function clearCookie(res: Response, name: string): void {
  const secure = config.isProduction ? '; Secure' : '';
  res.append('Set-Cookie', `${name}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`);
}

/* ------------------------------------------------------- Protections transverses */

export function clientIp(req: Request): string {
  return req.ip ?? req.socket.remoteAddress ?? 'unknown';
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Anti-CSRF, en plus du cookie SameSite=Strict :
 *  - toute requête modifiante doit porter l'en-tête `X-Kolis-Client` (un formulaire
 *    HTML d'un site tiers ne peut pas l'ajouter sans pré-requête CORS, refusée) ;
 *  - si un en-tête `Origin` est présent, il doit appartenir à la liste autorisée
 *    pour la surface concernée.
 */
export function csrfGuard(allowedOrigins: () => string[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (SAFE_METHODS.has(req.method)) return next();
    if (!req.get('x-kolis-client')) return next(forbidden('Requête refusée (en-tête client manquant).', 'CSRF_REJECTED'));
    const origin = req.get('origin');
    if (origin && !allowedOrigins().includes(origin)) return next(forbidden('Origine non autorisée.', 'ORIGIN_REJECTED'));
    next();
  };
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    return;
  }
  const e = err as { type?: string; status?: number; message?: string };
  if (e?.type === 'entity.too.large') {
    res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Contenu trop volumineux.' } });
    return;
  }
  if (e?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Requête illisible.' } });
    return;
  }
  const msg = String(e?.message ?? '');
  // Violations de contraintes SQL : jamais exposées telles quelles.
  if (msg.includes('UNIQUE constraint failed')) {
    res.status(409).json({ error: { code: 'CONFLICT', message: 'Cette opération entre en conflit avec des données existantes.' } });
    return;
  }
  console.error(`[api] ${req.method} ${req.path} →`, err);
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Une erreur interne est survenue. Réessayez dans un instant.' } });
}
