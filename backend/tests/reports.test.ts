import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import './testEnv';
import { withNow } from '../src/lib/clock';
import { getQueryCount, pool, query, resetQueryCount } from '../src/lib/db';
import { createAppendixBBookings } from '../src/services/appendixB';
import { cancelBookingSeats } from '../src/services/bookings';
import { seedLoadTestEvent } from '../src/services/loadData';
import { SeededEvent } from '../src/services/seed';
import {
  api,
  createCustomers,
  createPaidBooking,
  holdSeats,
  resetTest,
  seedOptions,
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

test('Appendix B reports: revenue by Dhaka day, zero days included, and Q4/Q5 section report', async () => {
  const created = await createAppendixBBookings(seeded.eventId, seeded.customerId);
  const byName = new Map(created.map((item) => [item.name, item]));
  assert.deepEqual(
    created.map((item) => [item.name, item.payableBdt]),
    [
      ['B1', 7508],
      ['B2', 7808],
      ['B3', 3623],
      ['B4', 4117],
      ['B5', 7910],
      ['B6', 20444],
    ],
  );

  const revenue = await api(
    '/organizer/events/1/reports/revenue?from=2026-12-30&to=2027-01-10',
    { token: auth.organizer },
  );
  assert.equal(revenue.status, 200);
  assert.equal(revenue.body.timezone, 'Asia/Dhaka');
  assert.equal(revenue.body.days.length, 12);
  const byDate = new Map(revenue.body.days.map((day: any) => [day.date, day]));
  assert.deepEqual(byDate.get('2026-12-30'), {
    date: '2026-12-30',
    revenuePoisha: 750_800,
    revenueBdt: 7_508,
    bookings: 1,
  });
  assert.deepEqual(byDate.get('2026-12-31'), {
    date: '2026-12-31',
    revenuePoisha: 1_143_100,
    revenueBdt: 11_431,
    bookings: 2,
  });
  assert.deepEqual(byDate.get('2027-01-01'), {
    date: '2027-01-01',
    revenuePoisha: 411_700,
    revenueBdt: 4_117,
    bookings: 1,
  });
  assert.deepEqual(byDate.get('2027-01-10'), {
    date: '2027-01-10',
    revenuePoisha: 2_835_400,
    revenueBdt: 28_354,
    bookings: 2,
  });
  for (const day of revenue.body.days) {
    if (['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-10'].includes(day.date)) continue;
    assert.equal(day.revenuePoisha, 0, day.date);
    assert.equal(day.bookings, 0, day.date);
    assert.equal(day.revenueBdt, 0, day.date);
  }
  assert.deepEqual(revenue.body.totals, {
    revenuePoisha: 5_141_000,
    revenueBdt: 51_410,
    bookings: 6,
  });

  // Q4: B2 cancels C-3 and C-4 at 2027-01-12T13:00:01Z (71h59m59s before start).
  const b2 = byName.get('B2')!;
  const cancellation = await withNow(new Date('2027-01-12T13:00:01Z'), () =>
    cancelBookingSeats({
      bookingId: b2.bookingId,
      userId: seeded.customerId,
      seatLabels: ['C-3', 'C-4'],
    }),
  );
  assert.equal(cancellation.thisRefundPoisha, 182_160);
  assert.equal(cancellation.booking.seats.filter((seat) => seat.cancelledAt).length, 2);

  // Q5: occupancy and refunds per section after Q4.
  const sections = await api(
    '/organizer/events/1/reports/sections?from=2026-12-30&to=2027-01-15',
    { token: auth.organizer },
  );
  assert.equal(sections.status, 200);
  assert.equal(sections.body.sections.length, 3);
  const sectionByName = new Map<string, any>(
    sections.body.sections.map((section: any) => [section.name, section]),
  );
  assert.deepEqual(sectionByName.get('VIP'), {
    sectionId: sectionByName.get('VIP').sectionId,
    name: 'VIP',
    totalSeats: 20,
    seatsSold: 8,
    occupancyPercent: 40,
    refundsPoisha: 0,
    refundsBdt: 0,
  });
  assert.deepEqual(sectionByName.get('GOLD'), {
    sectionId: sectionByName.get('GOLD').sectionId,
    name: 'GOLD',
    totalSeats: 48,
    seatsSold: 5,
    occupancyPercent: 10.42,
    refundsPoisha: 182_160,
    refundsBdt: 1_821.6,
  });
  assert.deepEqual(sectionByName.get('SILVER'), {
    sectionId: sectionByName.get('SILVER').sectionId,
    name: 'SILVER',
    totalSeats: 90,
    seatsSold: 7,
    occupancyPercent: 7.78,
    refundsPoisha: 0,
    refundsBdt: 0,
  });
  assert.deepEqual(sections.body.totals, {
    totalSeats: 158,
    seatsSold: 20,
    occupancyPercent: 12.66,
    refundsPoisha: 182_160,
    refundsBdt: 1_821.6,
  });

  // Refunds are reported separately, so B2's payable still counts on its own day.
  const revenueAfter = await api(
    '/organizer/events/1/reports/revenue?from=2026-12-30&to=2027-01-10',
    { token: auth.organizer },
  );
  assert.deepEqual(revenueAfter.body.totals, revenue.body.totals);
});

test('booking list: keyset pagination, search, status filter, Dhaka date filter and combined filters', async () => {
  const created = await createAppendixBBookings(seeded.eventId, seeded.customerId);
  const byName = new Map(created.map((item) => [item.name, item]));
  const [other] = await createCustomers(1);

  const extraPaid = await createPaidBooking(['A-9', 'A-10'], {
    token: other.token,
    now: '2027-01-11T10:00:00Z',
  });
  const extraPaidId = extraPaid.booking.id;
  const held = await holdSeats(other.token, ['G-10', 'G-11'], {
    now: '2027-01-12T10:00:00Z',
    idempotencyKey: 'report-held',
  });
  assert.equal(held.status, 201, JSON.stringify(held.body));
  const heldId = held.body.booking.id;

  // Full page walk with limit=2.
  const expectedOrder = [
    heldId,
    extraPaidId,
    byName.get('B6')!.bookingId,
    byName.get('B5')!.bookingId,
    byName.get('B4')!.bookingId,
    byName.get('B3')!.bookingId,
    byName.get('B2')!.bookingId,
    byName.get('B1')!.bookingId,
  ];
  const walked: number[] = [];
  const pageSizes: number[] = [];
  let cursor: string | null = null;
  do {
    const suffix: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';
    const page = await api(`/organizer/events/1/reports/bookings?limit=2${suffix}`, {
      token: auth.organizer,
    });
    assert.equal(page.status, 200, JSON.stringify(page.body));
    pageSizes.push(page.body.bookings.length);
    walked.push(...page.body.bookings.map((booking: any) => booking.id));
    cursor = page.body.nextCursor;
  } while (cursor);
  assert.deepEqual(pageSizes, [2, 2, 2, 2]);
  assert.deepEqual(walked, expectedOrder);

  const all = await api('/organizer/events/1/reports/bookings?limit=100', {
    token: auth.organizer,
  });
  const b6 = all.body.bookings.find((booking: any) => booking.id === byName.get('B6')!.bookingId);
  assert.deepEqual(b6, {
    id: byName.get('B6')!.bookingId,
    status: 'paid',
    userEmail: 'customer@example.com',
    userName: 'Test Customer',
    seatLabels: 'A-3, A-4, A-5, A-6, A-7, A-8',
    payablePoisha: 2_044_400,
    payableBdt: 20_444,
    createdAt: '2027-01-10T06:30:00.000Z',
    paidAt: '2027-01-10T06:30:00.000Z',
  });
  const heldRow = all.body.bookings.find((booking: any) => booking.id === heldId);
  assert.equal(heldRow.status, 'held');
  assert.equal(heldRow.paidAt, null);
  assert.equal(heldRow.seatLabels, 'G-10, G-11');

  const search = async (searchTerm: string, extra = '') => {
    const response = await api(
      `/organizer/events/1/reports/bookings?limit=100&search=${encodeURIComponent(searchTerm)}${extra}`,
      { token: auth.organizer },
    );
    assert.equal(response.status, 200, JSON.stringify(response.body));
    return response.body.bookings as any[];
  };
  assert.equal((await search('CUSTOMER@example.com')).length, 6);
  const byOther = await search(other.email.toUpperCase());
  assert.deepEqual(byOther.map((booking) => booking.id).sort((a, b) => a - b), [heldId, extraPaidId].sort((a, b) => a - b));
  assert.deepEqual(byOther.map((booking) => booking.status).sort(), ['held', 'paid']);
  // LIKE wildcards are escaped: a literal % is not a match-everything query.
  assert.equal((await search('%')).length, 0);
  assert.equal((await search('customer_')).length, 0);

  const paidList = await api('/organizer/events/1/reports/bookings?limit=100&status=paid', {
    token: auth.organizer,
  });
  assert.equal(paidList.body.bookings.length, 7);
  assert.ok(paidList.body.bookings.every((booking: any) => booking.status === 'paid'));
  const heldList = await api('/organizer/events/1/reports/bookings?limit=100&status=held', {
    token: auth.organizer,
  });
  assert.deepEqual(heldList.body.bookings.map((booking: any) => booking.id), [heldId]);

  // Dhaka business day Dec 30 contains B1 only; B2 is 00:15 on Dec 31 in Dhaka.
  const dec30 = await api(
    '/organizer/events/1/reports/bookings?from=2026-12-30&to=2026-12-30&limit=100',
    { token: auth.organizer },
  );
  assert.deepEqual(
    dec30.body.bookings.map((booking: any) => booking.id),
    [byName.get('B1')!.bookingId],
  );
  const jan5to11 = await api(
    '/organizer/events/1/reports/bookings?from=2027-01-05&to=2027-01-11&limit=100',
    { token: auth.organizer },
  );
  assert.deepEqual(
    jan5to11.body.bookings.map((booking: any) => booking.id),
    [extraPaidId, byName.get('B6')!.bookingId, byName.get('B5')!.bookingId],
  );
  const jan12held = await api(
    '/organizer/events/1/reports/bookings?from=2027-01-12&to=2027-01-12&status=held&search=' +
      encodeURIComponent(other.email),
    { token: auth.organizer },
  );
  assert.deepEqual(jan12held.body.bookings.map((booking: any) => booking.id), [heldId]);
});

test(
  'TC-22: reports on 200,000 paid bookings stay under 300 ms and use the same query count for 10 and 100 rows',
  { timeout: 180_000 },
  async () => {
    const load = await seedLoadTestEvent(seedOptions);
    assert.equal(load.bookings, 200_000);
    const eventId = load.eventId;

    const revenueUrl = `/organizer/events/${eventId}/reports/revenue?from=2027-01-01&to=2027-01-31`;
    const sectionsUrl = `/organizer/events/${eventId}/reports/sections?from=2027-01-01&to=2027-01-31`;
    const list10Url = `/organizer/events/${eventId}/reports/bookings?limit=10`;
    const list100Url = `/organizer/events/${eventId}/reports/bookings?limit=100`;
    const searchUrl = `/organizer/events/${eventId}/reports/bookings?limit=50&search=${encodeURIComponent('load+19999')}`;
    const filterUrl = `/organizer/events/${eventId}/reports/bookings?limit=50&status=paid&from=2027-01-10&to=2027-01-20`;

    const revenue = await api(revenueUrl, { token: auth.organizer });
    assert.equal(revenue.status, 200);
    assert.equal(revenue.body.days.length, 31);
    assert.equal(revenue.body.totals.bookings, 200_000);
    assert.equal(revenue.body.totals.revenuePoisha, 200_000 * 161_700);
    assert.equal(revenue.body.totals.revenueBdt, 323_400_000);
    assert.ok(revenue.body.days.every((day: any) => day.bookings > 0 && day.revenuePoisha === day.bookings * 161_700));

    const sections = await api(sectionsUrl, { token: auth.organizer });
    assert.equal(sections.status, 200);
    assert.equal(sections.body.sections.length, 20);
    assert.ok(sections.body.sections.every((section: any) => section.totalSeats === 10_000 && section.seatsSold === 10_000 && section.occupancyPercent === 100));
    assert.deepEqual(sections.body.totals, {
      totalSeats: 200_000,
      seatsSold: 200_000,
      occupancyPercent: 100,
      refundsPoisha: 0,
      refundsBdt: 0,
    });

    const list10 = await api(list10Url, { token: auth.organizer });
    const list100 = await api(list100Url, { token: auth.organizer });
    assert.equal(list10.body.bookings.length, 10);
    assert.equal(list100.body.bookings.length, 100);
    assert.ok(list10.body.nextCursor);
    assert.ok(list100.body.nextCursor);
    const searched = await api(searchUrl, { token: auth.organizer });
    assert.equal(searched.status, 200);
    assert.ok(searched.body.bookings.length >= 1);
    assert.ok(searched.body.bookings.every((booking: any) => booking.userEmail.includes('load+19999')));
    const filtered = await api(filterUrl, { token: auth.organizer });
    assert.equal(filtered.status, 200);
    assert.equal(filtered.body.bookings.length, 50);
    assert.ok(filtered.body.bookings.every((booking: any) => booking.status === 'paid'));

    // Page 5,001 via a cursor still uses the (created_at DESC, id DESC) index.
    const anchor = await query<{ created_at: Date; id: number }>(
      `SELECT created_at, id FROM bookings
       WHERE event_id = $1
       ORDER BY created_at DESC, id DESC
       OFFSET 100000 LIMIT 1`,
      [eventId],
    );
    const cursor = Buffer.from(
      JSON.stringify({ createdAt: anchor.rows[0].created_at.toISOString(), id: anchor.rows[0].id }),
    ).toString('base64url');
    const deepUrl = `/organizer/events/${eventId}/reports/bookings?limit=50&cursor=${encodeURIComponent(cursor)}`;
    const deep = await api(deepUrl, { token: auth.organizer });
    assert.equal(deep.status, 200, JSON.stringify(deep.body));
    assert.equal(deep.body.bookings.length, 50);
    const expectedAfter = await query<{ id: number }>(
      `SELECT id FROM bookings
       WHERE event_id = $1 AND (created_at, id) < ($2::timestamptz, $3::bigint)
       ORDER BY created_at DESC, id DESC LIMIT 50`,
      [eventId, anchor.rows[0].created_at.toISOString(), anchor.rows[0].id],
    );
    assert.deepEqual(
      deep.body.bookings.map((booking: any) => booking.id),
      expectedAfter.rows.map((row) => row.id),
    );

    // Query counts: one ownership query plus one report query, regardless of rows.
    const measureQueries = async (url: string): Promise<number> => {
      resetQueryCount();
      const response = await api(url, { token: auth.organizer });
      assert.equal(response.status, 200);
      return getQueryCount();
    };
    assert.equal(await measureQueries(list10Url), 2);
    assert.equal(await measureQueries(list100Url), 2);
    assert.equal(await measureQueries(revenueUrl), 2);
    assert.equal(
      await measureQueries(`/organizer/events/${eventId}/reports/revenue?from=2026-12-31&to=2027-01-10`),
      2,
    );
    assert.equal(await measureQueries(sectionsUrl), 2);
    assert.equal(await measureQueries(searchUrl), 2);
    assert.equal(await measureQueries(filterUrl), 2);
    assert.equal(await measureQueries(deepUrl), 2);

    // Latency, measured after one warm-up request per endpoint.
    const urls = [revenueUrl, sectionsUrl, list100Url, searchUrl, filterUrl, deepUrl];
    const timings: Record<string, number[]> = {};
    for (const url of urls) {
      await api(url, { token: auth.organizer });
      timings[url] = [];
      for (let run = 0; run < 3; run += 1) {
        const started = performance.now();
        const response = await api(url, { token: auth.organizer });
        const elapsed = performance.now() - started;
        assert.equal(response.status, 200);
        timings[url].push(Number(elapsed.toFixed(1)));
      }
    }
    for (const [url, samples] of Object.entries(timings)) {
      assert.ok(
        samples.every((sample) => sample < 300),
        `${url} took ${samples.join(', ')} ms`,
      );
    }
    console.log('TC-22 latency samples (ms):', JSON.stringify(timings));
    void pool;
  },
);
