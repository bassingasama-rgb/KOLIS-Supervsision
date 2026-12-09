/**
 * Surface /api de KOLIS-BF (hors /api/auth). Chaque module ajoute ses routes ici.
 */
import { Router } from 'express';
import { router as kycRouter } from './kyc/userRoutes.ts';
import { router as accountRouter } from './account/routes.ts';
import { notificationsRouter } from './notifications/routes.ts';
import { currentUser, requireUser } from './auth/userSession.ts';

export function userApi(): Router {
  const api = Router();
  api.use('/kyc', kycRouter);
  api.use('/account', accountRouter);
  api.use('/notifications', requireUser, notificationsRouter((req) => ({ type: 'USER', id: currentUser(req).id })));
  return api;
}
