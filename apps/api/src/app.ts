/**
 * Assemblage de l'application Express (sans écoute réseau : utilisé tel quel par
 * les tests d'intégration et par `server.ts`).
 */
import express, { type Express } from 'express';
import helmet from 'helmet';
import { join } from 'node:path';
import { config } from './config.ts';
import { csrfGuard, errorHandler } from './http/core.ts';
import { notFound } from './lib/errors.ts';
import { publicDir } from './lib/storage.ts';
import { router as authRouter } from './modules/auth/routes.ts';
import { userApi } from './modules/userApi.ts';
import { adminApi } from './modules/admin/index.ts';

export function createApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.isProduction ? 1 : false);

  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      crossOriginResourcePolicy: { policy: 'same-site' }
    })
  );
  // Les documents chiffrés et réponses API ne doivent jamais être mis en cache.
  app.use((req, res, next) => {
    if (!req.path.startsWith('/media/')) res.set('Cache-Control', 'no-store');
    next();
  });

  const webOrigins = () => [config.webOrigin, ...config.extraOrigins];
  const adminOrigins = () => [config.adminOrigin, ...config.extraOrigins];

  // Racine : simple carte d'orientation (aucune donnée sensible), pour vérifier d'un coup d'œil que l'API tourne.
  app.get('/', (_req, res) => {
    res.json({
      service: 'kolis-api',
      status: 'ok',
      env: config.env,
      endpoints: { health: '/health', public: '/api', admin: '/admin-api' },
      documentation: 'docs/API.md'
    });
  });

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'kolis-api', env: config.env, time: new Date().toISOString() });
  });

  // Photos d'annonces (publiques par nature). Les fichiers privés ne sont JAMAIS servis statiquement.
  app.use('/media', express.static(join(publicDir()), { fallthrough: false, index: false, maxAge: '7d' }));

  // Surface publique KOLIS-BF.
  app.use('/api', express.json({ limit: '12mb' }), csrfGuard(webOrigins));
  app.use('/api/auth', authRouter);
  app.use('/api', userApi());

  // Surface privée KOLIS SUPERVISION ADMIN (sessions, comptes et contrôles distincts).
  app.use('/admin-api', express.json({ limit: '2mb' }), csrfGuard(adminOrigins));
  app.use('/admin-api', adminApi());

  app.use((_req, _res, next) => next(notFound('Point d\'accès inconnu.')));
  app.use(errorHandler);
  return app;
}
