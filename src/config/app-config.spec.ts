import { loadConfig } from './app-config';

const productionEnv: NodeJS.ProcessEnv = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://user:pass@db:5432/fondeo',
  REDIS_URL: 'redis://redis:6379',
  API_KEY_PEPPER: 'a'.repeat(40),
  CACHE_DRIVER: 'redis',
  QUEUE_DRIVER: 'bullmq',
  INTEGRATIONS_MODE: 'live',
  SHOP2TOPUP_BASE_URL: 'https://shop2topup.example',
  SHOP2TOPUP_API_KEY: 'shop-key',
  SHOP2TOPUP_WEBHOOK_SECRET: 'shop-secret',
  NEFERBYTE_BASE_URL: 'https://neferbyte.example',
  NEFERBYTE_API_KEY: 'nefer-key',
  MAIL_PROVIDER: 'resend',
  RESEND_API_KEY: 're_test',
  BILLING_PROVIDER: 'polar',
  POLAR_ACCESS_TOKEN: 'polar-token',
  POLAR_WEBHOOK_SECRET: 'polar-secret',
  REGISTRATION_MODE: 'invite',
};

describe('loadConfig', () => {
  it('accepts a complete production configuration', () => {
    const config = loadConfig(productionEnv);
    expect(config.isProduction).toBe(true);
    expect(config.integrationsMode).toBe('live');
    expect(config.cacheDriver).toBe('redis');
    expect(config.mailProvider).toBe('resend');
    expect(config.docsEnabled).toBe(false);
  });

  it('refuses to boot without an explicit NODE_ENV', () => {
    expect(() => loadConfig({ DATABASE_URL: 'postgresql://user:pass@db:5432/fondeo' })).toThrow(/NODE_ENV/);
  });

  it('refuses fake integrations in production', () => {
    expect(() => loadConfig({ ...productionEnv, INTEGRATIONS_MODE: 'fake' })).toThrow(/INTEGRATIONS_MODE/);
  });

  it('refuses in-memory cache/queue drivers in production', () => {
    expect(() => loadConfig({ ...productionEnv, CACHE_DRIVER: 'memory' })).toThrow(/CACHE_DRIVER/);
    expect(() => loadConfig({ ...productionEnv, QUEUE_DRIVER: 'memory' })).toThrow(/QUEUE_DRIVER/);
  });

  it('refuses the console mail adapter in production', () => {
    expect(() => loadConfig({ ...productionEnv, MAIL_PROVIDER: 'console', RESEND_API_KEY: undefined })).toThrow(
      /MAIL_PROVIDER/,
    );
  });

  it('requires the billing webhook secret in production', () => {
    expect(() => loadConfig({ ...productionEnv, POLAR_WEBHOOK_SECRET: undefined })).toThrow(/POLAR_ACCESS_TOKEN/);
  });

  it('boots in production with manual billing and no provider credentials', () => {
    const config = loadConfig({
      ...productionEnv,
      BILLING_PROVIDER: 'manual',
      POLAR_ACCESS_TOKEN: undefined,
      POLAR_WEBHOOK_SECRET: undefined,
    });
    expect(config.billingProvider).toBe('manual');
  });

it('counts trusted proxy hops, defaulting to zero', () => {
    const base = { NODE_ENV: 'test' as const, DATABASE_URL: 'postgresql://user:pass@localhost:5432/fondeo' };
    expect(loadConfig(base).trustProxyHops).toBe(0);
    expect(loadConfig({ ...base, TRUST_PROXY_HOPS: '2' }).trustProxyHops).toBe(2);
    // The legacy boolean is still honoured as one hop, and the explicit value wins.
    expect(loadConfig({ ...base, TRUST_PROXY: 'true' }).trustProxyHops).toBe(1);
    expect(loadConfig({ ...base, TRUST_PROXY: 'true', TRUST_PROXY_HOPS: '3' }).trustProxyHops).toBe(3);
  });

  it('refuses open registration in production', () => {
    expect(() => loadConfig({ ...productionEnv, REGISTRATION_MODE: 'open' })).toThrow(/REGISTRATION_MODE/);
  });

  it('defaults registration to open outside production', () => {
    const config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/fondeo',
    });
    expect(config.registrationMode).toBe('open');
  });

  it('enables docs by default outside production', () => {
    const config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/fondeo',
    });
    expect(config.docsEnabled).toBe(true);
    expect(config.integrationsMode).toBe('fake');
  });
});
