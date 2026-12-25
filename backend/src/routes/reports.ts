import { Router, Request } from 'express';
import { requireRole, requireUser } from '../lib/auth';
import { query } from '../lib/db';
import { ApiError } from '../lib/errors';
import { asyncRoute, parseId } from '../lib/http';
import {
  bookingListReport,
  ReportEvent,
  revenueReport,
  sectionReport,
} from '../services/reports';

export const reportsRouter = Router();

function queryString(req: Request, name: string): string | undefined {
  const value = req.query[name];
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return undefined;
}

async function ownedEvent(req: Request): Promise<ReportEvent> {
  const user = requireUser(req.header('authorization'));
  requireRole(user, 'organizer');
  const eventId = parseId(req.params.eventId, 'eventId');
  const result = await query<ReportEvent>(
    'SELECT id, organizer_id, timezone FROM events WHERE id = $1 AND organizer_id = $2',
    [eventId, user.id],
  );
  if (!result.rows[0]) throw new ApiError(404, 'EVENT_NOT_FOUND', 'Event not found.');
  return result.rows[0];
}

reportsRouter.get(
  '/organizer/events/:eventId/reports/revenue',
  asyncRoute(async (req, res) => {
    const event = await ownedEvent(req);
    const from = queryString(req, 'from') ?? '';
    const to = queryString(req, 'to') ?? '';
    res.json(await revenueReport(event, from, to));
  }),
);

reportsRouter.get(
  '/organizer/events/:eventId/reports/sections',
  asyncRoute(async (req, res) => {
    const event = await ownedEvent(req);
    const from = queryString(req, 'from') ?? '';
    const to = queryString(req, 'to') ?? '';
    res.json(await sectionReport(event, from, to));
  }),
);

reportsRouter.get(
  '/organizer/events/:eventId/reports/bookings',
  asyncRoute(async (req, res) => {
    const event = await ownedEvent(req);
    const limitRaw = queryString(req, 'limit');
    const limit = limitRaw === undefined ? undefined : Number(limitRaw);
    res.json(
      await bookingListReport(event, {
        search: queryString(req, 'search'),
        status: queryString(req, 'status'),
        from: queryString(req, 'from'),
        to: queryString(req, 'to'),
        limit: Number.isFinite(limit) ? limit : undefined,
        cursor: queryString(req, 'cursor'),
      }),
    );
  }),
);

reportsRouter.get(
  '/organizer/events/:eventId/reports/payment-issues',
  asyncRoute(async (req, res) => {
    const event = await ownedEvent(req);
    const result = await query<{
      payment_ref: string;
      booking_id: number;
      amount_bdt: number;
      payable_bdt: number;
      status: string;
      failure_reason: string | null;
      updated_at: Date;
      email: string;
    }>(
      `SELECT p.payment_ref, p.booking_id, p.amount_bdt, b.payable_bdt, p.status,
              p.failure_reason, p.updated_at, u.email
       FROM payments p
       JOIN bookings b ON b.id = p.booking_id
       JOIN users u ON u.id = b.user_id
       WHERE b.event_id = $1
         AND (p.status IN ('amount_mismatch', 'refund_due') OR p.failure_reason IS NOT NULL)
       ORDER BY p.updated_at DESC
       LIMIT 200`,
      [event.id],
    );
    res.json({
      issues: result.rows.map((row) => ({
        paymentRef: row.payment_ref,
        bookingId: row.booking_id,
        email: row.email,
        amountBdt: row.amount_bdt,
        payableBdt: row.payable_bdt,
        status: row.status,
        reason: row.failure_reason,
        updatedAt: row.updated_at,
      })),
    });
  }),
);
