/**
 * Permissions administratives (CLAUDE.md §15). La VÉRIFICATION est faite par le
 * backend à chaque requête ; ce fichier sert à nommer les permissions et à les
 * afficher dans l'interface du Super Admin.
 *
 * `ownerOnly` : jamais attribuable à un administrateur ordinaire, quel que soit
 * son rôle. Le backend refuse toute tentative.
 */

export interface PermissionInfo {
  key: string;
  label: string;
  group: string;
  ownerOnly: boolean;
}

export const PERMISSIONS = [
  { key: 'dashboard.view', label: 'Voir le tableau de bord', group: 'Général', ownerOnly: false },
  { key: 'stats.view', label: 'Voir les statistiques', group: 'Général', ownerOnly: false },
  { key: 'users.view', label: 'Consulter les utilisateurs', group: 'Utilisateurs', ownerOnly: false },
  { key: 'users.manage', label: 'Suspendre / restreindre des utilisateurs', group: 'Utilisateurs', ownerOnly: false },
  { key: 'kyc.view', label: 'Consulter les demandes KYC', group: 'KYC', ownerOnly: false },
  { key: 'kyc.documents', label: 'Ouvrir les documents d\'identité', group: 'KYC', ownerOnly: false },
  { key: 'kyc.decide', label: 'Approuver / rejeter / demander un complément KYC', group: 'KYC', ownerOnly: false },
  { key: 'transactions.view', label: 'Consulter les transactions et séquestres', group: 'Transactions', ownerOnly: false },
  { key: 'disputes.view', label: 'Consulter les litiges', group: 'Litiges', ownerOnly: false },
  { key: 'disputes.evidence', label: 'Ouvrir les preuves et conversations liées à un litige', group: 'Litiges', ownerOnly: false },
  { key: 'disputes.manage', label: 'Instruire un litige (demandes d\'informations, statut)', group: 'Litiges', ownerOnly: false },
  { key: 'disputes.decide', label: 'Proposer / valider une décision d\'arbitrage', group: 'Litiges', ownerOnly: false },
  { key: 'marketplace.moderate', label: 'Modérer les annonces', group: 'Marketplace', ownerOnly: false },
  { key: 'reports.manage', label: 'Traiter les signalements', group: 'Marketplace', ownerOnly: false },
  { key: 'support.view', label: 'Support utilisateur (lecture des comptes et commandes)', group: 'Support', ownerOnly: false },
  { key: 'audit.view', label: 'Consulter le journal d\'audit', group: 'Audit', ownerOnly: false },
  { key: 'admins.manage', label: 'Créer, modifier, désactiver les administrateurs', group: 'Propriétaire', ownerOnly: true },
  { key: 'roles.manage', label: 'Définir les rôles et permissions', group: 'Propriétaire', ownerOnly: true },
  { key: 'settings.manage', label: 'Paramètres de la plateforme', group: 'Propriétaire', ownerOnly: true },
  { key: 'system.view', label: 'Supervision technique (réseaux, services, intégrations)', group: 'Propriétaire', ownerOnly: true }
] as const satisfies readonly PermissionInfo[];

export type PermissionKey = (typeof PERMISSIONS)[number]['key'];

export const OWNER_ONLY_PERMISSIONS: readonly PermissionKey[] = PERMISSIONS.filter((p) => p.ownerOnly).map((p) => p.key);

/** Rôles proposés par défaut (modifiables par le Super Admin). */
export const DEFAULT_ROLES: ReadonlyArray<{ key: string; name: string; description: string; permissions: PermissionKey[] }> = [
  {
    key: 'kyc',
    name: 'Administrateur KYC',
    description: 'Examine les demandes de vérification d\'identité.',
    permissions: ['dashboard.view', 'users.view', 'kyc.view', 'kyc.documents', 'kyc.decide']
  },
  {
    key: 'disputes',
    name: 'Administrateur litiges',
    description: 'Instruit les litiges et participe à l\'arbitrage (quorum de deux validations).',
    permissions: ['dashboard.view', 'users.view', 'transactions.view', 'disputes.view', 'disputes.evidence', 'disputes.manage', 'disputes.decide']
  },
  {
    key: 'transactions',
    name: 'Administrateur transactions',
    description: 'Supervise les commandes, paiements et séquestres (lecture seule sur les fonds).',
    permissions: ['dashboard.view', 'stats.view', 'users.view', 'transactions.view']
  },
  {
    key: 'marketplace',
    name: 'Modérateur marketplace',
    description: 'Modère les annonces et traite les signalements.',
    permissions: ['dashboard.view', 'users.view', 'marketplace.moderate', 'reports.manage']
  },
  {
    key: 'support',
    name: 'Support utilisateur',
    description: 'Consulte les comptes et commandes pour aider les utilisateurs.',
    permissions: ['dashboard.view', 'users.view', 'support.view', 'transactions.view']
  },
  {
    key: 'general',
    name: 'Administrateur général',
    description: 'Accès étendu à toutes les fonctions non réservées au propriétaire.',
    permissions: [
      'dashboard.view',
      'stats.view',
      'users.view',
      'users.manage',
      'kyc.view',
      'kyc.documents',
      'kyc.decide',
      'transactions.view',
      'disputes.view',
      'disputes.evidence',
      'disputes.manage',
      'disputes.decide',
      'marketplace.moderate',
      'reports.manage',
      'support.view',
      'audit.view'
    ]
  }
];
