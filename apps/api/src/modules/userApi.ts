/**
 * Surface /api de KOLIS-BF (hors /api/auth). Chaque module ajoute ses routes ici.
 */
import { Router } from 'express';
import { router as kycRouter } from './kyc/userRoutes.ts';
import { router as accountRouter } from './account/routes.ts';
import { router as walletsRouter } from './wallets/routes.ts';
import { router as ordersRouter } from './orders/routes.ts';
import { publicRouter as marketplaceRouter, reportsRouter, sellerRouter } from './listings/routes.ts';
import { notificationsRouter } from './notifications/routes.ts';
import { router as messagesRouter } from './messages/routes.ts';
import { orderDisputeRouter, router as disputesRouter } from './disputes/routes.ts';
import { currentUser, requireUser } from './auth/userSession.ts';

export function userApi(): Router {
  const api = Router();
  api.use('/', marketplaceRouter); // /categories, /listings, /sellers/:id (public)
  api.use('/my/listings', sellerRouter);
  api.use('/reports', reportsRouter);
  api.use('/kyc', kycRouter);
  api.use('/account', accountRouter);
  api.use('/wallets', walletsRouter);
  // Sous-ressources d'une commande, montées avant le routeur des commandes.
  api.use('/orders/:id/messages', messagesRouter);
  api.use('/orders/:id/dispute', orderDisputeRouter);
  api.use('/orders', ordersRouter);
  api.use('/disputes', disputesRouter);
  api.use('/notifications', requireUser, notificationsRouter((req) => ({ type: 'USER', id: currentUser(req).id })));
  return api;
}
