import { Injectable } from '@nestjs/common';
import { UpstreamNetworkError, fetchJson, recordOf, stringOf } from '../http';
import { PlayerLookupInput, PlayerLookupProvider, PlayerLookupResult, UpstreamError } from '../types';

const PROVIDER = 'NEFERBYTE';

/**
 * Neferbyte Game ID Checker adapter.
 * Contract: https://neferbyte.com/docs/
 *   GET {base}/game-id-checker/{slug}/{id}[/{server}]
 *   header: x-api-key
 *   success: { success: true, data: { game, userId, username } }
 *   failure: { error: true, msg }  (often with HTTP 200, so branch on `success`)
 */
@Injectable()
export class NeferbyteClient implements PlayerLookupProvider {
  readonly code = PROVIDER;
  private readonly baseUrl: string;

  constructor(
    baseUrl: string,
    private readonly apiKey: string,
    private readonly timeoutMs = 8_000,
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  async lookupPlayer(input: PlayerLookupInput): Promise<PlayerLookupResult> {
    const slug = SLUGS[normalizeGameCode(input.gameCode)];
    if (!slug) {
      // The game is not covered by this API: fail over instead of claiming the player is absent.
      throw new UpstreamError(PROVIDER, 'UNSUPPORTED_GAME', `Neferbyte has no endpoint for ${input.gameCode}`, false);
    }
    if (REQUIRES_SERVER.has(slug) && !input.server) {
      throw new UpstreamError(PROVIDER, 'MISSING_SERVER', `Game ${input.gameCode} requires a server/zone`, false);
    }

    const path = [slug, encodePath(input.playerId), input.server ? encodePath(input.server) : undefined]
      .filter((segment): segment is string => segment !== undefined)
      .join('/');

    let body: unknown;
    try {
      const response = await fetchJson(PROVIDER, `${this.baseUrl}/game-id-checker/${path}`, {
        method: 'GET',
        headers: { 'x-api-key': this.apiKey, Accept: 'application/json' },
        timeoutMs: this.timeoutMs,
      });
      body = response.body;
    } catch (error) {
      throw translateError(error);
    }

    const envelope = recordOf(body);
    if (envelope?.success === true) {
      const data = recordOf(envelope.data);
      const nickname = stringOf(data, 'username');
      return { found: nickname !== undefined, nickname, provider: PROVIDER };
    }

    const message = stringOf(envelope, 'msg') ?? '';
    if (isNotFound(message)) return { found: false, provider: PROVIDER };
    throw classifyError(message);
  }
}

/** Documented slugs (32 games), keyed by our internal game code. */
const SLUGS: Record<string, string> = {
  MOBILE_LEGENDS: 'mobile-legends', // requires the numeric server/zone id
  // Global Garena route: the SEA-only `free-fire` slug does not cover our market.
  FREE_FIRE: 'ff-global',
  FF_GLOBAL: 'ff-global',
  BGMI: 'bgmi',
  PUBG_MOBILE: 'pubgm-global',
  PUBG_MOBILE_LITE: 'pubgm-lite',
  CALL_OF_DUTY_MOBILE: 'cod-mobile',
  HONOR_OF_KINGS: 'honor-of-kings',
  ARENA_OF_VALOR: 'arena-of-valor',
  BLOOD_STRIKE: 'blood-strike',
  ARENA_BREAKOUT: 'arena-breakout',
  POKEMON_UNITE: 'pokemonunite',
  GENSHIN_IMPACT: 'genshin',
  MU_DEVILS_AWAKEN: 'mu-devils-awaken',
  MU_ORIGIN_3: 'mu-origin-3',
  DRAGON_RAJA: 'dragon-raja',
  LIFEAFTER: 'lifeafter',
  OPM_THE_STRONGEST: 'opm-the-strongest',
  METAL_SLUG: 'metal-slug',
  REVELATION: 'revelation',
  NIKKE: 'gov-nikke',
  EGGY_PARTY: 'eggy-party',
  TOM_AND_JERRY_CHASE: 'tom-and-jerry-chase',
  TOM_JERRY_CHASE: 'tom-and-jerry-chase',
  WHITEOUT_SURVIVAL: 'whiteoutsurvival',
  ACE_RACER: 'ace-racer',
  SPEED_DRIFTERS: 'speed-drifters',
  MAGIC_CHESS_GO_GO: 'mcgg',
  MCGG: 'mcgg',
  DELTA_FORCE_MOBILE: 'dfm',
  DFM: 'dfm',
  TEEN_PATTI_GOLD: 'teen-patti-gold',
  JAWAKER: 'jawaker',
  BIGO_LIVE: 'bigo-live',
  POPPO_LIVE: 'poppo',
  POPPO: 'poppo',
  TUMILE: 'tumile',
  LIVU: 'livu',
  HIGGS_DOMINO: 'higgs-domino',
  MIXU: 'mixu',
  HIYA: 'hiya',
};

const REQUIRES_SERVER = new Set(['mobile-legends']);

function normalizeGameCode(value: string): string {
  return value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function encodePath(segment: string): string {
  return encodeURIComponent(segment.trim());
}

function isNotFound(message: string): boolean {
  return /can't find a username|id doesn't exist/i.test(message);
}

function classifyError(message: string): UpstreamError {
  if (/daily limit|rate limit/i.test(message)) {
    return new UpstreamError(PROVIDER, 'RATE_LIMITED', message, true);
  }
  if (/maintenance|temporarily/i.test(message)) {
    return new UpstreamError(PROVIDER, 'UNAVAILABLE', message, true);
  }
  if (/api.key|authentication|subscription/i.test(message)) {
    return new UpstreamError(PROVIDER, 'UNAUTHORIZED', message, false);
  }
  if (/field is required|must contain only numbers|valid tags/i.test(message)) {
    return new UpstreamError(PROVIDER, 'INVALID_REQUEST', message, false);
  }
  // Unknown error: an absence was not confirmed, so it must not be cached as "not found".
  return new UpstreamError(PROVIDER, 'UPSTREAM_ERROR', message || 'Neferbyte lookup failed', true);
}

function translateError(error: unknown): UpstreamError {
  if (error instanceof UpstreamNetworkError) {
    const message = stringOf(recordOf(error.body), 'msg');
    if (message) {
      const classified = classifyError(message);
      return new UpstreamError(PROVIDER, classified.code, classified.message, classified.retryable, { cause: error });
    }
  }
  return error instanceof UpstreamError
    ? error
    : new UpstreamError(PROVIDER, 'UPSTREAM_ERROR', String(error), true, { cause: error });
}
