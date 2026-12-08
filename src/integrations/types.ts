// `refunded` and `partial` are the upstream's terminal outcomes (official docs);
// `failed` stays for defensive provider mappings, its documented counter is always 0.
export type TopupStatus = 'success' | 'pending' | 'failed' | 'refunded' | 'partial';

export interface NormalizedProduct {
  upstream: string;
  externalId: string;
  gameCode: string;
  name: string;
  description?: string;
  currency: string;
  price: string;
  minQuantity: number;
  maxQuantity: number;
  available: boolean;
  raw?: unknown;
}

export interface CreateTopupInput {
  /** Fondeo order id, used as idempotency reference. */
  orderId: string;
  gameCode: string;
  productExternalId: string;
  playerId: string;
  /** Server/zone required by some games (e.g. Mobile Legends). */
  server?: string;
  quantity: number;
  /** UUID sent upstream as order_id: reuse it on retries or a charge doubles. */
  idempotencyKey: string;
  /** Price guard: the upstream refuses the order if its unit price went above this. */
  expectedUnitPrice?: string;
}

export interface TopupCreationResult {
  upstreamOrderId: string;
  status: TopupStatus;
  failureCode?: string;
  failureMessage?: string;
}

export interface TopupStatusResult {
  upstreamOrderId: string;
  status: TopupStatus;
  failureCode?: string;
  failureMessage?: string;
}

export interface PlayerLookupInput {
  gameCode: string;
  playerId: string;
  /** Zone/server for games that need it (Mobile Legends: numeric server id). */
  server?: string;
}

export interface PlayerLookupResult {
  found: boolean;
  nickname?: string;
  provider: string;
}

/** Read-only upstream account snapshot (e.g. the Shop2Topup reseller balance). */
export interface UpstreamAccount {
  provider: string;
  balance?: string;
  currency?: string;
}

export class UpstreamError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  readonly provider: string;

  constructor(provider: string, code: string, message: string, retryable: boolean, options: { cause?: unknown } = {}) {
    super(message, options);
    this.name = 'UpstreamError';
    this.provider = provider;
    this.code = code;
    this.retryable = retryable;
  }
}

export interface TopupProvider {
  readonly code: string;
  listProducts(): Promise<NormalizedProduct[]>;
  createTopup(input: CreateTopupInput): Promise<TopupCreationResult>;
  getTopupStatus(upstreamOrderId: string): Promise<TopupStatusResult>;
  /** Some upstreams can validate a player ID as part of the top-up API. */
  validatePlayer?(input: PlayerLookupInput): Promise<{ found: boolean; nickname?: string }>;
  /** Read-only account snapshot when the upstream exposes one. */
  getAccount?(): Promise<UpstreamAccount>;
}

export interface PlayerLookupProvider {
  readonly code: string;
  lookupPlayer(input: PlayerLookupInput): Promise<PlayerLookupResult>;
}
