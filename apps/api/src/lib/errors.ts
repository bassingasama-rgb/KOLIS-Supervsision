/**
 * Erreurs applicatives : un code stable (pour les clients et les tests) et un
 * message compréhensible en français. Aucun détail technique interne n'est renvoyé.
 */
export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (code: string, message: string, details?: unknown) => new AppError(400, code, message, details);
export const unauthorized = (message = 'Authentification requise.') => new AppError(401, 'UNAUTHENTICATED', message);
export const forbidden = (message = 'Action non autorisée.', code = 'FORBIDDEN') => new AppError(403, code, message);
export const notFound = (message = 'Ressource introuvable.') => new AppError(404, 'NOT_FOUND', message);
export const conflict = (code: string, message: string) => new AppError(409, code, message);
export const tooMany = (message = 'Trop de tentatives. Réessayez plus tard.') => new AppError(429, 'RATE_LIMITED', message);
export const unavailable = (code: string, message: string) => new AppError(503, code, message);
