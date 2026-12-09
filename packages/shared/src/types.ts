/**
 * Contrats de données échangés entre le backend et les frontends (réponses JSON).
 * Les montants en stablecoin sont transmis en chaînes d'entiers (unités de base)
 * accompagnés de leurs décimales, jamais en nombres flottants.
 */
import type { AccountStatus, DeliveryStatus, DisputeStatus, EscrowStatus, KycStatus, ListingKind, ListingStatus, OrderStatus, PaymentStatus } from './statuses.ts';
import type { NetworkFamily, PaymentAsset } from './assets.ts';

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

export interface PublicUser {
  id: string;
  email: string;
  phone: string;
  firstName: string;
  lastName: string;
  emailVerified: boolean;
  phoneVerified: boolean;
  kycStatus: KycStatus;
  accountStatus: AccountStatus;
  mfaEnabled: boolean;
  createdAt: string;
  isDemo: boolean;
}

export interface ListingSummary {
  id: string;
  title: string;
  kind: ListingKind;
  priceXof: number;
  priceUsdCents: number;
  city: string;
  countryCode: string;
  categoryId: string;
  categoryName: string;
  status: ListingStatus;
  quantity: number;
  coverImage: string | null;
  seller: { id: string; displayName: string; kycVerified: boolean; city: string | null };
  createdAt: string;
  isDemo: boolean;
}

export interface OrderSummary {
  id: string;
  reference: string;
  role: 'BUYER' | 'SELLER';
  title: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  escrowStatus: EscrowStatus;
  deliveryStatus: DeliveryStatus;
  asset: PaymentAsset | null;
  family: NetworkFamily | null;
  totalUsdCents: number;
  counterparty: { id: string; displayName: string };
  createdAt: string;
  updatedAt: string;
  hasDispute: boolean;
  disputeStatus: DisputeStatus | null;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
