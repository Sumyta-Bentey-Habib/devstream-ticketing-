import { query } from '../lib/db';
import { ApiError } from '../lib/errors';

export interface ReportEvent {
  id: number;
  organizer_id: number;
  timezone: string;
}

export interface RevenueDay {
  date: string;
  revenuePoisha: number;
  revenueBdt: number;
  bookings: number;
}

export interface RevenueReport {
  eventId: number;
  from: string;
  to: string;
  timezone: string;
  days: RevenueDay[];
  totals: { revenuePoisha: number; revenueBdt: number; bookings: number };
}

function assertDateRange(from: string, to: string): void {
  const pattern = /^\d{4}-\d{2}-\d{2}$/;
  if (!pattern.test(from) || !pattern.test(to)) {
    throw new ApiError(400, 'BAD_DATE', 'Dates must look like YYYY-MM-DD.');
  }
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end) || start > end) {
    throw new ApiError(400, 'BAD_DATE', 'The start date must not be after the end date.');
  }
  if (end - start > 366 * 24 * 3_600_000) {
    throw new ApiError(400, 'BAD_DATE', 'Please choose a range of one year or less.');
  }
}

export async function revenueReport(
  event: ReportEvent,
  from: string,
  to: string,
): Promise<RevenueReport> {
  assertDateRange(from, to);
  const result = await query<{ day: string; revenue_poisha: number; bookings: number }>(
    `WITH bounds AS (
       SELECT ($2::date::timestamp AT TIME ZONE $4) AS lo,
              (($3::date + 1)::timestamp AT TIME ZONE $4) AS hi
     ),
     days AS (
       SELECT generate_series($2::date, $3::date, interval '1 day')::date AS day
     ),
     sales AS (
       SELECT (b.paid_at AT TIME ZONE $4)::date AS day,
              SUM(b.payable_poisha) AS revenue_poisha,
              COUNT(*) AS bookings
       FROM bookings b, bounds
       WHERE b.event_id = $1
         AND b.status IN ('paid', 'cancelled')
         AND b.paid_at >= bounds.lo
         AND b.paid_at < bounds.hi
       GROUP BY 1
     )
     SELECT d.day::text AS day,
            COALESCE(s.revenue_poisha, 0) AS revenue_poisha,
            COALESCE(s.bookings, 0) AS bookings
     FROM days d LEFT JOIN sales s ON s.day = d.day
     ORDER BY d.day`,
    [event.id, from, to, event.timezone],
  );

  const days = result.rows.map((row) => ({
    date: row.day,
    revenuePoisha: row.revenue_poisha,
    revenueBdt: row.revenue_poisha / 100,
    bookings: row.bookings,
  }));
  const revenuePoisha = days.reduce((sum, day) => sum + day.revenuePoisha, 0);
  const bookings = days.reduce((sum, day) => sum + day.bookings, 0);
  return {
    eventId: event.id,
    from,
    to,
    timezone: event.timezone,
    days,
    totals: { revenuePoisha, revenueBdt: revenuePoisha / 100, bookings },
  };
}

export interface SectionReportRow {
  sectionId: number;
  name: string;
  totalSeats: number;
  seatsSold: number;
  occupancyPercent: number;
  refundsPoisha: number;
  refundsBdt: number;
}

export interface SectionReport {
  eventId: number;
  from: string;
  to: string;
  timezone: string;
  sections: SectionReportRow[];
  totals: {
    totalSeats: number;
    seatsSold: number;
    occupancyPercent: number;
    refundsPoisha: number;
    refundsBdt: number;
  };
}

export async function sectionReport(
  event: ReportEvent,
  from: string,
  to: string,
): Promise<SectionReport> {
  assertDateRange(from, to);
  const result = await query<{
    section_id: number;
    name: string;
    total_seats: number;
    seats_sold: number;
    occupancy_percent: number;
    refunds_poisha: number;
  }>(
    `WITH bounds AS (
       SELECT ($2::date::timestamp AT TIME ZONE $4) AS lo,
              (($3::date + 1)::timestamp AT TIME ZONE $4) AS hi
     ),
     section_seats AS (
       SELECT section_id, COUNT(*) AS total_seats
       FROM seats WHERE event_id = $1 GROUP BY section_id
     ),
     sold AS (
       SELECT section_id, COUNT(*) AS seats_sold
       FROM seat_claims WHERE event_id = $1 AND kind = 'sold'
       GROUP BY section_id
     ),
     refunded AS (
       SELECT r.section_id, SUM(r.amount_poisha) AS refunds_poisha
       FROM refunds r, bounds
       WHERE r.event_id = $1 AND r.created_at >= bounds.lo AND r.created_at < bounds.hi
       GROUP BY r.section_id
     )
     SELECT sec.id AS section_id, sec.name,
            COALESCE(ss.total_seats, 0) AS total_seats,
            COALESCE(sold.seats_sold, 0) AS seats_sold,
            COALESCE(ROUND(100.0 * COALESCE(sold.seats_sold, 0) / NULLIF(ss.total_seats, 0), 2), 0) AS occupancy_percent,
            COALESCE(refunded.refunds_poisha, 0) AS refunds_poisha
     FROM sections sec
     LEFT JOIN section_seats ss ON ss.section_id = sec.id
     LEFT JOIN sold ON sold.section_id = sec.id
     LEFT JOIN refunded ON refunded.section_id = sec.id
     WHERE sec.event_id = $1
     ORDER BY sec.sort_order, sec.id`,
    [event.id, from, to, event.timezone],
  );

  const sections = result.rows.map((row) => ({
    sectionId: row.section_id,
    name: row.name,
    totalSeats: row.total_seats,
    seatsSold: row.seats_sold,
    occupancyPercent: Number(row.occupancy_percent),
    refundsPoisha: row.refunds_poisha,
    refundsBdt: row.refunds_poisha / 100,
  }));
  const totalSeats = sections.reduce((sum, row) => sum + row.totalSeats, 0);
  const seatsSold = sections.reduce((sum, row) => sum + row.seatsSold, 0);
  const refundsPoisha = sections.reduce((sum, row) => sum + row.refundsPoisha, 0);
  return {
    eventId: event.id,
    from,
    to,
    timezone: event.timezone,
    sections,
    totals: {
      totalSeats,
      seatsSold,
      occupancyPercent: totalSeats === 0 ? 0 : Number(((100 * seatsSold) / totalSeats).toFixed(2)),
      refundsPoisha,
      refundsBdt: refundsPoisha / 100,
    },
  };
}

export interface BookingListParams {
  search?: string;
  status?: string;
  from?: string;
  to?: string;
  limit?: number;
  cursor?: string;
}

export interface BookingListRow {
  id: number;
  status: string;
  userEmail: string;
  userName: string;
  seatLabels: string;
  payablePoisha: number;
  payableBdt: number;
  createdAt: string;
  paidAt: string | null;
}

export interface BookingListResponse {
  bookings: BookingListRow[];
  nextCursor: string | null;
}

const BOOKING_STATUSES = new Set(['held', 'expired', 'paid', 'cancelled', 'refund_due']);

function encodeCursor(createdAt: string, id: number): string {
  return Buffer.from(JSON.stringify({ createdAt, id })).toString('base64url');
}

function decodeCursor(cursor: string): { createdAt: string; id: number } {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      createdAt?: unknown;
      id?: unknown;
    };
    if (
      typeof parsed.createdAt !== 'string' ||
      Number.isNaN(Date.parse(parsed.createdAt)) ||
      typeof parsed.id !== 'number' ||
      !Number.isInteger(parsed.id) ||
      parsed.id <= 0
    ) {
      throw new Error('bad cursor');
    }
    return { createdAt: parsed.createdAt, id: parsed.id };
  } catch {
    throw new ApiError(400, 'BAD_CURSOR', 'The pagination cursor is not valid.');
  }
}

export async function bookingListReport(
  event: ReportEvent,
  params: BookingListParams,
): Promise<BookingListResponse> {
  const limit = Math.min(Math.max(Math.trunc(params.limit ?? 50), 1), 200);
  if (params.status && !BOOKING_STATUSES.has(params.status)) {
    throw new ApiError(400, 'BAD_STATUS', 'Unknown booking status.');
  }
  if (params.from || params.to) {
    if (!params.from || !params.to) {
      throw new ApiError(400, 'BAD_DATE', 'Both from and to are required together.');
    }
    assertDateRange(params.from, params.to);
  }

  const conditions: string[] = ['b.event_id = $1'];
  const values: unknown[] = [event.id];
  const add = (value: unknown): string => {
    values.push(value);
    return `$${values.length}`;
  };

  if (params.status) {
    // The status predicate uses a cast to keep the parameter type simple.
    conditions.push(`b.status = ${add(params.status)}`);
  }
  if (params.search && params.search.trim()) {
    // Escape LIKE wildcards so "a_b" matches a literal underscore.
    const term = params.search.trim().replace(/[\\%_]/g, (char) => `\\${char}`);
    const pattern = `%${term}%`;
    conditions.push(`u.email ILIKE ${add(pattern)} ESCAPE '\\'`);
  }
  if (params.from && params.to) {
    const tz = add(event.timezone);
    const fromParam = add(params.from);
    const toParam = add(params.to);
    conditions.push(`b.created_at >= (${fromParam}::date::timestamp AT TIME ZONE ${tz})`);
    conditions.push(`b.created_at < ((${toParam}::date + 1)::timestamp AT TIME ZONE ${tz})`);
  }
  if (params.cursor) {
    const decoded = decodeCursor(params.cursor);
    const createdParam = add(decoded.createdAt);
    const idParam = add(decoded.id);
    conditions.push(
      `(b.created_at, b.id) < (${createdParam}::timestamptz, ${idParam}::bigint)`,
    );
  }
  const limitParam = add(limit + 1);

  const result = await query<{
    id: number;
    status: string;
    user_email: string;
    user_name: string;
    seat_labels: string | null;
    payable_poisha: number;
    payable_bdt: number;
    created_at: Date;
    paid_at: Date | null;
  }>(
    `SELECT b.id, b.status, u.email AS user_email, u.name AS user_name,
            (SELECT string_agg(bs.seat_label, ', ' ORDER BY bs.row_label, bs.seat_number)
             FROM booking_seats bs WHERE bs.booking_id = b.id) AS seat_labels,
            b.payable_poisha, b.payable_bdt, b.created_at, b.paid_at
     FROM bookings b
     JOIN users u ON u.id = b.user_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY b.created_at DESC, b.id DESC
     LIMIT ${limitParam}`,
    values,
  );

  const hasMore = result.rows.length > limit;
  const rows = hasMore ? result.rows.slice(0, limit) : result.rows;
  const last = rows[rows.length - 1];
  const nextCursor =
    hasMore && last ? encodeCursor(last.created_at.toISOString(), last.id) : null;

  return {
    bookings: rows.map((row) => ({
      id: row.id,
      status: row.status,
      userEmail: row.user_email,
      userName: row.user_name,
      seatLabels: row.seat_labels ?? '',
      payablePoisha: row.payable_poisha,
      payableBdt: row.payable_bdt,
      createdAt: row.created_at.toISOString(),
      paidAt: row.paid_at ? row.paid_at.toISOString() : null,
    })),
    nextCursor,
  };
}
