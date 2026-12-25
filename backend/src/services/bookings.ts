import { randomBytes } from 'node:crypto';
import { PoolClient, QueryResultRow } from 'pg';
import { now } from '../lib/clock';
import { pool, query, withTransaction } from '../lib/db';
import { ApiError } from '../lib/errors';
import { publishSeatUpdate, SeatChange } from '../lib/realtime';
import { findNewLonelySeats, RuleViolation, SeatPosition } from '../domain/lonely';
import { PricingConfig, PromotionRow, priceBooking, refundForSeat } from '../domain/pricing';

export type BookingStatus = 'held' | 'expired' | 'paid' | 'cancelled' | 'refund_due';

interface EventRow {
  id: number;
  organizer_id: number;
  name: string;
  venue: string;
  starts_at: Date;
  timezone: string;
  max_seats_per_booking: number;
  hold_minutes: number;
  service_fee_bps: number;
  service_fee_min_poisha: number;
  service_fee_max_poisha: number;
  vat_bps: number;
  refund_tiers: Array<{ minHours: number; percent: number }>;
  seat_version: number;
}

interface SeatWithSection {
  id: number;
  label: string;
  row_label: string;
  seat_number: number;
  section_id: number;
  section_name: string;
  price_poisha: number;
}

interface BookingRow {
  id: number;
  user_id: number;
  event_id: number;
  status: BookingStatus;
  idempotency_key: string;
  coupon_code: string | null;
  pricing_at: Date;
  hold_expires_at: Date;
  gross_poisha: number;
  early_bird_poisha: number;
  subtotal_poisha: number;
  group_discount_poisha: number;
  coupon_discount_poisha: number;
  discount_poisha: number;
  discount_kind: 'group' | 'coupon' | null;
  service_fee_poisha: number;
  vat_poisha: number;
  payable_poisha: number;
  payable_bdt: number;
  created_at: Date;
  paid_at: Date | null;
  cancelled_at: Date | null;
  event_name: string;
  event_starts_at: Date;
  event_timezone: string;
  event_venue: string;
  customer_email?: string;
  customer_name?: string;
}

interface BookingSeatRow {
  id: number;
  booking_id: number;
  seat_id: number;
  event_id: number;
  section_id: number;
  section_name: string;
  seat_label: string;
  row_label: string;
  seat_number: number;
  price_poisha: number;
  early_bird_poisha: number;
  net_poisha: number;
  cancelled_at: Date | null;
  refund_poisha: number;
  refund_percent: number;
}

export interface BookingResponse {
  id: number;
  userId: number;
  eventId: number;
  eventName: string;
  eventVenue: string;
  eventStartsAt: Date;
  eventTimezone: string;
  status: BookingStatus;
  couponCode: string | null;
  pricingAt: Date;
  holdExpiresAt: Date;
  createdAt: Date;
  paidAt: Date | null;
  cancelledAt: Date | null;
  pricing: {
    grossPoisha: number;
    earlyBirdPoisha: number;
    subtotalPoisha: number;
    groupDiscountPoisha: number;
    couponDiscountPoisha: number;
    discountPoisha: number;
    discountKind: 'group' | 'coupon' | null;
    serviceFeePoisha: number;
    vatPoisha: number;
    payablePoisha: number;
    payableBdt: number;
  };
  seats: Array<{
    seatId: number;
    label: string;
    rowLabel: string;
    seatNumber: number;
    sectionId: number;
    sectionName: string;
    pricePoisha: number;
    earlyBirdPoisha: number;
    netPoisha: number;
    cancelledAt: Date | null;
    refundPoisha: number;
    refundPercent: number;
  }>;
  tickets: Array<{ code: string; seatId: number; seatLabel: string }>;
  totalRefundPoisha: number;
}

type FetchResult<T> = Promise<{ rows: T[]; rowCount: number | null }>;
type Exec = <T extends QueryResultRow = QueryResultRow>(sql: string, params?: unknown[]) => FetchResult<T>;

const poolExec: Exec = (sql, params = []) => pool.query(sql, params as never[]);

function clientExec(client: PoolClient): Exec {
  return (sql, params = []) => client.query(sql, params as never[]);
}

function pricingConfigFromEvent(event: EventRow): PricingConfig {
  return {
    serviceFeeBps: event.service_fee_bps,
    serviceFeeMinPoisha: event.service_fee_min_poisha,
    serviceFeeMaxPoisha: event.service_fee_max_poisha,
    vatBps: event.vat_bps,
  };
}

export function displayStatus(status: BookingStatus, holdExpiresAt: Date, at: Date): BookingStatus {
  if (status === 'held' && holdExpiresAt.getTime() <= at.getTime()) return 'expired';
  return status;
}

async function loadBookingResponse(
  exec: Exec,
  bookingId: number,
  at: Date,
): Promise<BookingResponse | null> {
  const bookingResult = await exec<BookingRow>(
    `SELECT b.*, e.name AS event_name, e.starts_at AS event_starts_at,
            e.timezone AS event_timezone, e.venue AS event_venue
     FROM bookings b
     JOIN events e ON e.id = b.event_id
     WHERE b.id = $1`,
    [bookingId],
  );
  const booking = bookingResult.rows[0];
  if (!booking) return null;

  const seatsResult = await exec<BookingSeatRow>(
    `SELECT bs.*, sec.name AS section_name
     FROM booking_seats bs
     JOIN sections sec ON sec.id = bs.section_id
     WHERE bs.booking_id = $1
     ORDER BY bs.row_label, bs.seat_number`,
    [bookingId],
  );
  const ticketsResult = await exec<{ code: string; seat_id: number; seat_label: string }>(
    `SELECT t.code, t.seat_id, s.label AS seat_label
     FROM tickets t
     JOIN seats s ON s.id = t.seat_id
     WHERE t.booking_id = $1
     ORDER BY s.row_label, s.seat_number`,
    [bookingId],
  );

  const seats = seatsResult.rows.map((seat) => ({
    seatId: seat.seat_id,
    label: seat.seat_label,
    rowLabel: seat.row_label,
    seatNumber: seat.seat_number,
    sectionId: seat.section_id,
    sectionName: seat.section_name,
    pricePoisha: seat.price_poisha,
    earlyBirdPoisha: seat.early_bird_poisha,
    netPoisha: seat.net_poisha,
    cancelledAt: seat.cancelled_at,
    refundPoisha: seat.refund_poisha,
    refundPercent: seat.refund_percent,
  }));

  return {
    id: booking.id,
    userId: booking.user_id,
    eventId: booking.event_id,
    eventName: booking.event_name,
    eventVenue: booking.event_venue,
    eventStartsAt: booking.event_starts_at,
    eventTimezone: booking.event_timezone,
    status: displayStatus(booking.status, booking.hold_expires_at, at),
    couponCode: booking.coupon_code,
    pricingAt: booking.pricing_at,
    holdExpiresAt: booking.hold_expires_at,
    createdAt: booking.created_at,
    paidAt: booking.paid_at,
    cancelledAt: booking.cancelled_at,
    pricing: {
      grossPoisha: booking.gross_poisha,
      earlyBirdPoisha: booking.early_bird_poisha,
      subtotalPoisha: booking.subtotal_poisha,
      groupDiscountPoisha: booking.group_discount_poisha,
      couponDiscountPoisha: booking.coupon_discount_poisha,
      discountPoisha: booking.discount_poisha,
      discountKind: booking.discount_kind,
      serviceFeePoisha: booking.service_fee_poisha,
      vatPoisha: booking.vat_poisha,
      payablePoisha: booking.payable_poisha,
      payableBdt: booking.payable_bdt,
    },
    seats,
    tickets: ticketsResult.rows.map((ticket) => ({
      code: ticket.code,
      seatId: ticket.seat_id,
      seatLabel: ticket.seat_label,
    })),
    totalRefundPoisha: seats.reduce((sum, seat) => sum + seat.refundPoisha, 0),
  };
}

export async function getBookingForUser(
  bookingId: number,
  userId: number,
): Promise<BookingResponse | null> {
  const at = now();
  const response = await loadBookingResponse(poolExec, bookingId, at);
  if (!response || response.userId !== userId) return null;
  return response;
}

export async function listBookingsForUser(userId: number): Promise<BookingResponse[]> {
  const at = now();
  const bookingResult = await query<BookingRow>(
    `SELECT b.*, e.name AS event_name, e.starts_at AS event_starts_at,
            e.timezone AS event_timezone, e.venue AS event_venue
     FROM bookings b
     JOIN events e ON e.id = b.event_id
     WHERE b.user_id = $1
     ORDER BY b.created_at DESC, b.id DESC
     LIMIT 100`,
    [userId],
  );
  if (bookingResult.rows.length === 0) return [];

  const ids = bookingResult.rows.map((row) => row.id);
  const seatsResult = await query<BookingSeatRow>(
    `SELECT bs.*, sec.name AS section_name
     FROM booking_seats bs
     JOIN sections sec ON sec.id = bs.section_id
     WHERE bs.booking_id = ANY($1::bigint[])
     ORDER BY bs.row_label, bs.seat_number`,
    [ids],
  );
  const ticketsResult = await query<{ booking_id: number; code: string; seat_id: number; seat_label: string }>(
    `SELECT t.booking_id, t.code, t.seat_id, s.label AS seat_label
     FROM tickets t JOIN seats s ON s.id = t.seat_id
     WHERE t.booking_id = ANY($1::bigint[])`,
    [ids],
  );

  const seatsByBooking = new Map<number, BookingSeatRow[]>();
  for (const seat of seatsResult.rows) {
    const list = seatsByBooking.get(seat.booking_id) ?? [];
    list.push(seat);
    seatsByBooking.set(seat.booking_id, list);
  }
  const ticketsByBooking = new Map<number, Array<{ code: string; seatId: number; seatLabel: string }>>();
  for (const ticket of ticketsResult.rows) {
    const list = ticketsByBooking.get(ticket.booking_id) ?? [];
    list.push({ code: ticket.code, seatId: ticket.seat_id, seatLabel: ticket.seat_label });
    ticketsByBooking.set(ticket.booking_id, list);
  }

  return bookingResult.rows.map((booking) => {
    const seats = (seatsByBooking.get(booking.id) ?? []).map((seat) => ({
      seatId: seat.seat_id,
      label: seat.seat_label,
      rowLabel: seat.row_label,
      seatNumber: seat.seat_number,
      sectionId: seat.section_id,
      sectionName: seat.section_name,
      pricePoisha: seat.price_poisha,
      earlyBirdPoisha: seat.early_bird_poisha,
      netPoisha: seat.net_poisha,
      cancelledAt: seat.cancelled_at,
      refundPoisha: seat.refund_poisha,
      refundPercent: seat.refund_percent,
    }));
    return {
      id: booking.id,
      userId: booking.user_id,
      eventId: booking.event_id,
      eventName: booking.event_name,
      eventVenue: booking.event_venue,
      eventStartsAt: booking.event_starts_at,
      eventTimezone: booking.event_timezone,
      status: displayStatus(booking.status, booking.hold_expires_at, at),
      couponCode: booking.coupon_code,
      pricingAt: booking.pricing_at,
      holdExpiresAt: booking.hold_expires_at,
      createdAt: booking.created_at,
      paidAt: booking.paid_at,
      cancelledAt: booking.cancelled_at,
      pricing: {
        grossPoisha: booking.gross_poisha,
        earlyBirdPoisha: booking.early_bird_poisha,
        subtotalPoisha: booking.subtotal_poisha,
        groupDiscountPoisha: booking.group_discount_poisha,
        couponDiscountPoisha: booking.coupon_discount_poisha,
        discountPoisha: booking.discount_poisha,
        discountKind: booking.discount_kind,
        serviceFeePoisha: booking.service_fee_poisha,
        vatPoisha: booking.vat_poisha,
        payablePoisha: booking.payable_poisha,
        payableBdt: booking.payable_bdt,
      },
      seats,
      tickets: ticketsByBooking.get(booking.id) ?? [],
      totalRefundPoisha: seats.reduce((sum, seat) => sum + seat.refundPoisha, 0),
    };
  });
}

export async function findEventForSeatMap(eventId: number): Promise<EventRow | null> {
  const result = await query<EventRow>('SELECT * FROM events WHERE id = $1', [eventId]);
  return result.rows[0] ?? null;
}

export async function getEventPromotions(eventId: number): Promise<PromotionRow[]> {
  const result = await query<{ kind: PromotionRow['kind']; active: boolean; config: Record<string, unknown> }>(
    'SELECT kind, active, config FROM promotions WHERE event_id = $1 ORDER BY id',
    [eventId],
  );
  return result.rows;
}

async function loadSeatsByLabels(
  exec: Exec,
  eventId: number,
  labels: string[],
): Promise<SeatWithSection[]> {
  const result = await exec<SeatWithSection>(
    `SELECT s.id, s.label, s.row_label, s.seat_number, s.section_id,
            sec.name AS section_name, sec.price_poisha
     FROM seats s JOIN sections sec ON sec.id = s.section_id
     WHERE s.event_id = $1 AND s.label = ANY($2::text[])
     ORDER BY sec.sort_order, s.row_label, s.seat_number`,
    [eventId, labels],
  );
  return result.rows;
}

export interface PricePreview {
  grossPoisha: number;
  earlyBirdPoisha: number;
  subtotalPoisha: number;
  groupDiscountPoisha: number;
  couponDiscountPoisha: number;
  discountPoisha: number;
  discountKind: 'group' | 'coupon' | null;
  serviceFeePoisha: number;
  vatPoisha: number;
  payablePoisha: number;
  payableBdt: number;
  seats: Array<{ seatId: number; label: string; sectionName: string; pricePoisha: number; earlyBirdPoisha: number; netPoisha: number }>;
}

export async function pricePreview(params: {
  eventId: number;
  seatLabels: string[];
  couponCode?: string | null;
}): Promise<PricePreview> {
  const eventResult = await query<EventRow>('SELECT * FROM events WHERE id = $1', [params.eventId]);
  const event = eventResult.rows[0];
  if (!event) throw new ApiError(404, 'EVENT_NOT_FOUND', 'Event not found.');

  const labels = uniqueLabels(params.seatLabels);
  if (labels.length === 0) throw new ApiError(400, 'NO_SEATS', 'Choose at least one seat.');

  const seats = await loadSeatsByLabels(poolExec, params.eventId, labels);
  if (seats.length !== labels.length) {
    throw new ApiError(400, 'UNKNOWN_SEAT', 'One or more seats do not exist in this event.');
  }
  const promotions = await getEventPromotions(params.eventId);
  const breakdown = priceBooking(
    seats.map((seat) => ({
      id: seat.id,
      label: seat.label,
      rowLabel: seat.row_label,
      seatNumber: seat.seat_number,
      sectionName: seat.section_name,
      pricePoisha: seat.price_poisha,
    })),
    promotions,
    params.couponCode?.trim() || null,
    now(),
    pricingConfigFromEvent(event),
  );
  const netById = new Map(breakdown.netPrices.map((item) => [item.seatId, item]));
  return {
    grossPoisha: breakdown.grossPoisha,
    earlyBirdPoisha: breakdown.earlyBirdPoisha,
    subtotalPoisha: breakdown.subtotalPoisha,
    groupDiscountPoisha: breakdown.groupDiscountPoisha,
    couponDiscountPoisha: breakdown.couponDiscountPoisha,
    discountPoisha: breakdown.discountPoisha,
    discountKind: breakdown.discountKind,
    serviceFeePoisha: breakdown.serviceFeePoisha,
    vatPoisha: breakdown.vatPoisha,
    payablePoisha: breakdown.payablePoisha,
    payableBdt: breakdown.payableBdt,
    seats: seats.map((seat) => {
      const net = netById.get(seat.id);
      return {
        seatId: seat.id,
        label: seat.label,
        sectionName: seat.section_name,
        pricePoisha: seat.price_poisha,
        earlyBirdPoisha: net?.earlyBirdPoisha ?? 0,
        netPoisha: net?.netPoisha ?? seat.price_poisha,
      };
    }),
  };
}

function uniqueLabels(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const value of input) {
    if (typeof value !== 'string') continue;
    const label = value.trim().toUpperCase();
    if (!label || seen.has(label)) continue;
    seen.add(label);
    labels.push(label);
  }
  return labels;
}

export interface CreateHoldParams {
  userId: number;
  eventId: number;
  seatLabels: unknown;
  couponCode?: string | null;
  idempotencyKey: string;
}

export async function createHold(
  params: CreateHoldParams,
): Promise<{ booking: BookingResponse; created: boolean }> {
  const labels = uniqueLabels(params.seatLabels);
  if (labels.length === 0) {
    throw new ApiError(400, 'NO_SEATS', 'Choose at least one seat.');
  }
  if (!params.idempotencyKey) {
    throw new ApiError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key header is required.');
  }

  let broadcast: { version: number; changes: SeatChange[] } | null = null;

  const result = await withTransaction(async (client) => {
    const exec = clientExec(client);
    const at = now();

    // Every seat mutation for an event first locks the event row. This gives
    // the lonely-seat check a stable view of the whole venue and puts all
    // writers for the event in one queue, so deadlocks cannot happen.
    const eventResult = await exec<EventRow>(
      'SELECT * FROM events WHERE id = $1 FOR UPDATE',
      [params.eventId],
    );
    const event = eventResult.rows[0];
    if (!event) throw new ApiError(404, 'EVENT_NOT_FOUND', 'Event not found.');

    // An expired hold is free immediately, even when the worker is stopped.
    // Clean up expired claims for this event inside the same transaction.
    const expiredResult = await exec<{ seat_id: number; label: string; booking_id: number }>(
      `SELECT c.seat_id, s.label, c.booking_id
       FROM seat_claims c JOIN seats s ON s.id = c.seat_id
       WHERE c.event_id = $1 AND c.kind = 'hold' AND c.expires_at <= $2`,
      [event.id, at],
    );
    if (expiredResult.rows.length > 0) {
      const expiredSeatIds = expiredResult.rows.map((row) => row.seat_id);
      const expiredBookingIds = [...new Set(expiredResult.rows.map((row) => row.booking_id))];
      await exec(
        `DELETE FROM seat_claims
         WHERE seat_id = ANY($1::bigint[]) AND kind = 'hold' AND expires_at <= $2`,
        [expiredSeatIds, at],
      );
      await exec(
        `UPDATE bookings SET status = 'expired'
         WHERE id = ANY($1::bigint[]) AND status = 'held'`,
        [expiredBookingIds],
      );
    }

    // Idempotency: a retry with the same key returns the original hold.
    const existingResult = await exec<BookingRow>(
      `SELECT b.*, e.name AS event_name, e.starts_at AS event_starts_at,
              e.timezone AS event_timezone, e.venue AS event_venue
       FROM bookings b JOIN events e ON e.id = b.event_id
       WHERE b.user_id = $1 AND b.idempotency_key = $2`,
      [params.userId, params.idempotencyKey],
    );
    if (existingResult.rows[0]) {
      const existing = await loadBookingResponse(exec, existingResult.rows[0].id, at);
      if (existing) return { booking: existing, created: false };
    }

    const requestedSeats = await loadSeatsByLabels(exec, event.id, labels);
    if (requestedSeats.length !== labels.length) {
      const found = new Set(requestedSeats.map((seat) => seat.label));
      const missing = labels.filter((label) => !found.has(label));
      throw new ApiError(400, 'UNKNOWN_SEAT', `Unknown seat(s): ${missing.join(', ')}`, { missing });
    }

    const seatIds = requestedSeats.map((seat) => seat.id);
    const claimsResult = await exec<{ seat_id: number; label: string }>(
      `SELECT c.seat_id, s.label
       FROM seat_claims c JOIN seats s ON s.id = c.seat_id
       WHERE c.seat_id = ANY($1::bigint[])`,
      [seatIds],
    );
    if (claimsResult.rows.length > 0) {
      const taken = claimsResult.rows.map((row) => row.label).sort();
      throw new ApiError(
        409,
        'SEATS_TAKEN',
        `These seats are no longer available: ${taken.join(', ')}`,
        { taken },
      );
    }

    const violations: RuleViolation[] = [];
    if (labels.length > event.max_seats_per_booking) {
      violations.push({
        ruleId: 'MAX_SEATS_PER_BOOKING',
        seats: labels,
        message: `A booking can hold at most ${event.max_seats_per_booking} seats.`,
      });
    }

    const selectedIds = new Set(seatIds);
    const rowLabels = [...new Set(requestedSeats.map((seat) => seat.row_label))];
    const rowSeatsResult = await exec<SeatPosition>(
      `SELECT id, label, row_label AS "rowLabel", seat_number AS "seatNumber"
       FROM seats WHERE event_id = $1 AND row_label = ANY($2::text[])
       ORDER BY row_label, seat_number`,
      [event.id, rowLabels],
    );
    const rowSeatIds = rowSeatsResult.rows.map((seat) => seat.id);
    const rowClaimsResult = await exec<{ seat_id: number }>(
      `SELECT seat_id FROM seat_claims WHERE seat_id = ANY($1::bigint[])`,
      [rowSeatIds],
    );
    const takenRowSeats = new Set(rowClaimsResult.rows.map((row) => row.seat_id));

    // D2 exception: only two free seats left in the event and they are next to
    // each other. Let a single-seat customer buy one of them.
    let allowLastPair = false;
    if (selectedIds.size === 1) {
      const freeResult = await exec<{ id: number; row_label: string; seat_number: number }>(
        `SELECT s.id, s.row_label, s.seat_number
         FROM seats s
         LEFT JOIN seat_claims c ON c.seat_id = s.id
         WHERE s.event_id = $1 AND c.seat_id IS NULL`,
        [event.id],
      );
      if (freeResult.rows.length === 2) {
        const [a, b] = freeResult.rows;
        const adjacent = a.row_label === b.row_label && Math.abs(a.seat_number - b.seat_number) === 1;
        const touchesSelection = selectedIds.has(a.id) || selectedIds.has(b.id);
        allowLastPair = adjacent && touchesSelection;
      }
    }

    const lonely = findNewLonelySeats(
      rowSeatsResult.rows,
      takenRowSeats,
      selectedIds,
    );
    if (!allowLastPair) violations.push(...lonely);
    if (violations.length > 0) {
      throw new ApiError(422, 'RULE_VIOLATION', 'This selection breaks the booking rules.', {
        violations,
      });
    }

    const promotions = await getEventPromotions(event.id);
    const breakdown = priceBooking(
      requestedSeats.map((seat) => ({
        id: seat.id,
        label: seat.label,
        rowLabel: seat.row_label,
        seatNumber: seat.seat_number,
        sectionName: seat.section_name,
        pricePoisha: seat.price_poisha,
      })),
      promotions,
      params.couponCode?.trim() || null,
      at,
      pricingConfigFromEvent(event),
    );
    const netById = new Map(breakdown.netPrices.map((item) => [item.seatId, item]));
    const holdExpiresAt = new Date(at.getTime() + event.hold_minutes * 60_000);

    const bookingResult = await exec<{ id: number }>(
      `INSERT INTO bookings (
         user_id, event_id, status, idempotency_key, coupon_code, pricing_at, hold_expires_at,
         gross_poisha, early_bird_poisha, subtotal_poisha, group_discount_poisha,
         coupon_discount_poisha, discount_poisha, discount_kind, service_fee_poisha,
         vat_poisha, payable_poisha, payable_bdt, created_at
       ) VALUES ($1,$2,'held',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       RETURNING id`,
      [
        params.userId,
        event.id,
        params.idempotencyKey,
        params.couponCode?.trim().toUpperCase() || null,
        at,
        holdExpiresAt,
        breakdown.grossPoisha,
        breakdown.earlyBirdPoisha,
        breakdown.subtotalPoisha,
        breakdown.groupDiscountPoisha,
        breakdown.couponDiscountPoisha,
        breakdown.discountPoisha,
        breakdown.discountKind,
        breakdown.serviceFeePoisha,
        breakdown.vatPoisha,
        breakdown.payablePoisha,
        breakdown.payableBdt,
        at,
      ],
    );
    const bookingId = bookingResult.rows[0].id;

    const sortedSeats = [...requestedSeats].sort((a, b) => {
      const row = a.row_label.localeCompare(b.row_label);
      return row !== 0 ? row : a.seat_number - b.seat_number;
    });

    for (const seat of sortedSeats) {
      const net = netById.get(seat.id);
      await exec(
        `INSERT INTO booking_seats (
           booking_id, seat_id, event_id, section_id, seat_label, row_label, seat_number,
           price_poisha, early_bird_poisha, net_poisha
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          bookingId,
          seat.id,
          event.id,
          seat.section_id,
          seat.label,
          seat.row_label,
          seat.seat_number,
          seat.price_poisha,
          net?.earlyBirdPoisha ?? 0,
          net?.netPoisha ?? seat.price_poisha,
        ],
      );
      await exec(
        `INSERT INTO seat_claims (seat_id, event_id, section_id, booking_id, kind, expires_at, created_at)
         VALUES ($1,$2,$3,$4,'hold',$5,$6)`,
        [seat.id, event.id, seat.section_id, bookingId, holdExpiresAt, at],
      );
    }

    const versionResult = await exec<{ seat_version: number }>(
      'UPDATE events SET seat_version = seat_version + 1 WHERE id = $1 RETURNING seat_version',
      [event.id],
    );

    const changeMap = new Map<number, SeatChange>();
    for (const row of expiredResult.rows) {
      changeMap.set(row.seat_id, { seatId: row.seat_id, label: row.label, state: 'free', ownerId: null });
    }
    for (const seat of sortedSeats) {
      changeMap.set(seat.id, {
        seatId: seat.id,
        label: seat.label,
        state: 'held',
        ownerId: params.userId,
      });
    }
    broadcast = {
      version: versionResult.rows[0].seat_version,
      changes: [...changeMap.values()],
    };

    const booking = await loadBookingResponse(exec, bookingId, at);
    if (!booking) throw new ApiError(500, 'INTERNAL', 'Could not load the new booking.');
    return { booking, created: true };
  });

  if (broadcast) {
    const { version, changes } = broadcast;
    await publishSeatUpdate(params.eventId, version, changes);
  }
  return result;
}

export interface CancelResult {
  booking: BookingResponse;
  thisRefundPoisha: number;
}

export async function cancelBookingSeats(params: {
  bookingId: number;
  userId: number;
  seatLabels?: unknown;
}): Promise<CancelResult> {
  let broadcast: { version: number; changes: SeatChange[] } | null = null;

  const result = await withTransaction(async (client) => {
    const exec = clientExec(client);
    const at = now();

    const found = await exec<{ event_id: number; user_id: number }>(
      'SELECT event_id, user_id FROM bookings WHERE id = $1',
      [params.bookingId],
    );
    if (!found.rows[0] || found.rows[0].user_id !== params.userId) {
      throw new ApiError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
    }
    const eventId = found.rows[0].event_id;

    const eventResult = await exec<EventRow>('SELECT * FROM events WHERE id = $1 FOR UPDATE', [eventId]);
    const event = eventResult.rows[0];
    if (!event) throw new ApiError(404, 'EVENT_NOT_FOUND', 'Event not found.');

    const bookingResult = await exec<BookingRow>(
      `SELECT b.*, e.name AS event_name, e.starts_at AS event_starts_at,
              e.timezone AS event_timezone, e.venue AS event_venue
       FROM bookings b JOIN events e ON e.id = b.event_id
       WHERE b.id = $1 FOR UPDATE OF b`,
      [params.bookingId],
    );
    const booking = bookingResult.rows[0];
    if (!booking) throw new ApiError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
    if (booking.status !== 'paid') {
      throw new ApiError(409, 'BOOKING_NOT_CANCELLABLE', 'Only a paid booking can be cancelled.', {
        status: booking.status,
      });
    }

    const seatsResult = await exec<BookingSeatRow>(
      `SELECT bs.*, sec.name AS section_name
       FROM booking_seats bs JOIN sections sec ON sec.id = bs.section_id
       WHERE bs.booking_id = $1
       ORDER BY bs.row_label, bs.seat_number`,
      [params.bookingId],
    );
    const activeSeats = seatsResult.rows.filter((seat) => !seat.cancelled_at);
    if (activeSeats.length === 0) {
      throw new ApiError(409, 'BOOKING_NOT_CANCELLABLE', 'This booking has no active seats.');
    }

    let chosen = activeSeats;
    const requested = Array.isArray(params.seatLabels) ? uniqueLabels(params.seatLabels) : null;
    if (requested) {
      if (requested.length === 0) throw new ApiError(400, 'NO_SEATS', 'Choose at least one seat to cancel.');
      const activeByLabel = new Map(activeSeats.map((seat) => [seat.seat_label, seat]));
      const invalid = requested.filter((label) => !activeByLabel.has(label));
      if (invalid.length > 0) {
        throw new ApiError(400, 'INVALID_SEATS', `These seats cannot be cancelled: ${invalid.join(', ')}`, {
          seats: invalid,
        });
      }
      chosen = requested.map((label) => activeByLabel.get(label)!);
    }

    const tiers = [...event.refund_tiers].sort((a, b) => b.minHours - a.minHours);
    const msUntilStart = event.starts_at.getTime() - at.getTime();
    const tier = tiers.find((item) => msUntilStart >= item.minHours * 3_600_000) ?? {
      minHours: 0,
      percent: 0,
    };

    let thisRefundPoisha = 0;
    const freedChanges: SeatChange[] = [];
    for (const seat of chosen) {
      const refundPoisha = refundForSeat(seat.net_poisha, tier.percent);
      thisRefundPoisha += refundPoisha;
      await exec(
        `UPDATE booking_seats
         SET cancelled_at = $1, refund_poisha = $2, refund_percent = $3
         WHERE id = $4`,
        [at, refundPoisha, tier.percent, seat.id],
      );
      await exec(
        `INSERT INTO refunds (booking_id, booking_seat_id, event_id, section_id, amount_poisha, percent, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [booking.id, seat.id, event.id, seat.section_id, refundPoisha, tier.percent, at],
      );
      await exec(
        `DELETE FROM seat_claims WHERE seat_id = $1 AND booking_id = $2 AND kind = 'sold'`,
        [seat.seat_id, booking.id],
      );
      freedChanges.push({ seatId: seat.seat_id, label: seat.seat_label, state: 'free', ownerId: null });
    }

    const remainingActive = activeSeats.length - chosen.length;
    if (remainingActive === 0) {
      await exec(
        `UPDATE bookings SET status = 'cancelled', cancelled_at = $1 WHERE id = $2`,
        [at, booking.id],
      );
    }
    const versionResult = await exec<{ seat_version: number }>(
      'UPDATE events SET seat_version = seat_version + 1 WHERE id = $1 RETURNING seat_version',
      [event.id],
    );
    broadcast = { version: versionResult.rows[0].seat_version, changes: freedChanges };

    const updated = await loadBookingResponse(exec, booking.id, at);
    if (!updated) throw new ApiError(500, 'INTERNAL', 'Could not load the booking.');
    return { booking: updated, thisRefundPoisha };
  });

  if (broadcast) {
    const { version, changes } = broadcast;
    await publishSeatUpdate(result.booking.eventId, version, changes);
  }
  return result;
}

export interface PaymentAttempt {
  paymentRef: string;
  bookingId: number;
  amountBdt: number;
  status: string;
  createdAt: Date;
  updatedAt: Date;
  payUrl: string;
  actionsUrl: string;
}

export async function createPaymentAttempt(
  bookingId: number,
  userId: number,
): Promise<PaymentAttempt> {
  return withTransaction(async (client) => {
    const exec = clientExec(client);
    const at = now();

    const found = await exec<{ event_id: number; user_id: number }>(
      'SELECT event_id, user_id FROM bookings WHERE id = $1',
      [bookingId],
    );
    if (!found.rows[0] || found.rows[0].user_id !== userId) {
      throw new ApiError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
    }

    await exec('SELECT id FROM events WHERE id = $1 FOR UPDATE', [found.rows[0].event_id]);
    const bookingResult = await exec<BookingRow>(
      `SELECT b.*, e.name AS event_name, e.starts_at AS event_starts_at,
              e.timezone AS event_timezone, e.venue AS event_venue
       FROM bookings b JOIN events e ON e.id = b.event_id
       WHERE b.id = $1 FOR UPDATE OF b`,
      [bookingId],
    );
    const booking = bookingResult.rows[0];
    if (!booking) throw new ApiError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');

    const status = displayStatus(booking.status, booking.hold_expires_at, at);
    if (status !== 'held' && status !== 'expired') {
      throw new ApiError(409, 'BOOKING_NOT_PAYABLE', 'This booking cannot be paid now.', { status });
    }

    const existing = await exec<{
      payment_ref: string;
      booking_id: number;
      amount_bdt: number;
      status: string;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT payment_ref, booking_id, amount_bdt, status, created_at, updated_at
       FROM payments WHERE booking_id = $1 AND status = 'pending'
       ORDER BY id DESC LIMIT 1`,
      [bookingId],
    );
    let payment = existing.rows[0];
    if (!payment) {
      const paymentRef = `PAY-${randomBytes(7).toString('hex').toUpperCase()}`;
      const inserted = await exec<{
        payment_ref: string;
        booking_id: number;
        amount_bdt: number;
        status: string;
        created_at: Date;
        updated_at: Date;
      }>(
        `INSERT INTO payments (booking_id, payment_ref, amount_bdt, status, created_at, updated_at)
         VALUES ($1,$2,$3,'pending',$4,$4)
         RETURNING payment_ref, booking_id, amount_bdt, status, created_at, updated_at`,
        [bookingId, paymentRef, booking.payable_bdt, at],
      );
      payment = inserted.rows[0];
    }

    return {
      paymentRef: payment.payment_ref,
      bookingId: payment.booking_id,
      amountBdt: payment.amount_bdt,
      status: payment.status,
      createdAt: payment.created_at,
      updatedAt: payment.updated_at,
      payUrl: `/pay/${payment.payment_ref}`,
      actionsUrl: `/gateway/payments/${payment.payment_ref}/actions`,
    };
  });
}
