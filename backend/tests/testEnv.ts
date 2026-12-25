// Test-only defaults. Environment variables set by the caller (or CI) win.
process.env.NODE_ENV ??= 'test';
process.env.DATABASE_URL ??= 'postgres://postgres:postgres@localhost:5432/ticketing_test';
process.env.REDIS_URL ??= 'redis://localhost:6379';
process.env.JWT_SECRET ??= 'test_jwt_secret_change_me';
process.env.WEBHOOK_SECRET ??= 'whsec_fullstack_test';
process.env.ALLOW_TEST_CLOCK ??= '1';
process.env.HOLD_RATE_LIMIT_PER_MINUTE ??= '10000';
process.env.SEED_CUSTOMER_EMAIL ??= 'customer@example.com';
process.env.SEED_CUSTOMER_PASSWORD ??= 'password123';
process.env.SEED_ORGANIZER_EMAIL ??= 'organizer@example.com';
process.env.SEED_ORGANIZER_PASSWORD ??= 'password123';
