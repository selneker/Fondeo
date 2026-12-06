import { UpstreamError } from './types';

export async function fetchJson(
  provider: string,
  url: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<{ status: number; body: unknown }> {
  const { timeoutMs = 10_000, ...requestInit } = init;
  let response: Response;
  try {
    response = await fetch(url, { ...requestInit, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // Network errors and timeouts are retryable.
    const retryable = true;
    throw new UpstreamNetworkError(provider, `Network error calling ${provider}: ${message}`, retryable, error);
  }

  const text = await response.text();
  let body: unknown = null;
  if (text.length > 0) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }

  if (!response.ok) {
    const retryable = response.status >= 500 || response.status === 429 || response.status === 408;
    throw new UpstreamNetworkError(
      provider,
      `${provider} responded ${response.status}`,
      retryable,
      { status: response.status, body },
    );
  }

  return { status: response.status, body };
}

/** Upstream HTTP failure carrying the HTTP status and raw payload. */
export class UpstreamNetworkError extends UpstreamError {
  readonly httpStatus?: number;
  readonly body?: unknown;

  constructor(
    provider: string,
    message: string,
    retryable: boolean,
    raw: unknown,
  ) {
    super(provider, 'UPSTREAM_HTTP_ERROR', message, retryable);
    const details = raw as { status?: number; body?: unknown };
    this.httpStatus = typeof details?.status === 'number' ? details.status : undefined;
    this.body = details?.body;
  }
}

export function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function stringOf(record: Record<string, unknown> | undefined, ...keys: string[]): string | undefined {
  if (!record) return undefined;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.length > 0) return value;
    if (typeof value === 'number') return String(value);
  }
  return undefined;
}

export function numberOf(record: Record<string, unknown> | undefined, ...keys: string[]): number | undefined {
  if (!record) return undefined;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
  }
  return undefined;
}

export function booleanOf(record: Record<string, unknown> | undefined, ...keys: string[]): boolean | undefined {
  if (!record) return undefined;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'boolean') return value;
    if (value === 'true') return true;
    if (value === 'false') return false;
  }
  return undefined;
}

export function arrayOf(value: unknown, ...keys: string[]): unknown[] | undefined {
  if (Array.isArray(value)) return value;
  const record = recordOf(value);
  if (!record) return undefined;
  for (const key of keys) {
    if (Array.isArray(record[key])) return record[key] as unknown[];
  }
  return undefined;
}

