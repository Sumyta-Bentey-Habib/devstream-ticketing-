import { hashPassword } from '../lib/auth';
import { pool } from '../lib/db';
import { ensureSeeded, SeedOptions } from './seed';

export const LOAD_BOOKING_COUNT = 200_000;
const USER_COUNT = 20_000;
const SECTION_COUNT = 20;
const SEATS_PER_SECTION = 10_000;
export const LOAD_EVENT_NAME = 'Load Test Event';

export interface LoadTestResult {
  eventId: number;
  organizerId: number;
  bookings: number;
  created: boolean;
}

// Creates 200,000 paid bookings (one seat each) for a large synthetic event.
// Set-based SQL inserts all 200k rows in one go instead of 200,000 round trips.
export async function seedLoadTestEvent(options: SeedOptions): Promise<LoadTestResult> {
  const seeded = await ensureSeeded(options);

  const existing = await pool.query<{ id: number; bookings: number }>(
    `SELECT e.id,
            (SELECT count(*) FROM bookings b WHERE b.event_id = e.id) AS bookings
     FROM events e WHERE e.name = $1 AND e.organizer_id = $2 LIMIT 1`,
    [LOAD_EVENT_NAME, seeded.organizerId],
  );
  if (existing.rows[0] && existing.rows[0].bookings > 0) {
    return {
      eventId: existing.rows[0].id,
      organizerId: seeded.organizerId,
      bookings: existing.rows[0].bookings,
      created: false,
    };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL synchronous_commit = off');

    const existingEvent = existing.rows[0];
    let eventId = existingEvent?.id;
    if (!eventId) {
      const event = await client.query<{ id: number }>(
        `INSERT INTO events (
           organizer_id, name, venue, starts_at, timezone, max_seats_per_booking, hold_minutes,
           service_fee_bps, service_fee_min_poisha, service_fee_max_poisha, vat_bps,
           refund_tiers, created_at
         ) VALUES ($1,$2,'Load Test Hall','2027-03-01T13:00:00Z','Asia/Dhaka',6,8,250,4000,15000,500,$3,now())
         RETURNING id`,
        [
          seeded.organizerId,
          LOAD_EVENT_NAME,
          JSON.stringify([
            { minHours: 72, percent: 90 },
            { minHours: 24, percent: 50 },
            { minHours: 0, percent: 0 },
          ]),
        ],
      );
      eventId = event.rows[0].id;

      await client.query(
        `INSERT INTO sections (event_id, name, price_poisha, sort_order)
         SELECT $1, 'GA-' || lpad(sec::text, 2, '0'), 1500 * 100, sec
         FROM generate_series(1, $2) AS sec`,
        [eventId, SECTION_COUNT],
      );

      const sectionRows = await client.query<{ id: number; sort_order: number }>(
        'SELECT id, sort_order FROM sections WHERE event_id = $1 ORDER BY sort_order',
        [eventId],
      );
      const sectionIds = sectionRows.rows.map((row) => row.id);

      await client.query(
        `INSERT INTO seats (event_id, section_id, row_label, seat_number, label)
         SELECT $1,
                ($2::bigint[])[((s - 1) / $3) + 1],
                'S' || lpad((((s - 1) / $3) + 1)::text, 2, '0')
                  || '-R' || ((((s - 1) % $3) / 100) + 1),
                ((s - 1) % 100) + 1,
                'S' || lpad((((s - 1) / $3) + 1)::text, 2, '0')
                  || '-R' || ((((s - 1) % $3) / 100) + 1)
                  || '-' || (((s - 1) % 100) + 1)
         FROM generate_series(1, $4) AS s`,
        [eventId, sectionIds, SEATS_PER_SECTION, SECTION_COUNT * SEATS_PER_SECTION],
      );
    }

    await client.query(
      `INSERT INTO users (email, name, password_hash, role, created_at)
       SELECT 'load+' || lpad(i::text, 5, '0') || '@load.test',
              'Load User ' || i,
              $1,
              'customer',
              now()
       FROM generate_series(1, $2) AS i
       ON CONFLICT (email) DO NOTHING`,
      [hashPassword('loadtest123'), USER_COUNT],
    );

    await client.query(`
      CREATE TEMP TABLE load_users ON COMMIT DROP AS
      SELECT id AS user_id, row_number() OVER (ORDER BY id) AS seq
      FROM users WHERE email LIKE 'load+%@load.test'
    `);
    const userCount = Number(
      (await client.query<{ count: number }>('SELECT count(*) AS count FROM load_users')).rows[0].count,
    );

    await client.query(
      `INSERT INTO bookings (
         user_id, event_id, status, idempotency_key, coupon_code, pricing_at, hold_expires_at,
         gross_poisha, early_bird_poisha, subtotal_poisha, group_discount_poisha,
         coupon_discount_poisha, discount_poisha, discount_kind, service_fee_poisha,
         vat_poisha, payable_poisha, payable_bdt, created_at, paid_at
       )
       SELECT lu.user_id, $1, 'paid', 'load-b-' || i, NULL, ts, ts + interval '8 minutes',
              150000, 0, 150000, 0, 0, 0, NULL, 4000, 7700, 161700, 1617, ts, ts
       FROM (
         SELECT i,
                timestamptz '2027-01-01 00:00:00+00'
                  + (((i - 1) % 30) * interval '1 day')
                  + (((i * 37) % 86400) * interval '1 second') AS ts
         FROM generate_series(1, $2) AS i
       ) AS g
       JOIN load_users lu ON lu.seq = ((g.i - 1) % $3) + 1`,
      [eventId, LOAD_BOOKING_COUNT, userCount],
    );

    await client.query(`
      CREATE TEMP TABLE load_bookings ON COMMIT DROP AS
      SELECT id AS booking_id, split_part(idempotency_key, '-', 3)::int AS seq,
             created_at, paid_at
      FROM bookings WHERE event_id = ${eventId} AND idempotency_key LIKE 'load-b-%'
    `);
    await client.query(`
      CREATE TEMP TABLE load_seats ON COMMIT DROP AS
      SELECT id AS seat_id, section_id, label, row_label, seat_number,
             row_number() OVER (ORDER BY id) AS seq
      FROM seats WHERE event_id = ${eventId}
    `);

    await client.query(
      `INSERT INTO booking_seats (
         booking_id, seat_id, event_id, section_id, seat_label, row_label, seat_number,
         price_poisha, early_bird_poisha, net_poisha
       )
       SELECT lb.booking_id, ls.seat_id, $1, ls.section_id, ls.label, ls.row_label, ls.seat_number,
              150000, 0, 150000
       FROM load_bookings lb JOIN load_seats ls ON ls.seq = lb.seq`,
      [eventId],
    );

    await client.query(
      `INSERT INTO payments (booking_id, payment_ref, amount_bdt, status, failure_reason, created_at, updated_at)
       SELECT lb.booking_id, 'LOADPAY-' || lb.seq, 1617, 'succeeded', NULL, lb.paid_at, lb.paid_at
       FROM load_bookings lb
       ORDER BY lb.seq`,
    );

    await client.query(
      `INSERT INTO seat_claims (seat_id, event_id, section_id, booking_id, kind, expires_at, created_at)
       SELECT ls.seat_id, $1, ls.section_id, lb.booking_id, 'sold', NULL, lb.paid_at
       FROM load_bookings lb JOIN load_seats ls ON ls.seq = lb.seq`,
      [eventId],
    );

    await client.query(
      `INSERT INTO tickets (booking_id, seat_id, code, created_at)
       SELECT bs.booking_id, bs.seat_id, 'TKT-' || bs.booking_id || '-' || bs.seat_id, lb.paid_at
       FROM booking_seats bs JOIN load_bookings lb ON lb.booking_id = bs.booking_id`,
    );

    await client.query('COMMIT');
    await client.query(
      'ANALYZE users, events, sections, seats, bookings, booking_seats, seat_claims, payments, tickets',
    );
    return { eventId, organizerId: seeded.organizerId, bookings: LOAD_BOOKING_COUNT, created: true };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
