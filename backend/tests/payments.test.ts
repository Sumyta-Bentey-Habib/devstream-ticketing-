import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import './testEnv';
import { config } from '../src/config';
import { query } from '../src/lib/db';
import { signWebhook } from '../src/lib/webhook';
import { processPendingJobs } from '../src/services/payments';
import { SeededEvent } from '../src/services/seed';
import {
  api,
  baseUrl,
  countRows,
  createCustomers,
  createPaidBooking,
  createPayment,
  holdSeats,
  resetTest,
  seededTokens,
  sendWebhook,
  startTestServer,
  stopTestServer,
  succeedPayment,
} from './helpers';

const X = ['C-1', 'C-2', 'G-1', 'G-2', 'G-3'];
const T08 = '2026-12-31T17:59:59Z';
const T_LATER = '2027-01-02T10:00:00Z';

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

function signBody(body: Record<string, unknown>, at: string) {
  const rawBody = JSON.stringify(body);
  const timestamp = String(Math.floor(new Date(at).getTime() / 1000));
  return {
    rawBody,
    timestamp,
    signature: signWebhook(timestamp, rawBody, config.webhookSecret),
  };
}

test('TC-16: the same payment.succeeded delivered 3 times in parallel pays once and creates one ticket per seat', async () => {
  const held = await holdSeats(auth.customer, X, {
    now: T08,
    couponCode: 'STAGE15',
    idempotencyKey: 'tc16-hold',
  });
  assert.equal(held.status, 201);
  const bookingId = held.body.booking.id as number;
  const paymentRes = await createPayment(bookingId, auth.customer, T08);
  assert.equal(paymentRes.status, 201);
  const payment = paymentRes.body.payment as { paymentRef: string; amountBdt: number };
  const body = {
    event_id: 'evt_tc16_same',
    type: 'payment.succeeded',
    payment_ref: payment.paymentRef,
    amount: payment.amountBdt,
  };
  const signed = signBody(body, T08);

  const responses = await Promise.all(
    [0, 1, 2].map(() =>
      sendWebhook(body, {
        rawBody: signed.rawBody,
        timestamp: signed.timestamp,
        signature: signed.signature,
        now: T08,
      }),
    ),
  );
  assert.deepEqual(responses.map((response) => response.status), [200, 200, 200]);
  assert.deepEqual(
    responses.map((response) => response.body.outcome).sort(),
    ['duplicate', 'duplicate', 'processed'],
  );

  const booking = await api(`/bookings/${bookingId}`, { token: auth.customer, now: T08 });
  assert.equal(booking.body.booking.status, 'paid');
  assert.equal(booking.body.booking.pricing.payableBdt, 7_220);
  assert.equal(await countRows('payments', 'booking_id = $1 AND status = $2', [bookingId, 'succeeded']), 1);
  assert.equal(await countRows('seat_claims', 'event_id = 1 AND kind = $1', ['sold']), 5);
  assert.equal(await countRows('webhooks', 'event_id = $1', ['evt_tc16_same']), 3);
  assert.equal(await countRows('jobs', 'type = $1', ['create_tickets']), 1);

  const firstSweep = await processPendingJobs(new Date(T08));
  assert.equal(firstSweep, 1);
  assert.equal(await countRows('tickets', 'booking_id = $1', [bookingId]), 5);
  const withTickets = await api(`/bookings/${bookingId}`, { token: auth.customer, now: T08 });
  assert.equal(withTickets.body.booking.tickets.length, 5);
  const codes = new Set(withTickets.body.booking.tickets.map((ticket: any) => ticket.code));
  assert.equal(codes.size, 5);

  // Running the worker again is safe and does not duplicate tickets.
  assert.equal(await processPendingJobs(new Date(T08)), 0);
  assert.equal(await countRows('tickets', 'booking_id = $1', [bookingId]), 5);
});

test('TC-17: payment.failed after payment.succeeded is ignored and the booking stays paid', async () => {
  const t = '2027-01-02T10:00:00Z';
  const { booking, payment } = await createPaidBooking(['A-1', 'A-2'], {
    token: auth.customer,
    now: t,
  });
  assert.equal(booking.status, 'paid');

  const failed = await sendWebhook(
    {
      event_id: 'evt_failed_after_paid',
      type: 'payment.failed',
      payment_ref: payment.paymentRef,
      amount: payment.amountBdt,
    },
    { now: t },
  );
  assert.equal(failed.status, 200);
  assert.equal(failed.body.outcome, 'ignored');

  const after = await api(`/bookings/${booking.id}`, { token: auth.customer, now: t });
  assert.equal(after.body.booking.status, 'paid');
  assert.equal(await countRows('payments', 'payment_ref = $1 AND status = $2', [payment.paymentRef, 'succeeded']), 1);
  assert.equal(await countRows('webhooks', 'event_id = $1 AND outcome = $2', ['evt_failed_after_paid', 'ignored']), 1);
});

test('out-of-order failed-then-succeeded webhooks still end with a paid booking', async () => {
  const t = '2027-01-02T10:00:00Z';
  const held = await holdSeats(auth.customer, ['G-1', 'G-2'], { now: t });
  assert.equal(held.status, 201);
  const bookingId = held.body.booking.id;
  const payment = (await createPayment(bookingId, auth.customer, t)).body.payment;

  const failed = await sendWebhook(
    {
      event_id: 'evt_fail_first',
      type: 'payment.failed',
      payment_ref: payment.paymentRef,
      amount: payment.amountBdt,
    },
    { now: t },
  );
  assert.equal(failed.status, 200);
  assert.equal(failed.body.outcome, 'processed');
  assert.equal(await countRows('payments', 'payment_ref = $1 AND status = $2', [payment.paymentRef, 'failed']), 1);
  assert.equal(await countRows('bookings', 'id = $1 AND status = $2', [bookingId, 'held']), 1);

  const succeeded = await succeedPayment(payment, { now: '2027-01-02T10:00:30Z', eventId: 'evt_success_second' });
  assert.equal(succeeded.status, 200);
  assert.equal(succeeded.body.outcome, 'processed');
  assert.equal(await countRows('bookings', 'id = $1 AND status = $2', [bookingId, 'paid']), 1);
  assert.equal(await countRows('payments', 'payment_ref = $1 AND status = $2', [payment.paymentRef, 'succeeded']), 1);
  assert.equal(await processPendingJobs(new Date('2027-01-02T10:00:30Z')), 1);
  assert.equal(await countRows('tickets', 'booking_id = $1', [bookingId]), 2);
});

test('webhook amount must equal the payable; mismatch is visible to the organizer and does not confirm the booking', async () => {
  const t = T_LATER;
  const held = await holdSeats(auth.customer, ['A-1', 'A-2'], { now: t });
  assert.equal(held.status, 201);
  const bookingId = held.body.booking.id;
  const payment = (await createPayment(bookingId, auth.customer, t)).body.payment;
  assert.equal(payment.amountBdt, 7_508);

  const wrong = await sendWebhook(
    {
      event_id: 'evt_wrong_amount',
      type: 'payment.succeeded',
      payment_ref: payment.paymentRef,
      amount: payment.amountBdt - 1,
    },
    { now: t },
  );
  assert.equal(wrong.status, 200);
  assert.equal(wrong.body.outcome, 'amount_mismatch');
  assert.equal(await countRows('bookings', 'id = $1 AND status = $2', [bookingId, 'held']), 1);
  assert.equal(
    await countRows('payments', 'payment_ref = $1 AND status = $2', [payment.paymentRef, 'amount_mismatch']),
    1,
  );
  assert.equal(await countRows('seat_claims', 'event_id = 1 AND kind = $1', ['sold']), 0);
  assert.equal(await countRows('tickets', 'booking_id = $1', [bookingId]), 0);

  const issues = await api('/organizer/events/1/reports/payment-issues', {
    token: auth.organizer,
    now: t,
  });
  assert.equal(issues.status, 200);
  const issue = issues.body.issues.find((item: any) => item.paymentRef === payment.paymentRef);
  assert.ok(issue);
  assert.equal(issue.status, 'amount_mismatch');
  assert.equal(issue.bookingId, bookingId);
  assert.match(issue.reason, /does not match payable 7508/);

  // The customer can try again with a new payment attempt and the right amount.
  const second = await createPayment(bookingId, auth.customer, t);
  assert.equal(second.status, 201);
  assert.notEqual(second.body.payment.paymentRef, payment.paymentRef);
  const good = await succeedPayment(second.body.payment, { now: t, eventId: 'evt_good_amount' });
  assert.equal(good.body.outcome, 'processed');
  assert.equal(await countRows('bookings', 'id = $1 AND status = $2', [bookingId, 'paid']), 1);
  assert.equal(await countRows('payments', 'booking_id = $1 AND status = $2', [bookingId, 'succeeded']), 1);
  assert.equal(await processPendingJobs(new Date(t)), 1);
  assert.equal(await countRows('tickets', 'booking_id = $1', [bookingId]), 2);
});

test('TC-18: a late payment for seats already sold to someone else is marked for refund; the new owner keeps the seats', async () => {
  const t0 = T08;
  const tLate = '2026-12-31T18:08:59Z';
  const heldA = await holdSeats(auth.customer, ['C-1', 'C-2'], {
    now: t0,
    idempotencyKey: 'tc18-a',
  });
  assert.equal(heldA.status, 201);
  const bookingA = heldA.body.booking.id as number;
  const paymentA = (await createPayment(bookingA, auth.customer, t0)).body.payment;

  const [customerB] = await createCustomers(1);
  const heldB = await holdSeats(customerB.token, ['C-1', 'C-2'], {
    now: tLate,
    idempotencyKey: 'tc18-b',
  });
  assert.equal(heldB.status, 201, JSON.stringify(heldB.body));
  const bookingB = heldB.body.booking.id as number;
  const paymentB = (await createPayment(bookingB, customerB.token, tLate)).body.payment;
  const paidB = await succeedPayment(paymentB, { now: tLate, eventId: 'evt_tc18_b' });
  assert.equal(paidB.status, 200);
  assert.equal(paidB.body.outcome, 'processed');

  const lateA = await succeedPayment(paymentA, { now: tLate, eventId: 'evt_tc18_a_late' });
  assert.equal(lateA.status, 200);
  assert.equal(lateA.body.outcome, 'refund_due');

  const aBooking = await api(`/bookings/${bookingA}`, { token: auth.customer, now: tLate });
  assert.equal(aBooking.body.booking.status, 'refund_due');
  assert.equal(aBooking.body.booking.paidAt, null);
  const bBooking = await api(`/bookings/${bookingB}`, { token: customerB.token, now: tLate });
  assert.equal(bBooking.body.booking.status, 'paid');

  const paymentRows = await query<{
    payment_ref: string;
    status: string;
    failure_reason: string | null;
  }>('SELECT payment_ref, status, failure_reason FROM payments WHERE booking_id IN ($1, $2) ORDER BY id', [
    bookingA,
    bookingB,
  ]);
  const byRef = new Map(paymentRows.rows.map((row) => [row.payment_ref, row]));
  assert.equal(byRef.get(paymentA.paymentRef)?.status, 'refund_due');
  assert.match(byRef.get(paymentA.paymentRef)?.failure_reason ?? '', /sold to another customer/);
  assert.equal(byRef.get(paymentB.paymentRef)?.status, 'succeeded');

  const claims = await query<{ booking_id: number; kind: string }>(
    `SELECT c.booking_id, c.kind
     FROM seat_claims c JOIN seats s ON s.id = c.seat_id
     WHERE s.event_id = 1 AND s.label = ANY($1::text[])
     ORDER BY s.label`,
    [['C-1', 'C-2']],
  );
  assert.deepEqual(claims.rows, [
    { booking_id: bookingB, kind: 'sold' },
    { booking_id: bookingB, kind: 'sold' },
  ]);

  assert.equal(await processPendingJobs(new Date(tLate)), 1);
  assert.equal(await countRows('tickets', 'booking_id = $1', [bookingA]), 0);
  assert.equal(await countRows('tickets', 'booking_id = $1', [bookingB]), 2);
  assert.equal(await countRows('jobs', 'type = $1', ['create_tickets']), 1);

  const webhooks = await query<{ outcome: string; message: string | null }>(
    'SELECT outcome, message FROM webhooks WHERE event_id = $1',
    ['evt_tc18_a_late'],
  );
  assert.equal(webhooks.rows.length, 1);
  assert.equal(webhooks.rows[0].outcome, 'refund_due');

  const issues = await api('/organizer/events/1/reports/payment-issues', {
    token: auth.organizer,
    now: tLate,
  });
  const issue = issues.body.issues.find((item: any) => item.paymentRef === paymentA.paymentRef);
  assert.ok(issue);
  assert.equal(issue.status, 'refund_due');
  assert.equal(issue.bookingId, bookingA);
});

test('D3: a payment that succeeds one minute after expiry is accepted when the seats are still free', async () => {
  const t0 = '2027-01-02T10:00:00Z';
  const tLate = '2027-01-02T10:09:00Z';
  const held = await holdSeats(auth.customer, ['C-1', 'C-2'], { now: t0 });
  assert.equal(held.status, 201);
  const bookingId = held.body.booking.id;
  const payment = (await createPayment(bookingId, auth.customer, t0)).body.payment;

  const result = await succeedPayment(payment, { now: tLate, eventId: 'evt_late_free' });
  assert.equal(result.status, 200);
  assert.equal(result.body.outcome, 'processed');

  const booking = await api(`/bookings/${bookingId}`, { token: auth.customer, now: tLate });
  assert.equal(booking.body.booking.status, 'paid');
  assert.equal(new Date(booking.body.booking.paidAt).toISOString(), new Date(tLate).toISOString());
  assert.equal(await countRows('payments', 'payment_ref = $1 AND status = $2', [payment.paymentRef, 'succeeded']), 1);
  assert.equal(await countRows('seat_claims', 'event_id = 1 AND kind = $1', ['sold']), 2);
  const webhook = await query<{ outcome: string; message: string | null }>(
    'SELECT outcome, message FROM webhooks WHERE event_id = $1',
    ['evt_late_free'],
  );
  assert.equal(webhook.rows[0].outcome, 'processed');
  assert.match(webhook.rows[0].message ?? '', /Late payment accepted/);
  assert.equal(await processPendingJobs(new Date(tLate)), 1);
  assert.equal(await countRows('tickets', 'booking_id = $1', [bookingId]), 2);
});

test('TC-19: a changed body or a 6-minute-old timestamp is rejected, kept in the log, and changes nothing', async () => {
  const t = T_LATER;
  const held = await holdSeats(auth.customer, ['A-1', 'A-2'], { now: t });
  const bookingId = held.body.booking.id;
  const payment = (await createPayment(bookingId, auth.customer, t)).body.payment;
  const body = {
    event_id: 'evt_tc19',
    type: 'payment.succeeded',
    payment_ref: payment.paymentRef,
    amount: payment.amountBdt,
  };
  const signed = signBody(body, t);

  // One changed digit in the body, old signature.
  const tamperedRaw = signed.rawBody.replace(
    `"amount":${payment.amountBdt}`,
    `"amount":${payment.amountBdt + 1}`,
  );
  assert.notEqual(tamperedRaw, signed.rawBody);
  const tampered = await sendWebhook(body, {
    rawBody: tamperedRaw,
    timestamp: signed.timestamp,
    signature: signed.signature,
    now: t,
  });
  assert.equal(tampered.status, 401);
  assert.equal(tampered.body.error, 'INVALID_WEBHOOK');

  // A valid signature but a timestamp six minutes before server time.
  const oldTimestamp = String(Math.floor(new Date(t).getTime() / 1000) - 360);
  const oldSignature = signWebhook(oldTimestamp, signed.rawBody, config.webhookSecret);
  const stale = await sendWebhook(body, {
    rawBody: signed.rawBody,
    timestamp: oldTimestamp,
    signature: oldSignature,
    now: t,
  });
  assert.equal(stale.status, 401);
  assert.equal(stale.body.error, 'INVALID_WEBHOOK');

  assert.equal(await countRows('bookings', 'id = $1 AND status = $2', [bookingId, 'held']), 1);
  assert.equal(await countRows('payments', 'payment_ref = $1 AND status = $2', [payment.paymentRef, 'pending']), 1);
  assert.equal(await countRows('seat_claims', 'event_id = 1 AND kind = $1', ['sold']), 0);
  assert.equal(await countRows('tickets'), 0);
  assert.equal(await countRows('jobs'), 0);

  // Both rejected deliveries are still in the webhook log, with the tampered body.
  const logged = await query<{ outcome: string; raw_body: string; message: string | null }>(
    `SELECT outcome, raw_body, message FROM webhooks WHERE payment_ref = $1 ORDER BY id`,
    [payment.paymentRef],
  );
  assert.equal(logged.rows.length, 2);
  assert.equal(logged.rows[0].outcome, 'rejected');
  assert.equal(logged.rows[0].raw_body, tamperedRaw);
  assert.match(logged.rows[0].message ?? '', /Signature/);
  assert.equal(logged.rows[1].outcome, 'rejected');
  assert.equal(logged.rows[1].raw_body, signed.rawBody);
  assert.match(logged.rows[1].message ?? '', /5 minutes/);
});

test('unknown payment reference is acknowledged, ignored and logged, and missing signature is rejected', async () => {
  const t = T_LATER;
  const unknown = await sendWebhook(
    {
      event_id: 'evt_unknown_ref',
      type: 'payment.succeeded',
      payment_ref: 'PAY-DOES-NOT-EXIST',
      amount: 1234,
    },
    { now: t },
  );
  assert.equal(unknown.status, 200);
  assert.equal(unknown.body.outcome, 'ignored');
  assert.equal(await countRows('webhooks', 'payment_ref = $1 AND outcome = $2', ['PAY-DOES-NOT-EXIST', 'ignored']), 1);

  const raw = JSON.stringify({ event_id: 'evt_no_sig', type: 'payment.succeeded', payment_ref: 'PAY-X', amount: 1 });
  const noSig = await fetch(`${baseUrl}/webhooks/payment`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-timestamp': String(Math.floor(new Date(t).getTime() / 1000)) },
    body: raw,
  });
  assert.equal(noSig.status, 401);
  assert.equal(await countRows('webhooks', 'event_id = $1 AND outcome = $2', ['evt_no_sig', 'rejected']), 1);
});

test('fake gateway actions send signed webhooks to the app: succeed marks paid, fail marks the payment failed', async () => {
  const t = '2027-01-02T10:00:00Z';
  const held = await holdSeats(auth.customer, ['C-1', 'C-2'], { now: t });
  assert.equal(held.status, 201);
  const bookingId = held.body.booking.id;
  const payment = (await createPayment(bookingId, auth.customer, t)).body.payment;

  const paidAction = await api(`/gateway/payments/${payment.paymentRef}/actions`, {
    method: 'POST',
    now: t,
    body: { action: 'succeed', eventId: 'evt_gateway_ok' },
  });
  assert.equal(paidAction.status, 200);
  assert.equal(paidAction.body.action, 'succeed');
  assert.equal(paidAction.body.deliveries.length, 1);
  assert.equal(paidAction.body.deliveries[0].ok, true);
  assert.equal(paidAction.body.deliveries[0].status, 200);

  const paid = await api(`/bookings/${bookingId}`, { token: auth.customer, now: t });
  assert.equal(paid.body.booking.status, 'paid');
  assert.equal(await countRows('webhooks', 'event_id = $1 AND outcome = $2', ['evt_gateway_ok', 'processed']), 1);

  const held2 = await holdSeats(auth.customer, ['G-1', 'G-2'], { now: t });
  const payment2 = (await createPayment(held2.body.booking.id, auth.customer, t)).body.payment;
  const failAction = await api(`/gateway/payments/${payment2.paymentRef}/actions`, {
    method: 'POST',
    now: t,
    body: { action: 'fail', eventId: 'evt_gateway_fail' },
  });
  assert.equal(failAction.status, 200);
  assert.equal(failAction.body.deliveries[0].ok, true);
  assert.equal(
    await countRows('payments', 'payment_ref = $1 AND status = $2', [payment2.paymentRef, 'failed']),
    1,
  );
  const stillHeld = await api(`/bookings/${held2.body.booking.id}`, { token: auth.customer, now: t });
  assert.equal(stillHeld.body.booking.status, 'held');

  const badAction = await api(`/gateway/payments/${payment2.paymentRef}/actions`, {
    method: 'POST',
    now: t,
    body: { action: 'explode' },
  });
  assert.equal(badAction.status, 400);
  assert.equal(badAction.body.error, 'BAD_ACTION');
});
