import { Router } from 'express';
import { optionalUser } from '../lib/auth';
import { now } from '../lib/clock';
import { query } from '../lib/db';
import { ApiError } from '../lib/errors';
import { asyncRoute, parseId } from '../lib/http';
import {
  findEventForSeatMap,
  getEventPromotions,
  pricePreview,
} from '../services/bookings';
import { loadSeatMap } from '../services/seatmap';

export const eventsRouter = Router();

eventsRouter.get(
  '/events',
  asyncRoute(async (_req, res) => {
    const events = await query<{
      id: number;
      name: string;
      venue: string;
      starts_at: Date;
      timezone: string;
      max_seats_per_booking: number;
      hold_minutes: number;
    }>(
      `SELECT id, name, venue, starts_at, timezone, max_seats_per_booking, hold_minutes
       FROM events ORDER BY starts_at, id`,
    );
    const ids = events.rows.map((event) => event.id);
    const sections = ids.length
      ? await query<{ id: number; event_id: number; name: string; price_poisha: number; sort_order: number }>(
          `SELECT id, event_id, name, price_poisha, sort_order
           FROM sections WHERE event_id = ANY($1::bigint[])
           ORDER BY event_id, sort_order, id`,
          [ids],
        )
      : { rows: [] };
    res.json({
      events: events.rows.map((event) => ({
        id: event.id,
        name: event.name,
        venue: event.venue,
        startsAt: event.starts_at,
        timezone: event.timezone,
        maxSeatsPerBooking: event.max_seats_per_booking,
        holdMinutes: event.hold_minutes,
        sections: sections.rows
          .filter((section) => section.event_id === event.id)
          .map((section) => ({
            id: section.id,
            name: section.name,
            pricePoisha: section.price_poisha,
          })),
      })),
    });
  }),
);

eventsRouter.get(
  '/events/:eventId/seats',
  asyncRoute(async (req, res) => {
    const eventId = parseId(req.params.eventId, 'eventId');
    const event = await findEventForSeatMap(eventId);
    if (!event) throw new ApiError(404, 'EVENT_NOT_FOUND', 'Event not found.');
    const viewer = optionalUser(req.header('authorization'));
    const at = now();
    const [map, promotions] = await Promise.all([
      loadSeatMap(eventId, at, viewer?.id),
      getEventPromotions(eventId),
    ]);

    const sections = new Map<
      number,
      { id: number; name: string; pricePoisha: number; seats: Array<Record<string, unknown>> }
    >();
    for (const seat of map.seats) {
      let section = sections.get(seat.sectionId);
      if (!section) {
        section = {
          id: seat.sectionId,
          name: seat.sectionName,
          pricePoisha: seat.pricePoisha,
          seats: [],
        };
        sections.set(seat.sectionId, section);
      }
      section.seats.push({
        seatId: seat.seatId,
        label: seat.label,
        rowLabel: seat.rowLabel,
        seatNumber: seat.seatNumber,
        state: seat.state,
        mine: seat.mine,
      });
    }

    res.json({
      event: {
        id: event.id,
        name: event.name,
        venue: event.venue,
        startsAt: event.starts_at,
        timezone: event.timezone,
        maxSeatsPerBooking: event.max_seats_per_booking,
        holdMinutes: event.hold_minutes,
        pricing: {
          serviceFeeBps: event.service_fee_bps,
          serviceFeeMinPoisha: event.service_fee_min_poisha,
          serviceFeeMaxPoisha: event.service_fee_max_poisha,
          vatBps: event.vat_bps,
        },
        refundTiers: event.refund_tiers,
        promotions: promotions.map((promotion) => ({
          kind: promotion.kind,
          config: promotion.config,
          active: promotion.active,
        })),
        serverTime: at.toISOString(),
      },
      version: map.version,
      sections: [...sections.values()],
    });
  }),
);

eventsRouter.post(
  '/events/:eventId/price-preview',
  asyncRoute(async (req, res) => {
    const eventId = parseId(req.params.eventId, 'eventId');
    const preview = await pricePreview({
      eventId,
      seatLabels: req.body?.seats,
      couponCode: typeof req.body?.couponCode === 'string' ? req.body.couponCode : null,
    });
    res.json({ preview, serverTime: now().toISOString() });
  }),
);
