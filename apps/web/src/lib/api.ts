import { createApi } from '@kolis/ui';

/** Même origine (proxy Vite en développement, reverse proxy en production). */
export const api = createApi({ base: '', client: 'web' });
