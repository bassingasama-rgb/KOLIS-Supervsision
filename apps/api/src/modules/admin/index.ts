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
import { verifyAuditChain } from '../../lib/audit.ts';

export function adminApi(): Router {
  const api = Router();
  api.use('/auth', authRouter);
  api.use('/team', teamRouter);
  api.use('/kyc', kycRouter);
  api.use('/disputes', disputesRouter);
  api.use('/notifications', requireAdmin(), notificationsRouter((req) => ({ type: 'ADMIN', id: currentAdmin(req).id })));
  api.get('/audit/verify', requireAdmin('audit.view'), (_req, res) => {
    res.json(verifyAuditChain());
  });
  return api;
}
