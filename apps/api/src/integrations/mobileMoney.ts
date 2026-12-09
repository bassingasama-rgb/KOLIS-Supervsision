/**
 * Mobile Money (Orange Money, Moov Money, Wave) — ABSTRACTION UNIQUEMENT.
 *
 * Aucune intégration réelle n'existe dans ce dépôt : aucune API, aucun accès
 * marchand ni identifiant n'a été fourni. Ce module définit le contrat technique
 * qu'un connecteur devra respecter et expose l'état réel (« non configuré ») à la
 * supervision. Il n'est branché sur AUCUN flux de commande.
 *
 * Point réglementaire : contrairement au séquestre par smart contract, un paiement
 * Mobile Money transite par un compte marchand — l'encaissement pour compte de
 * tiers suppose un partenaire agréé (établissement de paiement / émetteur de
 * monnaie électronique UEMOA) et une validation juridique avant toute exploitation.
 */
export type MobileMoneyProviderId = 'ORANGE_MONEY' | 'MOOV_MONEY' | 'WAVE';

export interface CollectionRequest {
  orderReference: string;
  amountXof: number; // entier, FCFA
  payerPhone: string;
  idempotencyKey: string;
}

export interface CollectionResult {
  providerReference: string;
  status: 'PENDING' | 'SUCCEEDED' | 'FAILED';
}

/** Contrat qu'un connecteur réel devra implémenter (webhooks signés, idempotence, rapprochement). */
export interface MobileMoneyProvider {
  readonly id: MobileMoneyProviderId;
  readonly label: string;
  isConfigured(): boolean;
  requestCollection(req: CollectionRequest): Promise<CollectionResult>;
  getStatus(providerReference: string): Promise<CollectionResult>;
  verifyWebhook(rawBody: Buffer, headers: Record<string, string | undefined>): boolean;
}

interface ProviderInfo {
  id: MobileMoneyProviderId;
  label: string;
  /** Variables qu'un futur connecteur exigera (noms seulement, aucune valeur). */
  requiredEnv: string[];
  availability: string;
}

const PROVIDERS: ProviderInfo[] = [
  { id: 'ORANGE_MONEY', label: 'Orange Money', requiredEnv: ['ORANGE_MONEY_CLIENT_ID', 'ORANGE_MONEY_CLIENT_SECRET', 'ORANGE_MONEY_MERCHANT_KEY'], availability: 'Burkina Faso — contrat marchand Orange requis.' },
  { id: 'MOOV_MONEY', label: 'Moov Money', requiredEnv: ['MOOV_MONEY_API_KEY', 'MOOV_MONEY_MERCHANT_ID'], availability: 'Burkina Faso — contrat marchand Moov Africa requis.' },
  { id: 'WAVE', label: 'Wave', requiredEnv: ['WAVE_API_KEY', 'WAVE_WEBHOOK_SECRET'], availability: 'Selon disponibilité de Wave au Burkina Faso et de l\'accès marchand.' }
];

class UnconfiguredProvider implements MobileMoneyProvider {
  constructor(private readonly info: ProviderInfo) {}
  get id() {
    return this.info.id;
  }
  get label() {
    return this.info.label;
  }
  isConfigured(): boolean {
    return false;
  }
  private refuse(): never {
    throw new Error(`${this.info.label} : intégration non disponible (aucun accès marchand configuré).`);
  }
  requestCollection(): Promise<CollectionResult> {
    return this.refuse();
  }
  getStatus(): Promise<CollectionResult> {
    return this.refuse();
  }
  verifyWebhook(): boolean {
    return false;
  }
}

export const mobileMoneyProviders: ReadonlyArray<MobileMoneyProvider> = PROVIDERS.map((p) => new UnconfiguredProvider(p));

export function mobileMoneyStatus() {
  return PROVIDERS.map((p) => ({
    id: p.id,
    label: p.label,
    configured: false,
    status: 'NOT_CONFIGURED' as const,
    requiredEnv: p.requiredEnv,
    availability: p.availability,
    missingEnv: p.requiredEnv.filter((k) => !process.env[k])
  }));
}
