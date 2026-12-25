import { config } from '../config';
import { withNow } from '../lib/clock';
import { closePool, query } from '../lib/db';
import { closeRedis, connectRedis } from '../lib/redis';
import { signWebhook } from '../lib/webhook';
import { findNewLonelySeats, SeatPosition } from '../domain/lonely';
import { roundHalfUpDiv } from '../domain/pricing';
import { createAppendixBBookings } from '../services/appendixB';
import { cancelBookingSeats } from '../services/bookings';
import { revenueReport, sectionReport } from '../services/reports';
import { resetAndSeed } from '../services/seed';

// Brute-force the lonely-seat row puzzle for Q6. A state is a bitmask of sold
// seats in a 12-seat row; we explore all legal single-seat moves and look for
// the terminal states with the fewest sold seats.
function solveLonelyRow(rowLength: number): { soldCount: number; arrangement: string[] } {
  const seats: SeatPosition[] = Array.from({ length: rowLength }, (_, index) => ({
    id: index + 1,
    label: `C-${index + 1}`,
    rowLabel: 'C',
    seatNumber: index + 1,
  }));

  const isTerminal = (mask: number): boolean => {
    const taken = new Set<number>();
    for (let i = 0; i < rowLength; i += 1) if (mask & (1 << i)) taken.add(i + 1);
    for (let i = 0; i < rowLength; i += 1) {
      if (mask & (1 << i)) continue;
      const violations = findNewLonelySeats(seats, taken, new Set([i + 1]));
      if (violations.length === 0) return false;
    }
    return true;
  };

  const start = 0;
  const seen = new Set<number>([start]);
  const queue: number[] = [start];
  let bestMask: number | null = null;
  let bestCount = Infinity;

  while (queue.length > 0) {
    const mask = queue.shift()!;
    if (isTerminal(mask)) {
      const count = mask.toString(2).split('1').length - 1;
      if (count < bestCount) {
        bestCount = count;
        bestMask = mask;
      }
      continue;
    }
    const taken = new Set<number>();
    for (let i = 0; i < rowLength; i += 1) if (mask & (1 << i)) taken.add(i + 1);
    for (let i = 0; i < rowLength; i += 1) {
      if (mask & (1 << i)) continue;
      const violations = findNewLonelySeats(seats, taken, new Set([i + 1]));
      if (violations.length > 0) continue;
      const next = mask | (1 << i);
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }

  const arrangement: string[] = [];
  for (let i = 0; i < rowLength; i += 1) {
    if (bestMask !== null && bestMask & (1 << i)) arrangement.push(`C-${i + 1}`);
  }
  return { soldCount: bestCount, arrangement };
}

function formatBdt(poisha: number): string {
  const bdt = poisha / 100;
  return bdt.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

async function main() {
  await connectRedis();
  const seeded = await resetAndSeed({
    customerEmail: config.seed.customerEmail,
    customerPassword: config.seed.customerPassword,
    organizerEmail: config.seed.organizerEmail,
    organizerPassword: config.seed.organizerPassword,
  });
  const created = await createAppendixBBookings(seeded.eventId, seeded.customerId);
  const byName = new Map(created.map((booking) => [booking.name, booking]));

  // Q1
  console.log('Q1. Payable of each booking and the total');
  let total = 0;
  for (const name of ['B1', 'B2', 'B3', 'B4', 'B5', 'B6']) {
    const booking = byName.get(name)!;
    total += booking.payableBdt;
    console.log(`  ${name}: ${formatBdt(booking.payableBdt * 100)} BDT`);
  }
  console.log(`  Total: ${formatBdt(total * 100)} BDT`);

  // Q2
  console.log('\nQ2. Revenue per business day in Asia/Dhaka');
  const report = await revenueReport(
    { id: seeded.eventId, organizer_id: seeded.organizerId, timezone: 'Asia/Dhaka' },
    '2026-12-30',
    '2027-01-10',
  );
  for (const day of report.days) {
    if (day.bookings === 0) continue;
    console.log(`  ${day.date}: ${formatBdt(day.revenuePoisha)} BDT from ${day.bookings} booking(s)`);
  }
  console.log('  Days with no sales are also present in the full report:');
  console.log(`  ${report.days.length} days returned in the selected range.`);
  const utcVsDhaka = await query<{
    name: string;
    utc_day: string;
    dhaka_day: string;
  }>(
    `SELECT split_part(idempotency_key, '-', 2) AS name,
            to_char(paid_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS utc_day,
            to_char(paid_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD') AS dhaka_day
     FROM bookings WHERE event_id = $1 ORDER BY id`,
    [seeded.eventId],
  );
  const wrong = utcVsDhaka.rows.filter((row) => row.utc_day !== row.dhaka_day);
  console.log(
    '  Grouped by UTC date, these bookings land on the wrong business day: ' +
      wrong.map((row) => `${row.name} (UTC ${row.utc_day}, Dhaka ${row.dhaka_day})`).join(', '),
  );

  // Q3
  console.log('\nQ3. Step-by-step working for B5');
  const b5Row = await query<{
    id: number;
    pricing_at: Date;
    gross_poisha: number;
    early_bird_poisha: number;
    subtotal_poisha: number;
    group_discount_poisha: number;
    coupon_discount_poisha: number;
    discount_poisha: number;
    service_fee_poisha: number;
    vat_poisha: number;
    payable_poisha: number;
    payable_bdt: number;
    coupon_code: string | null;
  }>(
    `SELECT id, pricing_at, gross_poisha, early_bird_poisha, subtotal_poisha,
            group_discount_poisha, coupon_discount_poisha, discount_poisha,
            service_fee_poisha, vat_poisha, payable_poisha, payable_bdt, coupon_code
     FROM bookings WHERE id = $1`,
    [byName.get('B5')!.bookingId],
  );
  const b5 = b5Row.rows[0];
  const afterDiscount = b5.subtotal_poisha - b5.discount_poisha;
  const rawFee = roundHalfUpDiv(afterDiscount * 250, 10_000);
  const rawVat = roundHalfUpDiv((afterDiscount + b5.service_fee_poisha) * 500, 10_000);
  const exactPayable = afterDiscount + b5.service_fee_poisha + b5.vat_poisha;
  const couponIfAllowed = Math.min(roundHalfUpDiv(b5.subtotal_poisha * 1500, 10_000), 60000);
  console.log(`  Booking time: ${b5.pricing_at.toISOString()} = 2027-01-10 00:00:00 Dhaka`);
  console.log(`  Gross: 4 seats (3 x GOLD 2,250 + 1 x SILVER 1,275) = ${formatBdt(b5.gross_poisha)} BDT`);
  console.log(`  Early bird: 0.00 (starts at 2027-01-01 00:00 Dhaka, already ended)`);
  console.log(`  Subtotal: ${formatBdt(b5.subtotal_poisha)} BDT`);
  console.log(`  Group P2: 8% x ${formatBdt(b5.subtotal_poisha)} = ${formatBdt(b5.group_discount_poisha)} BDT (4 seats)`);
  console.log(
    `  Coupon STAGE15: not eligible at exactly 2027-01-10 00:00 Dhaka because the cutoff is "before" that time; ` +
      `even if it applied, 15% = ${formatBdt(roundHalfUpDiv(b5.subtotal_poisha * 1500, 10_000))} capped at 600.00 BDT, ` +
      `which is less than the group discount ${formatBdt(b5.group_discount_poisha)} BDT`,
  );
  console.log(`  Discount chosen: group ${formatBdt(b5.discount_poisha)} BDT -> after discount ${formatBdt(afterDiscount)} BDT`);
  console.log(
    `  Service fee: 2.5% x ${formatBdt(afterDiscount)} = ${formatBdt(rawFee)} BDT, capped at 150.00 -> ${formatBdt(b5.service_fee_poisha)} BDT`,
  );
  console.log(
    `  VAT: 5% x (${formatBdt(afterDiscount)} + ${formatBdt(b5.service_fee_poisha)}) = 5% x ${formatBdt(afterDiscount + b5.service_fee_poisha)} = ${formatBdt(rawVat)} BDT`,
  );
  console.log(
    `  Payable before rounding: ${formatBdt(exactPayable)} BDT -> rounded half-up to whole BDT = ${formatBdt(b5.payable_poisha)} BDT`,
  );
  void couponIfAllowed;

  // Q4
  console.log('\nQ4. B2 cancels C-3 and C-4 at 2027-01-12T13:00:01Z');
  const cancellation = await withNow(new Date('2027-01-12T13:00:01Z'), () =>
    cancelBookingSeats({
      bookingId: byName.get('B2')!.bookingId,
      userId: seeded.customerId,
      seatLabels: ['C-3', 'C-4'],
    }),
  );
  const cancelledSeats = cancellation.booking.seats.filter((seat) =>
    ['C-3', 'C-4'].includes(seat.label),
  );
  for (const seat of cancelledSeats) {
    console.log(
      `  ${seat.label}: net ${formatBdt(seat.netPoisha)} BDT x ${seat.refundPercent}% = ${formatBdt(seat.refundPoisha)} BDT`,
    );
  }
  console.log(
    `  Refund total: ${formatBdt(cancellation.thisRefundPoisha)} BDT; tier: ` +
      `${cancelledSeats[0]?.refundPercent}% (event starts 2027-01-15 19:00 Dhaka; now is 71h59m59s before, between 24h and 72h)`,
  );

  // Q5
  console.log('\nQ5. Occupancy of each section after Q4');
  const sections = await sectionReport(
    { id: seeded.eventId, organizer_id: seeded.organizerId, timezone: 'Asia/Dhaka' },
    '2026-12-30',
    '2027-01-15',
  );
  for (const section of sections.sections) {
    console.log(
      `  ${section.name}: ${section.seatsSold}/${section.totalSeats} = ${section.occupancyPercent.toFixed(2)}%`,
    );
  }
  console.log(
    `  Total: ${sections.totals.seatsSold}/${sections.totals.totalSeats} = ${sections.totals.occupancyPercent.toFixed(2)}%`,
  );
  console.log(
    `  Refunds paid in range: ${formatBdt(sections.totals.refundsPoisha)} BDT ` +
      `(GOLD ${formatBdt(sections.sections.find((s) => s.name === 'GOLD')?.refundsPoisha ?? 0)} BDT)`,
  );

  // Q6
  console.log('\nQ6. Row C lonely-seat puzzle (12 seats, plain rule without D2 exception)');
  const solved = solveLonelyRow(12);
  console.log(`  Fewest seats that can be sold before no single seat is bookable: ${solved.soldCount}`);
  console.log(`  One arrangement: ${solved.arrangement.join(', ')}`);
  console.log(
    '  Every remaining free run has length 2; a free run of length 1 would itself be bookable, ' +
      'and a run of length 3+ lets a customer book an end seat without creating a lonely seat.',
  );
  console.log(
    '  With k free runs of length 2 we need at least k-1 sold separators, so 8 free seats need 3 separators ' +
      'and one more seat at an edge (4 sold); 5 runs of length 2 would need 10 free + 4 separators = 14 > 12.',
  );

  // Q7
  console.log('\nQ7. Signature of the second Appendix C webhook');
  const timestamp = '1798700300';
  const body =
    '{"event_id":"evt_1002","type":"payment.failed","payment_ref":"PAY-1002","amount":4060}';
  console.log(`  ${signWebhook(timestamp, body, 'whsec_fullstack_test')}`);

  await closePool();
  await closeRedis();
}

main().catch(async (error) => {
  console.error(error);
  await closePool().catch(() => undefined);
  await closeRedis().catch(() => undefined);
  process.exit(1);
});
