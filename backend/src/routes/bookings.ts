import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { config } from '../config';
import { requireRole, requireUser } from '../lib/auth';
import { query } from '../lib/db';
import { ApiError } from '../lib/errors';
import { asyncRoute, paramString, parseId } from '../lib/http';
import { redis } from '../lib/redis';
import {
  cancelBookingSeats,
  createHold,
  createPaymentAttempt,
  getBookingForUser,
  listBookingsForUser,
} from '../services/bookings';
import { deliverGatewayWebhook } from '../services/payments';

export const bookingsRouter = Router();

async function enforceHoldRateLimit(userId: number): Promise<void> {
  const key = `holds:rate:${userId}`;
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, 60);
  if (count > config.holdRateLimitPerMinute) {
    throw new ApiError(429, 'RATE_LIMITED', 'You are creating holds too quickly. Please wait a minute.');
  }
}

bookingsRouter.post(
  '/holds',
  asyncRoute(async (req, res) => {
    const user = requireUser(req.header('authorization'));
    requireRole(user, 'customer');
    const eventId = Number(req.body?.eventId);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      throw new ApiError(400, 'BAD_EVENT', 'eventId is required.');
    }
    const idempotencyKey = req.header('idempotency-key')?.trim() ?? '';
    if (!idempotencyKey) {
      throw new ApiError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key header is required.');
    }
    await enforceHoldRateLimit(user.id);
    const result = await createHold({
      userId: user.id,
      eventId,
      seatLabels: req.body?.seats,
      couponCode: typeof req.body?.couponCode === 'string' ? req.body.couponCode : null,
      idempotencyKey,
    });
    res.status(201).json({ booking: result.booking });
  }),
);

bookingsRouter.get(
  '/bookings',
  asyncRoute(async (req, res) => {
    const user = requireUser(req.header('authorization'));
    const bookings = await listBookingsForUser(user.id);
    res.json({ bookings });
  }),
);

bookingsRouter.get(
  '/bookings/:bookingId',
  asyncRoute(async (req, res) => {
    const user = requireUser(req.header('authorization'));
    const bookingId = parseId(req.params.bookingId, 'bookingId');
    const booking = await getBookingForUser(bookingId, user.id);
    if (!booking) throw new ApiError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
    res.json({ booking });
  }),
);

bookingsRouter.post(
  '/bookings/:bookingId/cancel',
  asyncRoute(async (req, res) => {
    const user = requireUser(req.header('authorization'));
    const bookingId = parseId(req.params.bookingId, 'bookingId');
    const result = await cancelBookingSeats({
      bookingId,
      userId: user.id,
      seatLabels: req.body?.seats,
    });
    res.json({ booking: result.booking, thisRefundPoisha: result.thisRefundPoisha });
  }),
);

bookingsRouter.post(
  '/bookings/:bookingId/payments',
  asyncRoute(async (req, res) => {
    const user = requireUser(req.header('authorization'));
    const bookingId = parseId(req.params.bookingId, 'bookingId');
    const payment = await createPaymentAttempt(bookingId, user.id);
    res.status(201).json({ payment });
  }),
);

bookingsRouter.get(
  '/payments/:paymentRef',
  asyncRoute(async (req, res) => {
    const user = requireUser(req.header('authorization'));
    const paymentRef = paramString(req, 'paymentRef');
    const result = await query<{
      payment_ref: string;
      booking_id: number;
      amount_bdt: number;
      status: string;
      failure_reason: string | null;
      user_id: number;
    }>(
      `SELECT p.payment_ref, p.booking_id, p.amount_bdt, p.status, p.failure_reason,
              b.user_id
       FROM payments p JOIN bookings b ON b.id = p.booking_id
       WHERE p.payment_ref = $1`,
      [paymentRef],
    );
    const payment = result.rows[0];
    if (!payment || payment.user_id !== user.id) {
      throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'Payment not found.');
    }
    res.json({
      payment: {
        paymentRef: payment.payment_ref,
        bookingId: payment.booking_id,
        amountBdt: payment.amount_bdt,
        status: payment.status,
        failureReason: payment.failure_reason,
      },
    });
  }),
);

// Fake payment gateway page actions. This is the only place that pretends to
// be the gateway; it sends signed webhooks to /webhooks/payment.
bookingsRouter.post(
  '/gateway/payments/:paymentRef/actions',
  asyncRoute(async (req, res) => {
    const paymentRef = paramString(req, 'paymentRef');
    const payment = await query<{ payment_ref: string; amount_bdt: number }>(
      'SELECT payment_ref, amount_bdt FROM payments WHERE payment_ref = $1',
      [paymentRef],
    );
    if (!payment.rows[0]) throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'Payment not found.');

    const action = String(req.body?.action ?? 'succeed');
    const baseUrl = config.apiBaseUrl || `${req.protocol}://${req.get('host')}`;
    const testHeader = req.header('x-test-now');
    const extraHeaders: Record<string, string> = {};
    if (testHeader) extraHeaders['x-test-now'] = testHeader;
    const eventId = typeof req.body?.eventId === 'string' && req.body.eventId
      ? req.body.eventId
      : `evt_${randomBytes(8).toString('hex')}`;

    if (action === 'succeed') {
      const result = await deliverGatewayWebhook({
        baseUrl,
        paymentRef,
        type: 'payment.succeeded',
        eventId,
        extraHeaders,
      });
      res.json({ action, deliveries: [result] });
      return;
    }
    if (action === 'fail') {
      const result = await deliverGatewayWebhook({
        baseUrl,
        paymentRef,
        type: 'payment.failed',
        eventId,
        extraHeaders,
      });
      res.json({ action, deliveries: [result] });
      return;
    }
    if (action === 'succeed_twice') {
      const [first, second] = await Promise.all([
        deliverGatewayWebhook({ baseUrl, paymentRef, type: 'payment.succeeded', eventId, extraHeaders }),
        deliverGatewayWebhook({ baseUrl, paymentRef, type: 'payment.succeeded', eventId, extraHeaders }),
      ]);
      res.json({ action, deliveries: [first, second] });
      return;
    }
    if (action === 'succeed_after_delay') {
      const delayMs = Number(req.body?.delayMs ?? 9 * 60 * 1000);
      if (!Number.isFinite(delayMs) || delayMs < 0 || delayMs > 60 * 60 * 1000) {
        throw new ApiError(400, 'BAD_DELAY', 'delayMs must be between 0 and 3600000.');
      }
      if (delayMs === 0) {
        const result = await deliverGatewayWebhook({
          baseUrl,
          paymentRef,
          type: 'payment.succeeded',
          eventId,
          extraHeaders,
        });
        res.json({ action, scheduled: false, deliveries: [result] });
        return;
      }
      setTimeout(() => {
        deliverGatewayWebhook({ baseUrl, paymentRef, type: 'payment.succeeded', eventId }).catch(
          (error: Error) => console.error('Delayed webhook failed:', error.message),
        );
      }, delayMs);
      res.status(202).json({ action, scheduled: true, delayMs, eventId });
      return;
    }
    throw new ApiError(400, 'BAD_ACTION', 'Unknown gateway action.');
  }),
);
