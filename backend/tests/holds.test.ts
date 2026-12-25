import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import './testEnv';
import { config } from '../src/config';
import { pool, query } from '../src/lib/db';
import { SeededEvent } from '../src/services/seed';
import {
  api,
  countRows,
  createCustomers,
  holdSeats,
  resetTest,
  seedSoldSeats,
  seededTokens,
  startTestServer,
  stopTestServer,
} from './helpers';

let seeded: SeededEvent;
let auth: { customer: string; organizer: string };

before(async () => {
  await startTestServer();
});

after(async () => {
  await stopTestServer();
});

beforeEach(async () => {
  seeded = await resetTest();
  auth = seededTokens(seeded);
});

function ruleIds(result: { body: any }): string[] {
  return (result.body.violations ?? []).map((item: any) => item.ruleId);
}

function violationSeats(result: { body: any }): string[] {
  return (result.body.violations ?? []).flatMap((item: any) => item.seats ?? []);
}

test('TC-01: seven seats are blocked by the max-seats rule, and all rule violations come back together', async () => {
  const seven = ['A-1', 'A-2', 'A-3', 'A-4', 'A-5', 'A-6', 'A-7'];
  const tooMany = await holdSeats(auth.customer, seven);
  assert.equal(tooMany.status, 422);
  assert.equal(tooMany.body.error, 'RULE_VIOLATION');
  assert.deepEqual(ruleIds(tooMany), ['MAX_SEATS_PER_BOOKING']);
  assert.deepEqual(tooMany.body.violations[0].seats, seven);
  assert.match(tooMany.body.violations[0].message, /at most 6 seats/);

  // Same request with a gap: too many seats AND leaves A-7 lonely. Both listed.
  const both = await holdSeats(auth.customer, [
    'A-1',
    'A-2',
    'A-3',
    'A-4',
    'A-5',
    'A-6',
    'A-8',
  ]);
  assert.equal(both.status, 422);
  assert.deepEqual(ruleIds(both).sort(), ['LONELY_SEAT', 'MAX_SEATS_PER_BOOKING']);
  const lonely = both.body.violations.find((item: any) => item.ruleId === 'LONELY_SEAT');
  assert.deepEqual(lonely.seats, ['A-7']);

  // Nothing from either rejected request was written.
  assert.equal(await countRows('bookings'), 0);
  assert.equal(await countRows('seat_claims'), 0);
});

test('TC-02: selecting C-6, C-7 after C-1..C-4 are sold leaves C-5 lonely, but C-5, C-6 is allowed', async () => {
  await seedSoldSeats(seeded.customerId, ['C-1', 'C-2', 'C-3', 'C-4']);
  const blocked = await holdSeats(auth.customer, ['C-6', 'C-7']);
  assert.equal(blocked.status, 422);
  assert.deepEqual(ruleIds(blocked), ['LONELY_SEAT']);
  assert.deepEqual(violationSeats(blocked), ['C-5']);

  const allowed = await holdSeats(auth.customer, ['C-5', 'C-6']);
  assert.equal(allowed.status, 201);
  assert.deepEqual(
    allowed.body.booking.seats.map((seat: any) => seat.label),
    ['C-5', 'C-6'],
  );
});

test('TC-03: D-2, D-3, D-5 lists both D-1 and D-4 as lonely and holds nothing', async () => {
  const result = await holdSeats(auth.customer, ['D-2', 'D-3', 'D-5']);
  assert.equal(result.status, 422);
  assert.deepEqual(ruleIds(result), ['LONELY_SEAT', 'LONELY_SEAT']);
  assert.deepEqual(violationSeats(result).sort(), ['D-1', 'D-4']);
  assert.equal(await countRows('seat_claims'), 0);
  assert.equal(await countRows('bookings'), 0);
});

test('TC-04: F-2 can be booked when F-1 and F-3 are sold because it was already lonely', async () => {
  await seedSoldSeats(seeded.customerId, ['F-1', 'F-3']);
  const result = await holdSeats(auth.customer, ['F-2']);
  assert.equal(result.status, 201);
  assert.deepEqual(result.body.booking.seats.map((seat: any) => seat.label), ['F-2']);
  assert.equal(
    await countRows('seat_claims', 'kind = $1 AND booking_id = $2', ['hold', result.body.booking.id]),
    1,
  );
});

test('TC-05: 50 parallel holds for C-1, C-2 produce one hold and 49 exact 409 answers', async () => {
  const customers = await createCustomers(50);
  const now = new Date('2027-01-02T10:00:00Z');
  const results = await Promise.all(
    customers.map((customer, index) =>
      holdSeats(customer.token, ['C-1', 'C-2'], {
        now,
        idempotencyKey: `tc05-${index}`,
      }),
    ),
  );
  const created = results.filter((result) => result.status === 201);
  const conflicts = results.filter((result) => result.status === 409);
  assert.equal(created.length, 1);
  assert.equal(conflicts.length, 49);
  assert.equal(results.filter((result) => result.status === 500).length, 0);
  for (const conflict of conflicts) {
    assert.equal(conflict.body.error, 'SEATS_TAKEN');
    assert.deepEqual(conflict.body.taken, ['C-1', 'C-2']);
  }
  assert.equal(await countRows('bookings'), 1);
  assert.equal(await countRows('seat_claims'), 2);
  assert.equal(await countRows('seat_claims', 'kind = $1', ['hold']), 2);
});

test('TC-06: 20 races between E-1,E-2 and E-4,E-5 leave one winner and never leave E-3 alone', async () => {
  const customers = await createCustomers(2);
  const base = new Date('2027-01-02T00:00:00Z');
  for (let round = 0; round < 20; round += 1) {
    const now = new Date(base.getTime() + round * 10 * 60_000);
    const [left, right] = await Promise.all([
      holdSeats(customers[0].token, ['E-1', 'E-2'], { now, idempotencyKey: `tc06-l-${round}` }),
      holdSeats(customers[1].token, ['E-4', 'E-5'], { now, idempotencyKey: `tc06-r-${round}` }),
    ]);
    const statuses = [left.status, right.status].sort();
    assert.deepEqual(statuses, [201, 422], `round ${round}: ${JSON.stringify([left.body, right.body])}`);
    const loser = left.status === 201 ? right : left;
    assert.equal(loser.body.error, 'RULE_VIOLATION');
    assert.deepEqual(ruleIds(loser), ['LONELY_SEAT']);
    assert.deepEqual(violationSeats(loser), ['E-3']);

    // E-3 is still free and is not lonely: exactly one of its neighbours is taken.
    const e3Claims = await countRows(
      'seat_claims',
      'seat_id = (SELECT id FROM seats WHERE event_id = 1 AND label = $1)',
      ['E-3'],
    );
    assert.equal(e3Claims, 0);
    const neighbours = await query<{ label: string }>(
      `SELECT s.label FROM seat_claims c JOIN seats s ON s.id = c.seat_id
       WHERE c.event_id = 1 AND s.row_label = 'E' AND s.seat_number IN (2, 4)`,
    );
    assert.equal(neighbours.rows.length, 1, `round ${round}: E-3 must not be left alone`);
  }
});

test('TC-07: 20 races between reversed C-1..C-3 selections have one winner, a 409, and no deadlock/500', async () => {
  const customers = await createCustomers(2);
  const base = new Date('2027-01-02T00:00:00Z');
  for (let round = 0; round < 20; round += 1) {
    const now = new Date(base.getTime() + round * 10 * 60_000);
    const [first, second] = await Promise.all([
      holdSeats(customers[0].token, ['C-1', 'C-2', 'C-3'], { now, idempotencyKey: `tc07-a-${round}` }),
      holdSeats(customers[1].token, ['C-3', 'C-2', 'C-1'], { now, idempotencyKey: `tc07-b-${round}` }),
    ]);
    const statuses = [first.status, second.status].sort();
    assert.deepEqual(statuses, [201, 409], `round ${round}: ${JSON.stringify([first.body, second.body])}`);
    const loser = first.status === 201 ? second : first;
    assert.equal(loser.body.error, 'SEATS_TAKEN');
    assert.deepEqual(loser.body.taken, ['C-1', 'C-2', 'C-3']);
  }
});

test('TC-14: an expired hold is free immediately at 8:00 with no worker running', async () => {
  const t0 = new Date('2026-12-31T17:00:00Z');
  const expiresAt = new Date('2026-12-31T17:08:00Z');
  const first = await holdSeats(auth.customer, ['C-1', 'C-2'], { now: t0 });
  assert.equal(first.status, 201);
  const bookingId = first.body.booking.id;

  const [other] = await createCustomers(1);
  const oneSecondEarly = await holdSeats(other.token, ['C-1', 'C-2'], {
    now: new Date(expiresAt.getTime() - 1000),
  });
  assert.equal(oneSecondEarly.status, 409);
  assert.deepEqual(oneSecondEarly.body.taken, ['C-1', 'C-2']);

  const atExpiry = await holdSeats(other.token, ['C-1', 'C-2'], { now: expiresAt });
  assert.equal(atExpiry.status, 201);
  assert.notEqual(atExpiry.body.booking.id, bookingId);

  const oldBooking = await api(`/bookings/${bookingId}`, { token: auth.customer, now: expiresAt });
  assert.equal(oldBooking.status, 200);
  assert.equal(oldBooking.body.booking.status, 'expired');

  const seats = await api('/events/1/seats', { token: other.token, now: expiresAt });
  const states = new Map<string, any>(
    seats.body.sections.flatMap((section: any) => section.seats).map((seat: any) => [seat.label, seat]),
  );
  assert.equal(states.get('C-1').state, 'held');
  assert.equal(states.get('C-1').mine, true);
  assert.equal(states.get('C-2').state, 'held');
  assert.equal(states.get('C-2').mine, true);
});

test('TC-15: a double-click with the same Idempotency-Key returns one hold and the same body', async () => {
  const key = 'double-click-key';
  const first = await holdSeats(auth.customer, ['C-1', 'C-2'], { idempotencyKey: key });
  const second = await holdSeats(auth.customer, ['C-1', 'C-2'], { idempotencyKey: key });
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  assert.deepEqual(second.body, first.body);
  assert.equal(await countRows('bookings'), 1);

  // A retry with the same key but a different selection still returns the first hold.
  const differentSelection = await holdSeats(auth.customer, ['G-1', 'G-2'], { idempotencyKey: key });
  assert.equal(differentSelection.status, 201);
  assert.equal(differentSelection.body.booking.id, first.body.booking.id);
  assert.deepEqual(
    differentSelection.body.booking.seats.map((seat: any) => seat.label),
    ['C-1', 'C-2'],
  );
  assert.equal(await countRows('bookings'), 1);

  // Two truly parallel clicks with a new key also collapse into one hold.
  const [other] = await createCustomers(1);
  const parallelKey = 'parallel-double-click';
  const now = new Date('2027-01-02T10:00:00Z');
  const [a, b] = await Promise.all([
    holdSeats(other.token, ['A-1', 'A-2'], { idempotencyKey: parallelKey, now }),
    holdSeats(other.token, ['A-1', 'A-2'], { idempotencyKey: parallelKey, now }),
  ]);
  assert.equal(a.status, 201);
  assert.equal(b.status, 201);
  assert.equal(a.body.booking.id, b.body.booking.id);
  assert.equal(await countRows('bookings'), 2);
});

test('D2: single seat is allowed when only two adjacent seats remain free', async () => {
  const allSeats = await query<{ label: string }>(
    'SELECT label FROM seats WHERE event_id = 1 ORDER BY id',
  );
  const toSell = allSeats.rows
    .map((row) => row.label)
    .filter((label) => label !== 'M-14' && label !== 'M-15');
  await seedSoldSeats(seeded.customerId, toSell);

  const [customer] = await createCustomers(1);
  const result = await holdSeats(customer.token, ['M-14']);
  assert.equal(result.status, 201);
  assert.deepEqual(result.body.booking.seats.map((seat: any) => seat.label), ['M-14']);

  // The other seat is now the only free seat and can still be booked (it was already lonely).
  const remaining = await holdSeats(auth.customer, ['M-15']);
  assert.equal(remaining.status, 201);
});

test('limits come from the database: lowering max_seats_per_booking to 2 blocks 3 seats', async () => {
  await pool.query('UPDATE events SET max_seats_per_booking = 2 WHERE id = 1');
  const blocked = await holdSeats(auth.customer, ['G-1', 'G-2', 'G-3']);
  assert.equal(blocked.status, 422);
  assert.deepEqual(ruleIds(blocked), ['MAX_SEATS_PER_BOOKING']);
  const allowed = await holdSeats(auth.customer, ['C-1', 'C-2']);
  assert.equal(allowed.status, 201);
});

test('hold rate limit answers 429 after the per-user limit', async () => {
  const previous = config.holdRateLimitPerMinute;
  config.holdRateLimitPerMinute = 2;
  try {
    const first = await holdSeats(auth.customer, ['C-1', 'C-2']);
    assert.equal(first.status, 201);
    const second = await holdSeats(auth.customer, ['C-3', 'C-4']);
    assert.equal(second.status, 201);
    const third = await holdSeats(auth.customer, ['G-1', 'G-2']);
    assert.equal(third.status, 429);
    assert.equal(third.body.error, 'RATE_LIMITED');
  } finally {
    config.holdRateLimitPerMinute = previous;
  }
});

test('missing Idempotency-Key is a 400 and the body is not touched', async () => {
  const result = await api('/holds', {
    method: 'POST',
    token: auth.customer,
    body: { eventId: 1, seats: ['C-1'] },
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'IDEMPOTENCY_KEY_REQUIRED');
  assert.equal(await countRows('bookings'), 0);
});
