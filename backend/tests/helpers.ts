import { randomUUID } from 'node:crypto';
import { config } from '../src/config';
import { createToken, hashPassword, UserRole } from '../src/lib/auth';
import { closePool, pool, withTransaction } from '../src/lib/db';
import { closeRedis, redis } from '../src/lib/redis';
import { signWebhook } from '../src/lib/webhook';
import { startServer, RunningServer } from '../src/index';
import { resetAndSeed, SeededEvent } from '../src/services/seed';

let server: RunningServer | null = null;
export let baseUrl = '';

export async function startTestServer(): Promise<void> {
  server = await startServer(0);
  baseUrl = `http://127.0.0.1:${server.port}`;
}

export async function stopTestServer(): Promise<void> {
  if (server) await server.close();
  server = null;
  await closePool();
  await closeRedis();
}

export const seedOptions = {
  customerEmail: config.seed.customerEmail,
  customerPassword: config.seed.customerPassword,
  organizerEmail: config.seed.organizerEmail,
  organizerPassword: config.seed.organizerPassword,
};

export async function resetTest(): Promise<SeededEvent> {
  const seeded = await resetAndSeed(seedOptions);
  await redis.flushDb();
  return seeded;
}

export function tokenFor(id: number, email: string, role: UserRole): string {
  return createToken({ id, email, role });
}

export function seededTokens(seeded: SeededEvent): { customer: string; organizer: string } {
  return {
    customer: tokenFor(seeded.customerId, seedOptions.customerEmail, 'customer'),
    organizer: tokenFor(seeded.organizerId, seedOptions.organizerEmail, 'organizer'),
  };
}

let customerCounter = 0;

export async function createCustomers(
  count: number,
  prefix = 'user',
): Promise<Array<{ id: number; email: string; token: string }>> {
  const passwordHash = hashPassword('password123');
  const users: Array<{ id: number; email: string; token: string }> = [];
  for (let i = 0; i < count; i += 1) {
    customerCounter += 1;
    const email = `${prefix}-${customerCounter}@test.local`;
    const result = await pool.query<{ id: number }>(
      `INSERT INTO users (email, name, password_hash, role, created_at)
       VALUES ($1, $2, $3, 'customer', now()) RETURNING id`,
      [email, `Test ${prefix} ${customerCounter}`, passwordHash],
    );
    const id = result.rows[0].id;
    users.push({ id, email, token: tokenFor(id, email, 'customer') });
  }
  return users;
}

export interface ApiResult {
  status: number;
  body: any;
}

export async function api(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    headers?: Record<string, string>;
    now?: Date | string;
  } = {},
): Promise<ApiResult> {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.now) headers['x-test-now'] = new Date(options.now).toISOString();
  let body: string | undefined;
  if (options.body !== undefined) {
    headers['content-type'] = headers['content-type'] ?? 'application/json';
    body = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
  }
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body,
  });
  const text = await response.text();
  let parsed: any = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Keep plain text for malformed responses.
  }
  return { status: response.status, body: parsed };
}

export async function holdSeats(
  token: string,
  seats: string[],
  options: {
    eventId?: number;
    couponCode?: string;
    idempotencyKey?: string;
    now?: Date | string;
  } = {},
): Promise<ApiResult> {
  return api('/holds', {
    method: 'POST',
    token,
    now: options.now,
    headers: { 'idempotency-key': options.idempotencyKey ?? `hold-${randomUUID()}` },
    body: {
      eventId: options.eventId ?? 1,
      seats,
      ...(options.couponCode ? { couponCode: options.couponCode } : {}),
    },
  });
}

export async function createPayment(
  bookingId: number,
  token: string,
  now?: Date | string,
): Promise<ApiResult> {
  return api(`/bookings/${bookingId}/payments`, {
    method: 'POST',
    token,
    now,
    body: {},
  });
}

export async function sendWebhook(
  body: Record<string, unknown>,
  options: {
    rawBody?: string;
    secret?: string;
    timestamp?: string;
    signature?: string;
    now?: Date | string;
  } = {},
): Promise<ApiResult> {
  const rawBody = options.rawBody ?? JSON.stringify(body);
  const nowDate = options.now ? new Date(options.now) : new Date();
  const timestamp = options.timestamp ?? String(Math.floor(nowDate.getTime() / 1000));
  const signature =
    options.signature ?? signWebhook(timestamp, rawBody, options.secret ?? config.webhookSecret);
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-timestamp': timestamp,
    'x-signature': signature,
  };
  if (options.now) headers['x-test-now'] = nowDate.toISOString();
  const response = await fetch(`${baseUrl}/webhooks/payment`, {
    method: 'POST',
    headers,
    body: rawBody,
  });
  const text = await response.text();
  let parsed: any = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Keep the raw text.
  }
  return { status: response.status, body: parsed };
}

export async function succeedPayment(
  payment: { paymentRef: string; amountBdt: number },
  options: { now?: Date | string; eventId?: string; amount?: number } = {},
): Promise<ApiResult> {
  return sendWebhook(
    {
      event_id: options.eventId ?? `evt_${randomUUID()}`,
      type: 'payment.succeeded',
      payment_ref: payment.paymentRef,
      amount: options.amount ?? payment.amountBdt,
    },
    { now: options.now },
  );
}

export async function createPaidBooking(
  seats: string[],
  options: {
    token: string;
    now?: Date | string;
    couponCode?: string;
    idempotencyKey?: string;
    paymentEventId?: string;
  },
): Promise<{
  booking: any;
  payment: { paymentRef: string; amountBdt: number; bookingId: number };
  paymentWebhook: ApiResult;
}> {
  const held = await holdSeats(options.token, seats, {
    now: options.now,
    couponCode: options.couponCode,
    idempotencyKey: options.idempotencyKey,
  });
  if (held.status !== 201) {
    throw new Error(`Setup hold failed: ${held.status} ${JSON.stringify(held.body)}`);
  }
  const bookingId = held.body.booking.id as number;
  const paymentResult = await createPayment(bookingId, options.token, options.now);
  if (paymentResult.status !== 201) {
    throw new Error(`Setup payment failed: ${paymentResult.status} ${JSON.stringify(paymentResult.body)}`);
  }
  const payment = paymentResult.body.payment;
  const webhook = await succeedPayment(payment, {
    now: options.now,
    eventId: options.paymentEventId,
  });
  if (webhook.status !== 200 || webhook.body.outcome !== 'processed') {
    throw new Error(`Setup webhook failed: ${webhook.status} ${JSON.stringify(webhook.body)}`);
  }
  const fetched = await api(`/bookings/${bookingId}`, { token: options.token, now: options.now });
  return { booking: fetched.body.booking, payment, paymentWebhook: webhook };
}

// Test setup helper for states that normal booking rules do not let us reach
// (for example F-1 and F-3 sold with F-2 in between already lonely).
export async function seedSoldSeats(customerId: number, labels: string[]): Promise<void> {
  await withTransaction(async (client) => {
    const seats = await client.query<{
      id: number;
      label: string;
      row_label: string;
      seat_number: number;
      section_id: number;
      price_poisha: number;
    }>(
      `SELECT s.id, s.label, s.row_label, s.seat_number, s.section_id, sec.price_poisha
       FROM seats s JOIN sections sec ON sec.id = s.section_id
       WHERE s.event_id = 1 AND s.label = ANY($1::text[])`,
      [labels],
    );
    if (seats.rows.length !== labels.length) throw new Error('seedSoldSeats: unknown label');
    const gross = seats.rows.reduce((sum, seat) => sum + seat.price_poisha, 0);
    const booking = await client.query<{ id: number }>(
      `INSERT INTO bookings (
         user_id, event_id, status, idempotency_key, coupon_code, pricing_at, hold_expires_at,
         gross_poisha, early_bird_poisha, subtotal_poisha, group_discount_poisha,
         coupon_discount_poisha, discount_poisha, discount_kind, service_fee_poisha,
         vat_poisha, payable_poisha, payable_bdt, created_at, paid_at
       ) VALUES ($1,1,'paid',$2,NULL,now(),now(),$3,0,$3,0,0,0,NULL,0,0,$3,$4,now(),now())
       RETURNING id`,
      [customerId, `seeded-${randomUUID()}`, gross, Math.round(gross / 100)],
    );
    const bookingId = booking.rows[0].id;
    for (const seat of seats.rows) {
      await client.query(
        `INSERT INTO booking_seats (
           booking_id, seat_id, event_id, section_id, seat_label, row_label, seat_number,
           price_poisha, early_bird_poisha, net_poisha
         ) VALUES ($1,$2,1,$3,$4,$5,$6,$7,0,$7)`,
        [
          bookingId,
          seat.id,
          seat.section_id,
          seat.label,
          seat.row_label,
          seat.seat_number,
          seat.price_poisha,
        ],
      );
      await client.query(
        `INSERT INTO seat_claims (seat_id, event_id, section_id, booking_id, kind, expires_at, created_at)
         VALUES ($1,1,$2,$3,'sold',NULL,now())`,
        [seat.id, seat.section_id, bookingId],
      );
    }
  });
}

export async function countRows(table: string, where = 'TRUE', params: unknown[] = []): Promise<number> {
  const allowed = new Set([
    'users',
    'events',
    'sections',
    'seats',
    'bookings',
    'booking_seats',
    'seat_claims',
    'payments',
    'webhooks',
    'tickets',
    'refunds',
    'jobs',
  ]);
  if (!allowed.has(table)) throw new Error(`countRows: unknown table ${table}`);
  const result = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM ${table} WHERE ${where}`,
    params,
  );
  return result.rows[0].count;
}
