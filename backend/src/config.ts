import 'dotenv/config';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: required('DATABASE_URL'),
  redisUrl: required('REDIS_URL'),
  jwtSecret: required('JWT_SECRET'),
  webhookSecret: required('WEBHOOK_SECRET'),
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:3000',
  apiBaseUrl: process.env.API_BASE_URL ?? '',
  allowTestClock: process.env.ALLOW_TEST_CLOCK === '1',
  holdRateLimitPerMinute: Number(process.env.HOLD_RATE_LIMIT_PER_MINUTE ?? 10),
  seed: {
    customerEmail: process.env.SEED_CUSTOMER_EMAIL ?? '',
    customerPassword: process.env.SEED_CUSTOMER_PASSWORD ?? '',
    organizerEmail: process.env.SEED_ORGANIZER_EMAIL ?? '',
    organizerPassword: process.env.SEED_ORGANIZER_PASSWORD ?? '',
  },
};
