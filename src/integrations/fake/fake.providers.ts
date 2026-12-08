import { Injectable } from '@nestjs/common';
import {
  CreateTopupInput,
  NormalizedProduct,
  PlayerLookupInput,
  PlayerLookupProvider,
  PlayerLookupResult,
  TopupCreationResult,
  TopupProvider,
  TopupStatusResult,
  UpstreamAccount,
  UpstreamError,
} from '../types';

const GAMES = [
  {
    code: 'FREE_FIRE',
    name: 'Free Fire',
    denominations: [
      { id: 'ff-100', name: '100 Diamonds', price: '0.85' },
      { id: 'ff-310', name: '310 Diamonds', price: '2.40' },
      { id: 'ff-520', name: '520 Diamonds', price: '3.90' },
    ],
  },
  {
    code: 'MOBILE_LEGENDS',
    name: 'Mobile Legends',
    denominations: [
      { id: 'ml-86', name: '86 Diamonds', price: '0.95' },
      { id: 'ml-172', name: '172 Diamonds', price: '1.85' },
    ],
  },
  {
    code: 'PUBG_MOBILE',
    name: 'PUBG Mobile',
    denominations: [
      { id: 'pubg-60', name: '60 UC', price: '0.90' },
      { id: 'pubg-325', name: '325 UC', price: '4.50' },
    ],
  },
];

/**
 * Deterministic fake upstream used when INTEGRATIONS_MODE=fake.
 * Player ids containing "invalid" are rejected, "pending" stays pending.
 */
@Injectable()
export class FakeShop2Topup implements TopupProvider {
  readonly code = 'SHOP2TOPUP';

  async listProducts(): Promise<NormalizedProduct[]> {
    return GAMES.flatMap((game) =>
      game.denominations.map((denomination) => ({
        upstream: this.code,
        externalId: denomination.id,
        gameCode: game.code,
        name: `${game.name} - ${denomination.name}`,
        currency: 'USD',
        price: denomination.price,
        minQuantity: 1,
        maxQuantity: 1,
        available: true,
      })),
    );
  }

  async createTopup(input: CreateTopupInput): Promise<TopupCreationResult> {
    const upstreamOrderId = `fake_${input.orderId}`;
    const player = input.playerId.toLowerCase();
    if (player.includes('price')) {
      throw new UpstreamError(this.code, 'PRICE_INCREASED', 'Price has increased beyond expected', false);
    }
    if (player.includes('fail')) {
      return {
        upstreamOrderId,
        status: 'failed',
        failureCode: 'PLAYER_NOT_FOUND',
        failureMessage: 'Fake provider rejected the player id',
      };
    }
    if (player.includes('partial')) {
      return {
        upstreamOrderId,
        status: 'partial',
        failureCode: 'PARTIALLY_REFUNDED',
        failureMessage: 'Fake provider delivered part of the order',
      };
    }
    if (player.includes('refund')) {
      return { upstreamOrderId, status: 'refunded', failureCode: 'REFUNDED', failureMessage: 'Fake provider refunded' };
    }
    if (player.includes('pending')) {
      return { upstreamOrderId, status: 'pending' };
    }
    return { upstreamOrderId, status: 'success' };
  }

  async getTopupStatus(upstreamOrderId: string): Promise<TopupStatusResult> {
    // Tests encode the desired terminal outcome in the order id.
    if (upstreamOrderId.includes('partial')) return { upstreamOrderId, status: 'partial' };
    if (upstreamOrderId.includes('refund')) return { upstreamOrderId, status: 'refunded' };
    return { upstreamOrderId, status: 'success' };
  }

  async getAccount(): Promise<UpstreamAccount> {
    return { provider: this.code, balance: '1000.000000', currency: 'USD' };
  }

  async validatePlayer(input: PlayerLookupInput): Promise<{ found: boolean; nickname?: string }> {
    return this.lookup(input);
  }

  /** Also usable as a fallback player-lookup provider in fake mode. */
  async lookupPlayer(input: PlayerLookupInput): Promise<PlayerLookupResult> {
    const result = this.lookup(input);
    return { ...result, provider: this.code };
  }

  private lookup(input: PlayerLookupInput): { found: boolean; nickname?: string } {
    if (input.playerId.toLowerCase().includes('invalid') || input.playerId.length < 4) {
      return { found: false };
    }
    return { found: true, nickname: `Player ${input.playerId.slice(-4)}` };
  }
}

@Injectable()
export class FakeNeferbyte implements PlayerLookupProvider {
  readonly code = 'NEFERBYTE';

  async lookupPlayer(input: PlayerLookupInput): Promise<PlayerLookupResult> {
    if (input.playerId.toLowerCase().includes('invalid') || input.playerId.length < 4) {
      return { found: false, provider: this.code };
    }
    return { found: true, nickname: `Player ${input.playerId.slice(-4)}`, provider: this.code };
  }
}

export const FAKE_GAMES = GAMES;
