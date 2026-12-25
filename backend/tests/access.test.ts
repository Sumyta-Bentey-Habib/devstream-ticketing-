import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import './testEnv';
import { hashPassword } from '../src/lib/auth';
import { pool } from '../src/lib/db';
import { SeededEvent } from '../src/services/seed';
import {
  api,
  createCustomers,
  holdSeats,
  resetTest,
  seededTokens,
  startTestServer,
  stopTestServer,
  tokenFor,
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

test('auth: register, login and /me work; bad credentials and weak input are rejected', async () => {
  const register = await api('/auth/register', {
    method: 'POST',
    body: { email: ' New.User@Example.com ', password: 'password123', name: 'New User' },
  });
  assert.equal(register.status, 201);
  assert.equal(register.body.user.email, 'new.user@example.com');
  assert.equal(register.body.user.name, 'New User');
  assert.equal(register.body.user.role, 'customer');
  assert.equal(typeof register.body.token, 'string');

  const me = await api('/auth/me', { token: register.body.token });
  assert.equal(me.status, 200);
  assert.equal(me.body.user.email, 'new.user@example.com');

  const login = await api('/auth/login', {
    method: 'POST',
    body: { email: 'NEW.USER@example.com', password: 'password123' },
  });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.id, register.body.user.id);
  assert.equal(typeof login.body.token, 'string');

  const wrongPassword = await api('/auth/login', {
    method: 'POST',
    body: { email: 'new.user@example.com', password: 'wrong-password' },
  });
  assert.equal(wrongPassword.status, 401);
  assert.equal(wrongPassword.body.error, 'BAD_CREDENTIALS');

  const unknownEmail = await api('/auth/login', {
    method: 'POST',
    body: { email: 'nobody@example.com', password: 'password123' },
  });
  assert.equal(unknownEmail.status, 401);

  const duplicate = await api('/auth/register', {
    method: 'POST',
    body: { email: 'new.user@example.com', password: 'password123', name: 'Duplicate' },
  });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error, 'EMAIL_TAKEN');

  const weak = await api('/auth/register', {
    method: 'POST',
    body: { email: 'weak@example.com', password: 'short', name: 'Weak' },
  });
  assert.equal(weak.status, 400);
  assert.equal(weak.body.error, 'WEAK_PASSWORD');

  const badEmail = await api('/auth/register', {
    method: 'POST',
    body: { email: 'not-an-email', password: 'password123', name: 'Bad Email' },
  });
  assert.equal(badEmail.status, 400);
  assert.equal(badEmail.body.error, 'BAD_EMAIL');

  const anonymous = await api('/auth/me');
  assert.equal(anonymous.status, 401);
  const garbage = await api('/auth/me', { token: 'not-a-real-token' });
  assert.equal(garbage.status, 401);

  // The seeded accounts work with the credentials from the seed step.
  const seededLogin = await api('/auth/login', {
    method: 'POST',
    body: { email: 'organizer@example.com', password: 'password123' },
  });
  assert.equal(seededLogin.status, 200);
  assert.equal(seededLogin.body.user.role, 'organizer');
});

test('TC-20: customer B gets 404 for customer A holds, bookings, cancellation, payment and payment status', async () => {
  const held = await holdSeats(auth.customer, ['A-1', 'A-2']);
  assert.equal(held.status, 201);
  const bookingId = held.body.booking.id;
  const payment = (await api(`/bookings/${bookingId}/payments`, {
    method: 'POST',
    token: auth.customer,
    body: {},
  })).body.payment;
  const [customerB] = await createCustomers(1);

  const getOther = await api(`/bookings/${bookingId}`, { token: customerB.token });
  assert.equal(getOther.status, 404);
  const cancelOther = await api(`/bookings/${bookingId}/cancel`, {
    method: 'POST',
    token: customerB.token,
    body: {},
  });
  assert.equal(cancelOther.status, 404);
  const payOther = await api(`/bookings/${bookingId}/payments`, {
    method: 'POST',
    token: customerB.token,
    body: {},
  });
  assert.equal(payOther.status, 404);
  const statusOther = await api(`/payments/${payment.paymentRef}`, { token: customerB.token });
  assert.equal(statusOther.status, 404);

  const getOwn = await api(`/bookings/${bookingId}`, { token: auth.customer });
  assert.equal(getOwn.status, 200);
  assert.equal(getOwn.body.booking.id, bookingId);
  const statusOwn = await api(`/payments/${payment.paymentRef}`, { token: auth.customer });
  assert.equal(statusOwn.status, 200);
  assert.equal(statusOwn.body.payment.paymentRef, payment.paymentRef);
  const statusAnonymous = await api(`/payments/${payment.paymentRef}`);
  assert.equal(statusAnonymous.status, 401);

  const listB = await api('/bookings', { token: customerB.token });
  assert.equal(listB.status, 200);
  assert.deepEqual(listB.body.bookings, []);
  const listA = await api('/bookings', { token: auth.customer });
  assert.equal(listA.status, 200);
  assert.equal(listA.body.bookings.length, 1);
  assert.equal(listA.body.bookings[0].id, bookingId);

  const noAuthBookings = await api('/bookings');
  assert.equal(noAuthBookings.status, 401);
  const noAuthHold = await api('/holds', {
    method: 'POST',
    headers: { 'idempotency-key': 'anonymous' },
    body: { eventId: 1, seats: ['C-1'] },
  });
  assert.equal(noAuthHold.status, 401);
});

test('TC-20 and E: customers get 403 on reports; organizers only see their own events; only customers can hold', async () => {
  const range = 'from=2026-12-30&to=2027-01-01';
  for (const report of ['revenue', 'sections', 'bookings']) {
    const asCustomer = await api(`/organizer/events/1/reports/${report}?${range}`, {
      token: auth.customer,
    });
    assert.equal(asCustomer.status, 403, report);
    assert.equal(asCustomer.body.error, 'FORBIDDEN');

    const anonymous = await api(`/organizer/events/1/reports/${report}?${range}`);
    assert.equal(anonymous.status, 401, report);

    const asOwner = await api(`/organizer/events/1/reports/${report}?${range}`, {
      token: auth.organizer,
    });
    assert.equal(asOwner.status, 200, report);
  }

  // A second organizer cannot see the first organizer's event.
  const otherOrganizer = await pool.query<{ id: number }>(
    `INSERT INTO users (email, name, password_hash, role, created_at)
     VALUES ('organizer2@example.com', 'Other Organizer', $1, 'organizer', now())
     RETURNING id`,
    [hashPassword('password123')],
  );
  const otherId = otherOrganizer.rows[0].id;
  const otherToken = tokenFor(otherId, 'organizer2@example.com', 'organizer');
  for (const report of ['revenue', 'sections', 'bookings']) {
    const result = await api(`/organizer/events/1/reports/${report}?${range}`, {
      token: otherToken,
    });
    assert.equal(result.status, 404, report);
  }
  const missingEvent = await api('/organizer/events/999/reports/revenue?from=2026-12-30&to=2027-01-01', {
    token: auth.organizer,
  });
  assert.equal(missingEvent.status, 404);

  const organizerHold = await holdSeats(auth.organizer, ['C-1', 'C-2']);
  assert.equal(organizerHold.status, 403);
  assert.equal(organizerHold.body.error, 'FORBIDDEN');
});

test('report query validation returns 400 instead of a server error', async () => {
  const cases: Array<[string, string]> = [
    ['revenue', 'from=2027-01-10&to=2027-01-01'],
    ['revenue', 'from=2027-01-01'],
    ['sections', 'from=bad&to=2027-01-01'],
    ['bookings', 'status=unknown'],
    ['bookings', 'from=2027-01-01'],
    ['bookings', 'cursor=not-a-cursor'],
    ['bookings', 'cursor=eyJjcmVhdGVkQXQiOiJiYWQiLCJpZCI6MX0'],
  ];
  for (const [report, query] of cases) {
    const result = await api(`/organizer/events/1/reports/${report}?${query}`, {
      token: auth.organizer,
    });
    assert.equal(result.status, 400, `${report}?${query}: ${JSON.stringify(result.body)}`);
  }
});
