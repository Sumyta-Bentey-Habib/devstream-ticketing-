import { PoolClient } from 'pg';
import venue from '../seed/venue.json';
import { hashPassword } from '../lib/auth';
import { pool, withTransaction } from '../lib/db';

export interface SeedOptions {
  customerEmail: string;
  customerPassword: string;
  organizerEmail: string;
  organizerPassword: string;
  startsAt?: string;
  eventName?: string;
}

export interface SeededEvent {
  eventId: number;
  customerId: number;
  organizerId: number;
}

export function validateSeedOptions(options: SeedOptions): void {
  if (!options.customerEmail || !options.customerPassword) {
    throw new Error('SEED_CUSTOMER_EMAIL and SEED_CUSTOMER_PASSWORD are required');
  }
  if (!options.organizerEmail || !options.organizerPassword) {
    throw new Error('SEED_ORGANIZER_EMAIL and SEED_ORGANIZER_PASSWORD are required');
  }
}

export async function seedVenueIntoClient(
  client: PoolClient,
  options: SeedOptions,
): Promise<SeededEvent> {
  validateSeedOptions(options);
  const createdAt = new Date();

  const organizer = await client.query<{ id: number }>(
    `INSERT INTO users (email, name, password_hash, role, created_at)
     VALUES ($1, 'Test Organizer', $2, 'organizer', $3)
     ON CONFLICT (email) DO UPDATE SET role = 'organizer', password_hash = EXCLUDED.password_hash
     RETURNING id`,
    [options.organizerEmail.toLowerCase(), hashPassword(options.organizerPassword), createdAt],
  );
  const customer = await client.query<{ id: number }>(
    `INSERT INTO users (email, name, password_hash, role, created_at)
     VALUES ($1, 'Test Customer', $2, 'customer', $3)
     ON CONFLICT (email) DO UPDATE SET role = 'customer', password_hash = EXCLUDED.password_hash
     RETURNING id`,
    [options.customerEmail.toLowerCase(), hashPassword(options.customerPassword), createdAt],
  );

  const organizerId = organizer.rows[0].id;
  const customerId = customer.rows[0].id;
  const field = venue.event;

  const event = await client.query<{ id: number }>(
    `INSERT INTO events (
       organizer_id, name, venue, starts_at, timezone, max_seats_per_booking, hold_minutes,
       service_fee_bps, service_fee_min_poisha, service_fee_max_poisha, vat_bps,
       refund_tiers, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     RETURNING id`,
    [
      organizerId,
      options.eventName ?? field.name,
      field.venue,
      options.startsAt ?? field.startsAt,
      field.timezone,
      field.maxSeatsPerBooking,
      field.holdMinutes,
      field.serviceFeeBps,
      field.serviceFeeMinPoisha,
      field.serviceFeeMaxPoisha,
      field.vatBps,
      JSON.stringify(field.refundTiers),
      createdAt,
    ],
  );
  const eventId = event.rows[0].id;

  for (const section of venue.sections) {
    const sectionRow = await client.query<{ id: number }>(
      `INSERT INTO sections (event_id, name, price_poisha, sort_order)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [eventId, section.name, section.pricePoisha, section.sortOrder],
    );
    const sectionId = sectionRow.rows[0].id;
    const rows = section.rows as string[];
    const seatNumbers = Array.from({ length: section.seatsPerRow }, (_, index) => index + 1);
    const rowLabels: string[] = [];
    const numbers: number[] = [];
    const labels: string[] = [];
    for (const row of rows) {
      for (const seatNumber of seatNumbers) {
        rowLabels.push(row);
        numbers.push(seatNumber);
        labels.push(`${row}-${seatNumber}`);
      }
    }
    await client.query(
      `INSERT INTO seats (event_id, section_id, row_label, seat_number, label)
       SELECT $1, $2, r, n, l
       FROM unnest($3::text[], $4::int[], $5::text[]) AS t(r, n, l)`,
      [eventId, sectionId, rowLabels, numbers, labels],
    );
  }

  for (const promotion of venue.promotions) {
    await client.query(
      `INSERT INTO promotions (event_id, kind, config, active)
       VALUES ($1, $2, $3, true)`,
      [eventId, promotion.kind, JSON.stringify(promotion.config)],
    );
  }

  return { eventId, customerId, organizerId };
}

export async function resetDatabase(): Promise<void> {
  await pool.query(`
    TRUNCATE TABLE
      refunds, tickets, jobs, webhooks, payments, seat_claims, booking_seats,
      bookings, promotions, seats, sections, events, users
    RESTART IDENTITY CASCADE
  `);
}

// Wipes everything and loads the default venue. Used by tests and by the
// optional fresh-seed script.
export async function resetAndSeed(options: SeedOptions): Promise<SeededEvent> {
  await resetDatabase();
  return withTransaction((client) => seedVenueIntoClient(client, options));
}

// Adds the venue without deleting existing data. Safe to run on every start.
export async function ensureSeeded(options: SeedOptions): Promise<SeededEvent> {
  validateSeedOptions(options);
  return withTransaction(async (client) => {
    const existingEvent = await client.query<{ id: number; organizer_id: number }>(
      `SELECT e.id, e.organizer_id
       FROM events e JOIN users u ON u.id = e.organizer_id
       WHERE e.name = $1 AND u.email = $2
       ORDER BY e.id LIMIT 1`,
      [options.eventName ?? venue.event.name, options.organizerEmail.toLowerCase()],
    );
    if (existingEvent.rowCount) {
      const organizer = await client.query<{ id: number }>(
        'SELECT id FROM users WHERE email = $1',
        [options.organizerEmail.toLowerCase()],
      );
      const customer = await client.query<{ id: number }>(
        'SELECT id FROM users WHERE email = $1',
        [options.customerEmail.toLowerCase()],
      );
      return {
        eventId: existingEvent.rows[0].id,
        organizerId: organizer.rows[0].id,
        customerId: customer.rows[0].id,
      };
    }
    return seedVenueIntoClient(client, options);
  });
}
