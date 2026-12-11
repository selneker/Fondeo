import { z } from 'zod';

const optionalString = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value === '' ? undefined : value));

const envInt = (defaultValue: number, min = 1) =>
  z.coerce.number().int().min(min).default(defaultValue);

const optionalBoolean = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((value) => {
    if (value === undefined) return undefined;
    return value === true || value === 'true' || value === '1';
  });

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']),
    PORT: envInt(3000),
    APP_URL: z.string().url().default('http://localhost:3000'),
    PANEL_URL: z.string().url().default('http://localhost:5173'),
    CORS_ORIGINS: z.string().default('http://localhost:5173'),
    // Number of reverse proxies in front of the app (Cloudflare Tunnel, Railway edge…).
    // 0 = trust no proxy. `TRUST_PROXY=true` is kept as a deprecated alias for 1.
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).optional(),
    TRUST_PROXY: optionalBoolean,
    LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),

    // Shared secret marking traffic that went through the Cloudflare Worker. When set,
    // requests hitting the Render origin directly (*.onrender.com) are refused.
    ORIGIN_TOKEN: optionalString,

    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    REDIS_URL: optionalString,
    CACHE_DRIVER: z.enum(['memory', 'redis']).default('memory'),
    QUEUE_DRIVER: z.enum(['memory', 'bullmq']).default('memory'),

    SESSION_COOKIE_NAME: z.string().default('fondeo_session'),
    SESSION_TTL_DAYS: envInt(30),
    // Beta is invite-only. Production refuses to boot with `open`; dev/test default to open.
    REGISTRATION_MODE: z.enum(['invite', 'open']).default('open'),
    API_KEY_PEPPER: z.string().default('dev-only-pepper-change-me-please'),
    COOKIE_SECURE: z.optional(z.union([z.boolean(), z.string()])).transform((value) => {
      if (value === undefined) return undefined;
      return value === true || value === 'true' || value === '1';
    }),

    INTEGRATIONS_MODE: z.enum(['live', 'fake']).default('fake'),
    SHOP2TOPUP_BASE_URL: optionalString,
    SHOP2TOPUP_API_KEY: optionalString,
    SHOP2TOPUP_WEBHOOK_SECRET: optionalString,
    NEFERBYTE_BASE_URL: optionalString,
    NEFERBYTE_API_KEY: optionalString,
    PLAYER_CHECK_CACHE_TTL_SECONDS: envInt(86_400),
    // Shared secret of the SMS forwarder app on the dedicated phone; empty disables the
    // deposit webhook. Optional comma-separated source IP allowlist (empty = any IP).
    SMS_GATEWAY_SECRET: optionalString,
    SMS_GATEWAY_IP_ALLOWLIST: optionalString,
    // Raw SMS (numbers, names) is kept only this long, then its payload is redacted.
    SMS_RETENTION_DAYS: envInt(30),
    // Deposit destinations shown in the panel. No address is ever hard-coded in the HTML.
    DEPOSIT_USDT_BEP20_ADDRESS: optionalString,
    DEPOSIT_MVOLA_NUMBER: optionalString,
    DEPOSIT_ORANGE_NUMBER: optionalString,

    // `manual` needs no provider credentials: an administrator activates subscriptions.
    BILLING_PROVIDER: z.enum(['polar', 'lemonsqueezy', 'manual']).default('polar'),
    POLAR_ACCESS_TOKEN: optionalString,
    POLAR_WEBHOOK_SECRET: optionalString,
    POLAR_PRODUCT_STARTER_MONTHLY: optionalString,
    POLAR_PRODUCT_STARTER_YEARLY: optionalString,
    POLAR_PRODUCT_PRO_MONTHLY: optionalString,
    POLAR_PRODUCT_PRO_YEARLY: optionalString,
    LEMONSQUEEZY_API_KEY: optionalString,
    LEMONSQUEEZY_STORE_ID: optionalString,
    LEMONSQUEEZY_WEBHOOK_SECRET: optionalString,
    LEMONSQUEEZY_VARIANT_STARTER_MONTHLY: optionalString,
    LEMONSQUEEZY_VARIANT_STARTER_YEARLY: optionalString,
    LEMONSQUEEZY_VARIANT_PRO_MONTHLY: optionalString,
    LEMONSQUEEZY_VARIANT_PRO_YEARLY: optionalString,

    SENTRY_DSN: optionalString,
    SENTRY_ENVIRONMENT: z.string().default('development'),
    QUOTA_SOFT_LIMIT_RATIO: z.coerce.number().min(0.1).max(1).default(0.8),
    ORDER_MAX_ATTEMPTS: envInt(5),
    // Beta cap: one unit per order (partial delivery needs at least two units).
    ORDER_MAX_QUANTITY: z.coerce.number().int().min(1).max(100).default(1),
    // The upstream cancels an unfinished order after 20 min (confirmed by the
    // founder; not in its public docs). Keep it configurable and never refund
    // without a terminal `refunded`. Local wait = provider expiry + margin.
    ORDER_PROVIDER_EXPIRY_MINUTES: envInt(20),
    ORDER_EXPIRY_MARGIN_MINUTES: z.coerce.number().int().min(0).default(5),
    // Orders stuck longer than this in PENDING/PROCESSING are reconciled.
    ORDER_STUCK_MINUTES: envInt(10),
    // How often the reconciliation sweep runs. >= autosuspend window, see .env.example.
    ORDER_RECONCILE_INTERVAL_MINUTES: envInt(60, 5),

    MAIL_PROVIDER: z.enum(['console', 'resend']).default('console'),
    RESEND_API_KEY: optionalString,
    MAIL_FROM: z.string().default('Fondeo <no-reply@fondeo.store>'),
    // Off by default: automated waitlist prospection starts only once Resend is verified.
    PROSPECTION_ENABLED: optionalBoolean,
    ENABLE_API_DOCS: optionalBoolean,
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      if (env.API_KEY_PEPPER.length < 32 || env.API_KEY_PEPPER.startsWith('dev-only')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['API_KEY_PEPPER'],
          message: 'must be a random value of at least 32 characters in production',
        });
      }
      if (!env.REDIS_URL) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['REDIS_URL'],
          message: 'is required in production (cache and queues)',
        });
      }
      // Fake upstreams and in-memory drivers would let anyone forge state or silently
      // break rate limits across instances: refuse them in production.
      if (env.INTEGRATIONS_MODE !== 'live') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['INTEGRATIONS_MODE'],
          message: 'must be "live" in production',
        });
      }
      if (env.CACHE_DRIVER !== 'redis') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CACHE_DRIVER'],
          message: 'must be "redis" in production',
        });
      }
      if (env.QUEUE_DRIVER !== 'bullmq') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['QUEUE_DRIVER'],
          message: 'must be "bullmq" in production',
        });
      }
      if (env.MAIL_PROVIDER !== 'resend' || !env.RESEND_API_KEY) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['MAIL_PROVIDER'],
          message: 'must be "resend" with RESEND_API_KEY in production (verification emails are required)',
        });
      }
      // The beta only accepts invited resellers; `open` would let anyone create an account.
      if (env.REGISTRATION_MODE !== 'invite') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['REGISTRATION_MODE'],
          message: 'must be "invite" in production',
        });
      }
      if (env.BILLING_PROVIDER === 'polar' && (!env.POLAR_ACCESS_TOKEN || !env.POLAR_WEBHOOK_SECRET)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['POLAR_ACCESS_TOKEN'],
          message: 'POLAR_ACCESS_TOKEN and POLAR_WEBHOOK_SECRET are required in production',
        });
      }
      if (
        env.BILLING_PROVIDER === 'lemonsqueezy' &&
        (!env.LEMONSQUEEZY_API_KEY || !env.LEMONSQUEEZY_STORE_ID || !env.LEMONSQUEEZY_WEBHOOK_SECRET)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['LEMONSQUEEZY_API_KEY'],
          message: 'Lemon Squeezy API key, store id and webhook secret are required in production',
        });
      }
    }
    if (env.CACHE_DRIVER === 'redis' && !env.REDIS_URL) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['REDIS_URL'],
        message: 'is required when CACHE_DRIVER=redis',
      });
    }
    if (env.QUEUE_DRIVER === 'bullmq' && !env.REDIS_URL) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['REDIS_URL'],
        message: 'is required when QUEUE_DRIVER=bullmq',
      });
    }
    if (env.INTEGRATIONS_MODE === 'live') {
      const required: Array<keyof typeof env> = [
        'SHOP2TOPUP_BASE_URL',
        'SHOP2TOPUP_API_KEY',
        'SHOP2TOPUP_WEBHOOK_SECRET',
        'NEFERBYTE_BASE_URL',
        'NEFERBYTE_API_KEY',
      ];
      for (const key of required) {
        if (!env[key]) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: 'is required when INTEGRATIONS_MODE=live',
          });
        }
      }
    }
  });

export type AppConfig = Readonly<{
  nodeEnv: 'development' | 'test' | 'production';
  isProduction: boolean;
  port: number;
  appUrl: string;
  panelUrl: string;
  corsOrigins: string[];
  trustProxyHops: number;
  logLevel: string;
  originToken: string | undefined;
  databaseUrl: string;
  redisUrl: string | undefined;
  cacheDriver: 'memory' | 'redis';
  queueDriver: 'memory' | 'bullmq';
  sessionCookieName: string;
  sessionTtlDays: number;
  registrationMode: 'invite' | 'open';
  apiKeyPepper: string;
  cookieSecure: boolean;
  integrationsMode: 'live' | 'fake';
  shop2topup: { baseUrl: string | undefined; apiKey: string | undefined; webhookSecret: string | undefined };
  neferbyte: { baseUrl: string | undefined; apiKey: string | undefined };
  playerCheckCacheTtlSeconds: number;
  smsGatewaySecret: string | undefined;
  smsGatewayIpAllowlist: string[];
  smsRetentionDays: number;
  depositUsdtBep20Address: string | undefined;
  depositMvolaNumber: string | undefined;
  depositOrangeNumber: string | undefined;
  billingProvider: 'polar' | 'lemonsqueezy' | 'manual';
  polar: {
    accessToken: string | undefined;
    webhookSecret: string | undefined;
    products: Record<string, string | undefined>;
  };
  lemonsqueezy: {
    apiKey: string | undefined;
    storeId: string | undefined;
    webhookSecret: string | undefined;
    variants: Record<string, string | undefined>;
  };
  sentryDsn: string | undefined;
  sentryEnvironment: string;
  quotaSoftLimitRatio: number;
  orderMaxAttempts: number;
  orderMaxQuantity: number;
  orderProviderExpiryMinutes: number;
  orderExpiryMarginMinutes: number;
  orderStuckMinutes: number;
  orderReconcileIntervalMinutes: number;
  mailProvider: 'console' | 'resend';
  resendApiKey: string | undefined;
  mailFrom: string;
  prospectionEnabled: boolean;
  docsEnabled: boolean;
}>;

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  const env = parsed.data;
  return Object.freeze({
    nodeEnv: env.NODE_ENV,
    isProduction: env.NODE_ENV === 'production',
    port: env.PORT,
    appUrl: env.APP_URL,
    panelUrl: env.PANEL_URL,
    corsOrigins: env.CORS_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    trustProxyHops: env.TRUST_PROXY_HOPS ?? (env.TRUST_PROXY ? 1 : 0),
    logLevel: env.LOG_LEVEL,
    originToken: env.ORIGIN_TOKEN,
    databaseUrl: env.DATABASE_URL,
    redisUrl: env.REDIS_URL,
    cacheDriver: env.CACHE_DRIVER,
    queueDriver: env.QUEUE_DRIVER,
    sessionCookieName: env.SESSION_COOKIE_NAME,
    sessionTtlDays: env.SESSION_TTL_DAYS,
    registrationMode: env.REGISTRATION_MODE,
    apiKeyPepper: env.API_KEY_PEPPER,
    cookieSecure: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
    integrationsMode: env.INTEGRATIONS_MODE,
    shop2topup: {
      baseUrl: env.SHOP2TOPUP_BASE_URL,
      apiKey: env.SHOP2TOPUP_API_KEY,
      webhookSecret: env.SHOP2TOPUP_WEBHOOK_SECRET,
    },
    neferbyte: {
      baseUrl: env.NEFERBYTE_BASE_URL,
      apiKey: env.NEFERBYTE_API_KEY,
    },
    playerCheckCacheTtlSeconds: env.PLAYER_CHECK_CACHE_TTL_SECONDS,
    smsGatewaySecret: env.SMS_GATEWAY_SECRET,
    smsGatewayIpAllowlist: (env.SMS_GATEWAY_IP_ALLOWLIST ?? '')
      .split(',')
      .map((ip) => ip.trim())
      .filter(Boolean),
    smsRetentionDays: env.SMS_RETENTION_DAYS,
    depositUsdtBep20Address: env.DEPOSIT_USDT_BEP20_ADDRESS,
    depositMvolaNumber: env.DEPOSIT_MVOLA_NUMBER,
    depositOrangeNumber: env.DEPOSIT_ORANGE_NUMBER,
    billingProvider: env.BILLING_PROVIDER,
    polar: {
      accessToken: env.POLAR_ACCESS_TOKEN,
      webhookSecret: env.POLAR_WEBHOOK_SECRET,
      products: {
        'STARTER:MONTH': env.POLAR_PRODUCT_STARTER_MONTHLY,
        'STARTER:YEAR': env.POLAR_PRODUCT_STARTER_YEARLY,
        'PRO:MONTH': env.POLAR_PRODUCT_PRO_MONTHLY,
        'PRO:YEAR': env.POLAR_PRODUCT_PRO_YEARLY,
      },
    },
    lemonsqueezy: {
      apiKey: env.LEMONSQUEEZY_API_KEY,
      storeId: env.LEMONSQUEEZY_STORE_ID,
      webhookSecret: env.LEMONSQUEEZY_WEBHOOK_SECRET,
      variants: {
        'STARTER:MONTH': env.LEMONSQUEEZY_VARIANT_STARTER_MONTHLY,
        'STARTER:YEAR': env.LEMONSQUEEZY_VARIANT_STARTER_YEARLY,
        'PRO:MONTH': env.LEMONSQUEEZY_VARIANT_PRO_MONTHLY,
        'PRO:YEAR': env.LEMONSQUEEZY_VARIANT_PRO_YEARLY,
      },
    },
    sentryDsn: env.SENTRY_DSN,
    sentryEnvironment: env.SENTRY_ENVIRONMENT,
    quotaSoftLimitRatio: env.QUOTA_SOFT_LIMIT_RATIO,
    orderMaxAttempts: env.ORDER_MAX_ATTEMPTS,
    orderMaxQuantity: env.ORDER_MAX_QUANTITY,
    orderProviderExpiryMinutes: env.ORDER_PROVIDER_EXPIRY_MINUTES,
    orderExpiryMarginMinutes: env.ORDER_EXPIRY_MARGIN_MINUTES,
    orderStuckMinutes: env.ORDER_STUCK_MINUTES,
    orderReconcileIntervalMinutes: env.ORDER_RECONCILE_INTERVAL_MINUTES,
    mailProvider: env.MAIL_PROVIDER,
    resendApiKey: env.RESEND_API_KEY,
    mailFrom: env.MAIL_FROM,
    prospectionEnabled: env.PROSPECTION_ENABLED ?? false,
    // Production defaults to no public schema; opt in explicitly with ENABLE_API_DOCS=true.
    docsEnabled: env.ENABLE_API_DOCS ?? env.NODE_ENV !== 'production',
  });
}

export function planEnvKey(planCode: string, interval: 'MONTH' | 'YEAR'): string {
  return `${planCode.toUpperCase()}:${interval}`;
}
