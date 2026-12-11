const ZONES = new Set(Intl.supportedValuesOf('timeZone'));

/**
 * IANA zone name the runtime accepts. `Intl.supportedValuesOf('timeZone')` leaves
 * out `UTC`, which PostgreSQL and the schema default still use.
 */
export function isValidTimezone(value: string): boolean {
  return value === 'UTC' || ZONES.has(value);
}

/**
 * Timezone to render with. A stored value PostgreSQL does not know would make
 * `AT TIME ZONE` fail with a 500: fall back to UTC instead of breaking the dashboard.
 */
export function safeTimezone(value: string | null | undefined): string {
  return value && isValidTimezone(value) ? value : 'UTC';
}
