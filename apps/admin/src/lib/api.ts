import { createApi } from '@kolis/ui';

/** Client de l'API d'administration (/admin-api), même origine via le proxy. */
export const api = createApi({ base: '', client: 'admin' });
