/**
 * Statuts et libellés. Les TRANSITIONS autorisées sont décidées par le backend
 * (apps/api/src/modules/orders/stateMachine.ts) : ce fichier ne sert qu'à nommer et
 * afficher.
 */

/* ----------------------------------------------------------- Commande (métier) */

export const ORDER_STATUSES = [
  'CREATED',
  'AWAITING_PAYMENT',
  'PAYMENT_DETECTED',
  'PAYMENT_CONFIRMED',
  'FUNDS_SECURED',
  'PREPARING',
  'SHIPPED',
  'IN_DELIVERY',
  'DELIVERED',
  'AWAITING_CONFIRMATION',
  'COMPLETED',
  'DISPUTED',
  'REFUND_IN_PROGRESS',
  'REFUNDED',
  'CANCELLED',
  'EXPIRED',
  'FAILED'
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_LABEL: Readonly<Record<OrderStatus, string>> = Object.freeze({
  CREATED: 'Créée',
  AWAITING_PAYMENT: 'En attente de paiement',
  PAYMENT_DETECTED: 'Paiement détecté',
  PAYMENT_CONFIRMED: 'Paiement confirmé',
  FUNDS_SECURED: 'Fonds sécurisés',
  PREPARING: 'En préparation',
  SHIPPED: 'Expédiée',
  IN_DELIVERY: 'En livraison',
  DELIVERED: 'Livrée',
  AWAITING_CONFIRMATION: 'En attente de confirmation',
  COMPLETED: 'Réussie',
  DISPUTED: 'Litige ouvert',
  REFUND_IN_PROGRESS: 'Remboursement en cours',
  REFUNDED: 'Remboursée',
  CANCELLED: 'Annulée',
  EXPIRED: 'Expirée',
  FAILED: 'Échouée'
});

/** Catégories de l'historique (cahier des charges §16). */
export const HISTORY_FILTERS = {
  ALL: null,
  IN_PROGRESS: [
    'CREATED',
    'AWAITING_PAYMENT',
    'PAYMENT_DETECTED',
    'PAYMENT_CONFIRMED',
    'FUNDS_SECURED',
    'PREPARING',
    'SHIPPED',
    'IN_DELIVERY',
    'DELIVERED',
    'AWAITING_CONFIRMATION',
    'REFUND_IN_PROGRESS'
  ],
  COMPLETED: ['COMPLETED'],
  DISPUTED: ['DISPUTED'],
  REJECTED: ['EXPIRED'],
  CANCELLED: ['CANCELLED'],
  FAILED: ['FAILED'],
  REFUNDED: ['REFUNDED']
} as const satisfies Record<string, readonly OrderStatus[] | null>;
export type HistoryFilter = keyof typeof HISTORY_FILTERS;

export const HISTORY_FILTER_LABEL: Readonly<Record<HistoryFilter, string>> = Object.freeze({
  ALL: 'Toutes',
  IN_PROGRESS: 'En cours',
  COMPLETED: 'Réussies',
  DISPUTED: 'En litige',
  REJECTED: 'Rejetées / expirées',
  CANCELLED: 'Annulées',
  FAILED: 'Échouées',
  REFUNDED: 'Remboursées'
});

/* ---------------------------------------------------- Statuts séparés (§8, §21) */

export const PAYMENT_STATUSES = ['NONE', 'PENDING', 'DETECTED', 'CONFIRMED', 'FAILED'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
export const PAYMENT_STATUS_LABEL: Readonly<Record<PaymentStatus, string>> = Object.freeze({
  NONE: 'Aucun paiement',
  PENDING: 'En attente',
  DETECTED: 'Détecté',
  CONFIRMED: 'Confirmé',
  FAILED: 'Échoué'
});

export const ESCROW_STATUSES = ['NONE', 'FUNDED', 'DISPUTED', 'RELEASED', 'REFUNDED', 'SPLIT'] as const;
export type EscrowStatus = (typeof ESCROW_STATUSES)[number];
export const ESCROW_STATUS_LABEL: Readonly<Record<EscrowStatus, string>> = Object.freeze({
  NONE: 'Non financé',
  FUNDED: 'Fonds bloqués dans le contrat',
  DISPUTED: 'Bloqué (litige)',
  RELEASED: 'Libéré au vendeur',
  REFUNDED: 'Remboursé à l\'acheteur',
  SPLIT: 'Partagé (décision d\'arbitrage)'
});

export const DELIVERY_STATUSES = ['NOT_STARTED', 'PREPARING', 'SHIPPED', 'IN_TRANSIT', 'DELIVERED'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];
export const DELIVERY_STATUS_LABEL: Readonly<Record<DeliveryStatus, string>> = Object.freeze({
  NOT_STARTED: 'Non commencée',
  PREPARING: 'En préparation',
  SHIPPED: 'Expédiée',
  IN_TRANSIT: 'En transit',
  DELIVERED: 'Livrée'
});

/* ------------------------------------------------------------------------ KYC */

export const KYC_STATUSES = ['NOT_STARTED', 'PENDING', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'INFO_REQUESTED'] as const;
export type KycStatus = (typeof KYC_STATUSES)[number];
export const KYC_STATUS_LABEL: Readonly<Record<KycStatus, string>> = Object.freeze({
  NOT_STARTED: 'Non commencé',
  PENDING: 'En attente',
  IN_REVIEW: 'En cours d\'examen',
  APPROVED: 'Approuvé',
  REJECTED: 'Rejeté',
  INFO_REQUESTED: 'Informations complémentaires demandées'
});

/** Les SEULS documents d'identité acceptés (CLAUDE.md §7). */
export const KYC_DOCUMENT_TYPES = ['NATIONAL_ID', 'DRIVER_LICENSE', 'PASSPORT'] as const;
export type KycDocumentType = (typeof KYC_DOCUMENT_TYPES)[number];
export const KYC_DOCUMENT_LABEL: Readonly<Record<KycDocumentType, string>> = Object.freeze({
  NATIONAL_ID: 'Carte nationale d\'identité',
  DRIVER_LICENSE: 'Permis de conduire',
  PASSPORT: 'Passeport'
});
/** Le passeport n'a pas de verso exploitable : seul le recto est exigé. */
export const KYC_DOCUMENT_NEEDS_BACK: Readonly<Record<KycDocumentType, boolean>> = Object.freeze({
  NATIONAL_ID: true,
  DRIVER_LICENSE: true,
  PASSPORT: false
});

/* -------------------------------------------------------------------- Litiges */

export const DISPUTE_STATUSES = [
  'OPEN',
  'AWAITING_RESPONSE',
  'UNDER_REVIEW',
  'INFO_REQUESTED',
  'DECISION_RENDERED',
  'REFUND_IN_PROGRESS',
  'FUNDS_RELEASED',
  'CLOSED'
] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];
export const DISPUTE_STATUS_LABEL: Readonly<Record<DisputeStatus, string>> = Object.freeze({
  OPEN: 'Ouvert',
  AWAITING_RESPONSE: 'En attente de réponse',
  UNDER_REVIEW: 'En examen',
  INFO_REQUESTED: 'Informations demandées',
  DECISION_RENDERED: 'Décision rendue',
  REFUND_IN_PROGRESS: 'Remboursement en cours',
  FUNDS_RELEASED: 'Fonds libérés',
  CLOSED: 'Clôturé'
});

export const DISPUTE_REASONS = [
  'NOT_RECEIVED',
  'NOT_AS_DESCRIBED',
  'DAMAGED',
  'NOT_SHIPPED',
  'BUYER_UNRESPONSIVE',
  'OTHER'
] as const;
export type DisputeReason = (typeof DISPUTE_REASONS)[number];
export const DISPUTE_REASON_LABEL: Readonly<Record<DisputeReason, string>> = Object.freeze({
  NOT_RECEIVED: 'Colis non reçu',
  NOT_AS_DESCRIBED: 'Article non conforme à la description',
  DAMAGED: 'Article endommagé',
  NOT_SHIPPED: 'Commande jamais expédiée',
  BUYER_UNRESPONSIVE: 'Acheteur injoignable après livraison',
  OTHER: 'Autre motif'
});

/* ---------------------------------------------------------------- Annonces */

export const LISTING_STATUSES = ['DRAFT', 'ACTIVE', 'ARCHIVED', 'SUSPENDED'] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];
export const LISTING_STATUS_LABEL: Readonly<Record<ListingStatus, string>> = Object.freeze({
  DRAFT: 'Brouillon',
  ACTIVE: 'En ligne',
  ARCHIVED: 'Archivée',
  SUSPENDED: 'Suspendue par la modération'
});

export const REPORT_REASONS = ['FRAUD', 'PROHIBITED', 'MISLEADING', 'OFFENSIVE', 'SPAM', 'OTHER'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REPORT_REASON_LABEL: Readonly<Record<ReportReason, string>> = Object.freeze({
  FRAUD: 'Fraude ou arnaque',
  PROHIBITED: 'Produit interdit',
  MISLEADING: 'Annonce trompeuse',
  OFFENSIVE: 'Contenu choquant',
  SPAM: 'Spam',
  OTHER: 'Autre'
});

export const LISTING_KINDS = ['PRODUCT', 'SERVICE'] as const;
export type ListingKind = (typeof LISTING_KINDS)[number];

export const ACCOUNT_STATUSES = ['ACTIVE', 'RESTRICTED', 'SUSPENDED'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];
export const ACCOUNT_STATUS_LABEL: Readonly<Record<AccountStatus, string>> = Object.freeze({
  ACTIVE: 'Actif',
  RESTRICTED: 'Restreint (ventes et achats bloqués)',
  SUSPENDED: 'Suspendu'
});
