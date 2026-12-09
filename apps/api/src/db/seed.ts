/**
 * Données de référence (idempotent, rejoué à chaque démarrage) : permissions,
 * rôles par défaut, catégories, paramètres. Ce ne sont PAS des données de
 * démonstration : aucun utilisateur, aucune annonce, aucune commande n'est créé ici.
 */
import { DEFAULT_ROLES, PERMISSIONS } from '@kolis/shared';
import { db, newId, nowIso } from './database.ts';

const CATEGORIES: ReadonlyArray<{ slug: string; name: string; icon: string }> = [
  { slug: 'mode-artisanat', name: 'Mode & Artisanat', icon: 'shirt' },
  { slug: 'high-tech-mobile', name: 'High-Tech & Mobile', icon: 'smartphone' },
  { slug: 'agroalimentaire', name: 'Agroalimentaire & Bio', icon: 'wheat' },
  { slug: 'energie-solaire', name: 'Énergie & Solaire', icon: 'sun' },
  { slug: 'maison-electromenager', name: 'Maison & Électroménager', icon: 'home' },
  { slug: 'beaute-sante', name: 'Beauté & Santé', icon: 'sparkles' },
  { slug: 'vehicules-pieces', name: 'Véhicules & Pièces', icon: 'car' },
  { slug: 'materiaux-btp', name: 'Matériaux & BTP', icon: 'hammer' },
  { slug: 'services', name: 'Services', icon: 'briefcase' },
  { slug: 'autres', name: 'Autres', icon: 'package' }
];

export const DEFAULT_SETTINGS: Record<string, unknown> = {
  /** Politique tarifaire reprise de l'ancienne version (shared/pricing.js) — modèle économique inchangé. */
  'pricing.minOrderXof': 1000,
  'pricing.stablecoinFeeGrid': [
    { upToCents: 1000, feeCents: 10 },
    { upToCents: null, feeCents: 100 }
  ],
  /** Taux indicatif de conversion des prix affichés en XOF vers le prix stablecoin (XOF pour 1 USD). */
  'pricing.xofPerUsd': 600,
  'marketplace.maxImagesPerListing': 6,
  'kyc.maxSubmissionsPerDay': 3
};

export function seedReferenceData(): void {
  const d = db();
  const now = nowIso();
  d.tx(() => {
    for (const p of PERMISSIONS) {
      d.run(
        `INSERT INTO permissions (key, label, grp, owner_only) VALUES (?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET label = excluded.label, grp = excluded.grp, owner_only = excluded.owner_only`,
        p.key,
        p.label,
        p.group,
        p.ownerOnly ? 1 : 0
      );
    }
    for (const role of DEFAULT_ROLES) {
      const existing = d.one<{ id: string }>('SELECT id FROM admin_roles WHERE key = ?', role.key);
      if (existing) continue; // Le Super Admin a pu le modifier : on ne l'écrase pas.
      const id = newId();
      d.insert('admin_roles', { id, key: role.key, name: role.name, description: role.description, created_at: now, updated_at: now });
      for (const perm of role.permissions) d.insert('admin_role_permissions', { role_id: id, permission_key: perm });
    }
    CATEGORIES.forEach((c, i) => {
      d.run(
        `INSERT INTO categories (id, slug, name, icon, sort_order) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(slug) DO UPDATE SET name = excluded.name, icon = excluded.icon, sort_order = excluded.sort_order`,
        newId(),
        c.slug,
        c.name,
        c.icon,
        i
      );
    });
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      d.run('INSERT INTO platform_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO NOTHING', key, JSON.stringify(value), now);
    }
  });
}

export function getSetting<T>(key: string): T {
  const row = db().one<{ value: string }>('SELECT value FROM platform_settings WHERE key = ?', key);
  if (row) return JSON.parse(row.value) as T;
  return DEFAULT_SETTINGS[key] as T;
}
