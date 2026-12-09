/**
 * Surface /admin-api de KOLIS SUPERVISION ADMIN.
 * Aucune route d'inscription : les comptes administrateurs sont créés par le
 * propriétaire (teamRoutes) et le propriétaire par la CLI `admin:create-owner`.
 */
import { Router } from 'express';
import { router as authRouter } from './authRoutes.ts';
import { router as teamRouter } from './teamRoutes.ts';
import { router as kycRouter } from '../kyc/adminRoutes.ts';
import { router as disputesRouter } from '../disputes/adminRoutes.ts';
import { notificationsRouter } from '../notifications/routes.ts';
import { currentAdmin, requireAdmin } from './adminSession.ts';
import { router as usersRouter } from '../supervision/users.ts';
import { router as transactionsRouter } from '../supervision/transactions.ts';
import { router as moderationRouter } from '../supervision/moderation.ts';
import { router as overviewRouter } from '../supervision/overview.ts';
import { router as ownerRouter } from '../supervision/owner.ts';

export function adminApi(): Router {
  const api = Router();
  api.use('/auth', authRouter);
  api.use('/team', teamRouter);
  api.use('/kyc', kycRouter);
  api.use('/disputes', disputesRouter);
  api.use('/notifications', requireAdmin(), notificationsRouter((req) => ({ type: 'ADMIN', id: currentAdmin(req).id })));
  api.use('/users', usersRouter);
  api.use('/transactions', transactionsRouter);
  api.use('/moderation', moderationRouter);
  api.use('/owner', ownerRouter);
  api.use('/', overviewRouter); // /dashboard, /stats, /audit, /audit/verify, /access-log
  return api;
}
