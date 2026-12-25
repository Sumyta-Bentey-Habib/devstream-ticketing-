import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import './testEnv';
import { pool, query } from '../src/lib/db';
import { roundHalfUpDiv } from '../src/domain/pricing';
import { processPendingJobs } from '../src/services/payments';
import { SeededEvent } from '../src/services/seed';
import {
  api,
  countRows,
  createPaidBooking,
  holdSeats,
  resetTest,
  seededTokens,
  startTestServer,
  stopTestServer,
} from './helpers';

const T_TC08 = '2026-12-31T17:59:59Z';
const T_NEW_YEAR = '2026-12-31T18:00:00Z';
const X = ['C-1', 'C-2', 'G-1', 'G-2', 'G-3'];
const Y = ['A-1', 'A-2', 'A-3', 'A-4', 'A-5', 'A-6'];
const Z = ['H-1', 'H-2', 'H-3', 'H-4'];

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

async function preview(seats: string[], couponCode: string | null, now: string) {
  const result = await api('/events/1/price-preview', {
    method: 'POST',
    now,
    body: { seats, ...(couponCode ? { couponCode } : {}) },
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  return result.body.preview;
}

test('TC-08: preview matches the seeded promotion config and hold stores the fixed price', async () => {
  const result = await preview(X, 'STAGE15', T_TC08);
  assert.equal(result.grossPoisha, 832_500);
  assert.equal(result.earlyBirdPoisha, 99_900);
  assert.equal(result.subtotalPoisha, 732_600);
  assert.equal(result.groupDiscountPoisha, 58_608);
  assert.equal(result.couponDiscountPoisha, 60_000);
  assert.equal(result.discountPoisha, 60_000);
  assert.equal(result.discountKind, 'coupon');
  assert.equal(result.serviceFeePoisha, 15_000);
  assert.equal(result.vatPoisha, 34_380);
  assert.equal(result.payablePoisha, 722_000);
  assert.equal(result.payableBdt, 7_220);
  const nets = new Map(result.seats.map((seat: any) => [seat.label, seat.netPoisha]));
  assert.equal(nets.get('C-1'), 181_783);
  assert.equal(nets.get('C-2'), 181_784);
  assert.equal(nets.get('G-1'), 103_011);
  assert.equal(nets.get('G-2'), 103_011);
  assert.equal(nets.get('G-3'), 103_011);

  const held = await holdSeats(auth.customer, X, {
    now: T_TC08,
    couponCode: 'STAGE15',
    idempotencyKey: 'tc08-hold',
  });
  assert.equal(held.status, 201, JSON.stringify(held.body));
  const booking = held.body.booking;
  assert.equal(booking.status, 'held');
  assert.equal(booking.pricing.grossPoisha, 832_500);
  assert.equal(booking.pricing.earlyBirdPoisha, 99_900);
  assert.equal(booking.pricing.discountPoisha, 60_000);
  assert.equal(booking.pricing.discountKind, 'coupon');
  assert.equal(booking.pricing.serviceFeePoisha, 15_000);
  assert.equal(booking.pricing.vatPoisha, 34_380);
  assert.equal(booking.pricing.payablePoisha, 722_000);
  assert.equal(booking.pricing.payableBdt, 7_220);
  const storedNets = new Map(booking.seats.map((seat: any) => [seat.label, seat.netPoisha]));
  assert.equal(storedNets.get('C-1'), 181_783);
  assert.equal(storedNets.get('C-2'), 181_784);

  // Price is fixed at hold time: one minute later the early-bird window has
  // closed, but this booking still shows its original breakdown.
  const later = await api(`/bookings/${booking.id}`, {
    token: auth.customer,
    now: '2026-12-31T18:01:00Z',
  });
  assert.equal(later.status, 200);
  assert.equal(later.body.booking.status, 'held');
  assert.equal(later.body.booking.pricing.earlyBirdPoisha, 99_900);
  assert.equal(later.body.booking.pricing.payableBdt, 7_220);
});

test('TC-09: at 1 Jan 2027 00:00 Dhaka there is no early bird and group beats coupon', async () => {
  const result = await preview(X, 'STAGE15', T_NEW_YEAR);
  assert.equal(result.grossPoisha, 832_500);
  assert.equal(result.earlyBirdPoisha, 0);
  assert.equal(result.subtotalPoisha, 832_500);
  assert.equal(result.groupDiscountPoisha, 66_600);
  assert.equal(result.couponDiscountPoisha, 60_000);
  assert.equal(result.discountPoisha, 66_600);
  assert.equal(result.discountKind, 'group');
  assert.equal(result.serviceFeePoisha, 15_000);
  assert.equal(result.vatPoisha, 39_045);
  assert.equal(result.payablePoisha, 819_900);
  assert.equal(result.payableBdt, 8_199);
});

test('TC-10: six VIP seats get group 1,680.00, VAT 973.50 and payable 20,444', async () => {
  const result = await preview(Y, 'STAGE15', T_NEW_YEAR);
  assert.equal(result.grossPoisha, 2_100_000);
  assert.equal(result.earlyBirdPoisha, 0);
  assert.equal(result.subtotalPoisha, 2_100_000);
  assert.equal(result.groupDiscountPoisha, 168_000);
  assert.equal(result.couponDiscountPoisha, 60_000);
  assert.equal(result.discountPoisha, 168_000);
  assert.equal(result.discountKind, 'group');
  assert.equal(result.serviceFeePoisha, 15_000);
  assert.equal(result.vatPoisha, 97_350);
  assert.equal(result.payableBdt, 20_444);
  assert.equal(result.payablePoisha, 2_044_400);
});

test('TC-11: silver seats before New Year get early bird, no coupon, fee 103.22 and payable 4,444', async () => {
  const result = await preview(Z, 'STAGE15', T_TC08);
  assert.equal(result.grossPoisha, 510_000);
  assert.equal(result.earlyBirdPoisha, 61_200);
  assert.equal(result.subtotalPoisha, 448_800);
  assert.equal(result.groupDiscountPoisha, 35_904);
  assert.equal(result.couponDiscountPoisha, 0);
  assert.equal(result.discountPoisha, 35_904);
  assert.equal(result.discountKind, 'group');
  assert.equal(result.serviceFeePoisha, 10_322);
  assert.equal(result.vatPoisha, 21_161);
  assert.equal(result.payablePoisha, 444_400);
  assert.equal(result.payableBdt, 4_444);
});

test('TC-12: net prices of the TC-08 booking are stored per seat and add up to subtotal - discount', async () => {
  const { booking } = await createPaidBooking(X, {
    token: auth.customer,
    now: T_TC08,
    couponCode: 'STAGE15',
  });
  assert.equal(booking.pricing.payableBdt, 7_220);
  const nets = new Map<string, number>(booking.seats.map((seat: any) => [seat.label, seat.netPoisha]));
  assert.equal(nets.get('C-1'), 181_783);
  assert.equal(nets.get('C-2'), 181_784);
  assert.equal(nets.get('G-1'), 103_011);
  assert.equal(nets.get('G-2'), 103_011);
  assert.equal(nets.get('G-3'), 103_011);
  const sum = [...nets.values()].reduce((total, value) => total + (value as number), 0);
  assert.equal(sum, booking.pricing.subtotalPoisha - booking.pricing.discountPoisha);
  assert.equal(sum, 672_600);
});

test('TC-13a: cancelling C-1 and G-3 exactly 72 hours before start refunds 90% of net', async () => {
  const { booking } = await createPaidBooking(X, {
    token: auth.customer,
    now: T_TC08,
    couponCode: 'STAGE15',
  });
  assert.equal(booking.status, 'paid');
  assert.equal(await processPendingJobs(new Date(T_TC08)), 1);
  const withTickets = await api(`/bookings/${booking.id}`, { token: auth.customer, now: T_TC08 });
  assert.equal(withTickets.body.booking.tickets.length, 5);

  const at72h = '2027-01-12T13:00:00Z'; // 19:00 Dhaka, exactly 72h before the event
  const result = await api(`/bookings/${booking.id}/cancel`, {
    method: 'POST',
    token: auth.customer,
    now: at72h,
    body: { seats: ['C-1', 'G-3'] },
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.thisRefundPoisha, 256_315);
  const seats = new Map(result.body.booking.seats.map((seat: any) => [seat.label, seat]));
  assert.equal((seats.get('C-1') as any).refundPoisha, 163_605);
  assert.equal((seats.get('C-1') as any).refundPercent, 90);
  assert.ok((seats.get('C-1') as any).cancelledAt);
  assert.equal((seats.get('G-3') as any).refundPoisha, 92_710);
  assert.equal((seats.get('G-3') as any).refundPercent, 90);
  assert.equal((seats.get('C-2') as any).refundPoisha, 0);
  assert.equal((seats.get('C-2') as any).cancelledAt, null);
  assert.equal(result.body.booking.status, 'paid');
  assert.equal(result.body.booking.totalRefundPoisha, 256_315);

  const refunds = await query<{ amount_poisha: number }>(
    'SELECT amount_poisha FROM refunds WHERE booking_id = $1 ORDER BY amount_poisha DESC',
    [booking.id],
  );
  assert.deepEqual(refunds.rows.map((row) => row.amount_poisha), [163_605, 92_710]);
  assert.equal(
    await countRows('seat_claims', 'event_id = $1 AND kind = $2', [1, 'sold']),
    3,
  );

  const map = await api('/events/1/seats', { token: auth.customer, now: at72h });
  const states = new Map<string, any>(
    map.body.sections.flatMap((section: any) => section.seats).map((seat: any) => [seat.label, seat]),
  );
  assert.equal(states.get('C-1').state, 'free');
  assert.equal(states.get('G-3').state, 'free');
  assert.equal(states.get('C-2').state, 'sold');
  assert.equal(states.get('C-2').mine, true);
  assert.equal(states.get('G-1').state, 'sold');

  // Cancelling the same seat again is rejected because it is no longer active.
  const again = await api(`/bookings/${booking.id}/cancel`, {
    method: 'POST',
    token: auth.customer,
    now: at72h,
    body: { seats: ['C-1'] },
  });
  assert.equal(again.status, 400);
  assert.equal(again.body.error, 'INVALID_SEATS');

  // Cancelling the remaining seats after the event start boundary gives 0% tier.
  const rest = await api(`/bookings/${booking.id}/cancel`, {
    method: 'POST',
    token: auth.customer,
    now: '2027-01-15T13:00:00Z',
  });
  assert.equal(rest.status, 200);
  assert.equal(rest.body.thisRefundPoisha, 0);
  assert.equal(rest.body.booking.status, 'cancelled');
  assert.equal(await countRows('refunds', 'booking_id = $1', [booking.id]), 5);
});

test('TC-13b: one second later the 50% tier applies to C-1 and G-3', async () => {
  const { booking } = await createPaidBooking(X, {
    token: auth.customer,
    now: T_TC08,
    couponCode: 'STAGE15',
  });
  const at72hPlusOne = '2027-01-12T13:00:01Z';
  const result = await api(`/bookings/${booking.id}/cancel`, {
    method: 'POST',
    token: auth.customer,
    now: at72hPlusOne,
    body: { seats: ['C-1', 'G-3'] },
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.thisRefundPoisha, 142_398);
  const seats = new Map(result.body.booking.seats.map((seat: any) => [seat.label, seat]));
  assert.equal((seats.get('C-1') as any).refundPoisha, 90_892);
  assert.equal((seats.get('C-1') as any).refundPercent, 50);
  assert.equal((seats.get('G-3') as any).refundPoisha, 51_506);
  assert.equal((seats.get('G-3') as any).refundPercent, 50);
});

test('refund tiers use the 24-hour boundary, and the table comes from the database', async () => {
  // Default tiers: exactly 24h before start is 50%, one second later is 0%.
  const first = await createPaidBooking(['C-1', 'G-1'], { token: auth.customer, now: T_TC08 });
  const second = await createPaidBooking(['C-2', 'G-2'], { token: auth.customer, now: T_TC08 });
  const c1 = first.booking.seats.find((seat: any) => seat.label === 'C-1');
  const g1 = first.booking.seats.find((seat: any) => seat.label === 'G-1');
  const c2 = second.booking.seats.find((seat: any) => seat.label === 'C-2');
  const g2 = second.booking.seats.find((seat: any) => seat.label === 'G-2');

  const at24h = await api(`/bookings/${first.booking.id}/cancel`, {
    method: 'POST',
    token: auth.customer,
    now: '2027-01-14T13:00:00Z',
    body: {},
  });
  assert.equal(at24h.status, 200);
  assert.equal(
    at24h.body.thisRefundPoisha,
    roundHalfUpDiv(c1.netPoisha * 50, 100) + roundHalfUpDiv(g1.netPoisha * 50, 100),
  );
  assert.equal(at24h.body.booking.status, 'cancelled');

  const at24hPlusOne = await api(`/bookings/${second.booking.id}/cancel`, {
    method: 'POST',
    token: auth.customer,
    now: '2027-01-14T13:00:01Z',
    body: {},
  });
  assert.equal(at24hPlusOne.status, 200);
  assert.equal(at24hPlusOne.body.thisRefundPoisha, 0);
  assert.equal(at24hPlusOne.body.booking.status, 'cancelled');
  const zeroRows = await query<{ percent: number; amount_poisha: number }>(
    'SELECT percent, amount_poisha FROM refunds WHERE booking_id = $1',
    [second.booking.id],
  );
  assert.equal(zeroRows.rows.length, 2);
  for (const row of zeroRows.rows) {
    assert.equal(row.percent, 0);
    assert.equal(row.amount_poisha, 0);
  }

  // Change the refund table in the database and verify the service follows it.
  await pool.query(
    `UPDATE events SET refund_tiers = $1::jsonb WHERE id = 1`,
    [JSON.stringify([{ minHours: 72, percent: 80 }, { minHours: 24, percent: 40 }, { minHours: 0, percent: 0 }])],
  );
  const third = await createPaidBooking(['H-1'], { token: auth.customer, now: T_TC08 });
  const h1 = third.booking.seats.find((seat: any) => seat.label === 'H-1');
  const at80 = await api(`/bookings/${third.booking.id}/cancel`, {
    method: 'POST',
    token: auth.customer,
    now: '2027-01-01T00:00:00Z', // more than 72h before the event
    body: {},
  });
  assert.equal(at80.status, 200);
  assert.equal(at80.body.thisRefundPoisha, roundHalfUpDiv(h1.netPoisha * 80, 100));
  assert.equal(at80.body.booking.seats[0].refundPercent, 80);
});

test('cancel rejects unpaid bookings, foreign seats and empty selections', async () => {
  const held = await holdSeats(auth.customer, ['C-1', 'C-2']);
  assert.equal(held.status, 201);
  const unpaid = await api(`/bookings/${held.body.booking.id}/cancel`, {
    method: 'POST',
    token: auth.customer,
    body: {},
  });
  assert.equal(unpaid.status, 409);
  assert.equal(unpaid.body.error, 'BOOKING_NOT_CANCELLABLE');

  const { booking } = await createPaidBooking(['C-5', 'C-6'], { token: auth.customer, now: T_TC08 });
  const foreign = await api(`/bookings/${booking.id}/cancel`, {
    method: 'POST',
    token: auth.customer,
    now: T_TC08,
    body: { seats: ['C-1'] },
  });
  assert.equal(foreign.status, 400);
  assert.equal(foreign.body.error, 'INVALID_SEATS');
  assert.deepEqual(foreign.body.seats, ['C-1']);

  const empty = await api(`/bookings/${booking.id}/cancel`, {
    method: 'POST',
    token: auth.customer,
    now: T_TC08,
    body: { seats: [] },
  });
  assert.equal(empty.status, 400);
  assert.equal(empty.body.error, 'NO_SEATS');

  // Nothing changed from the rejected cancellations.
  const stillPaid = await api(`/bookings/${booking.id}`, { token: auth.customer, now: T_TC08 });
  assert.equal(stillPaid.body.booking.status, 'paid');
  assert.equal(await countRows('refunds'), 0);
});

test('preview validates input and reflects database section prices', async () => {
  const unknown = await api('/events/1/price-preview', {
    method: 'POST',
    body: { seats: ['Z-99'] },
  });
  assert.equal(unknown.status, 400);
  assert.equal(unknown.body.error, 'UNKNOWN_SEAT');

  const empty = await api('/events/1/price-preview', {
    method: 'POST',
    body: { seats: [] },
  });
  assert.equal(empty.status, 400);
  assert.equal(empty.body.error, 'NO_SEATS');

  await pool.query(`UPDATE sections SET price_poisha = 400000 WHERE event_id = 1 AND name = 'VIP'`);
  const result = await preview(['A-1'], null, T_NEW_YEAR);
  assert.equal(result.grossPoisha, 400_000);
  // 2.5% of 400,000 = 10,000 poisha; VAT 5% of 410,000 = 20,500.
  assert.equal(result.serviceFeePoisha, 10_000);
  assert.equal(result.vatPoisha, 20_500);
  assert.equal(result.payableBdt, 4_305);
});
