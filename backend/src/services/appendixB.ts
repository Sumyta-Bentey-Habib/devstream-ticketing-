import { randomBytes } from 'node:crypto';
import { withNow } from '../lib/clock';
import { createHold, createPaymentAttempt } from './bookings';
import { handleWebhook } from './payments';
import { signWebhook } from '../lib/webhook';
import { config } from '../config';

export interface AppendixBooking {
  name: string;
  at: string;
  seats: string[];
  couponCode: string | null;
}

export const APPENDIX_B: AppendixBooking[] = [
  { name: 'B1', at: '2026-12-30T17:45:00Z', seats: ['A-1', 'A-2'], couponCode: null },
  { name: 'B2', at: '2026-12-30T18:15:00Z', seats: ['C-1', 'C-2', 'C-3', 'C-4'], couponCode: 'STAGE15' },
  { name: 'B3', at: '2026-12-31T17:59:59Z', seats: ['G-1', 'G-2', 'G-3'], couponCode: 'STAGE15' },
  { name: 'B4', at: '2026-12-31T18:00:00Z', seats: ['G-4', 'G-5', 'G-6'], couponCode: 'STAGE15' },
  { name: 'B5', at: '2027-01-09T18:00:00Z', seats: ['D-5', 'D-6', 'D-7', 'H-8'], couponCode: 'STAGE15' },
  { name: 'B6', at: '2027-01-10T06:30:00Z', seats: ['A-3', 'A-4', 'A-5', 'A-6', 'A-7', 'A-8'], couponCode: null },
];

// Helper used by the answers script and tests. It goes through the real hold
// and webhook services with the clock frozen at the booking time.
export async function createPaidBookingAt(params: {
  eventId: number;
  userId: number;
  seats: string[];
  couponCode: string | null;
  at: Date;
  idempotencyKey: string;
  eventIdForWebhook?: string;
}) {
  const { eventId, userId, seats, couponCode, at, idempotencyKey } = params;
  const hold = await withNow(at, () =>
    createHold({ userId, eventId, seatLabels: seats, couponCode, idempotencyKey }),
  );
  const payment = await withNow(at, () => createPaymentAttempt(hold.booking.id, userId));
  const eventIdForWebhook = params.eventIdForWebhook ?? `evt_${randomBytes(8).toString('hex')}`;
  const rawBody = JSON.stringify({
    event_id: eventIdForWebhook,
    type: 'payment.succeeded',
    payment_ref: payment.paymentRef,
    amount: payment.amountBdt,
  });
  const timestamp = String(Math.floor(at.getTime() / 1000));
  const webhook = await withNow(at, () =>
    handleWebhook({
      rawBody,
      timestamp,
      signature: signWebhook(timestamp, rawBody, config.webhookSecret),
    }),
  );
  return { hold: hold.booking, payment, webhook: webhook.body };
}

export async function createAppendixBBookings(
  eventId: number,
  userId: number,
): Promise<Array<{ name: string; bookingId: number; paymentRef: string; payableBdt: number }>> {
  const results = [];
  for (const item of APPENDIX_B) {
    const created = await createPaidBookingAt({
      eventId,
      userId,
      seats: item.seats,
      couponCode: item.couponCode,
      at: new Date(item.at),
      idempotencyKey: `appendix-${item.name}`,
      eventIdForWebhook: `evt_appendix_${item.name}`,
    });
    results.push({
      name: item.name,
      bookingId: created.hold.id,
      paymentRef: created.payment.paymentRef,
      payableBdt: created.hold.pricing.payableBdt,
    });
  }
  return results;
}
