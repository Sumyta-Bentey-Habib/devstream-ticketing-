import assert from 'node:assert/strict';
import test from 'node:test';
import venue from '../src/seed/venue.json';
import {
  PricingConfig,
  PricingSeat,
  PromotionRow,
  priceBooking,
  refundForSeat,
  roundHalfUpDiv,
} from '../src/domain/pricing';
import { verifyWebhook } from '../src/lib/webhook';

const pricing: PricingConfig = {
  serviceFeeBps: venue.event.serviceFeeBps,
  serviceFeeMinPoisha: venue.event.serviceFeeMinPoisha,
  serviceFeeMaxPoisha: venue.event.serviceFeeMaxPoisha,
  vatBps: venue.event.vatBps,
};
const promotions: PromotionRow[] = venue.promotions.map((promotion) => ({
  kind: promotion.kind as PromotionRow['kind'],
  active: true,
  config: promotion.config,
}));

let nextId = 1;
function seat(label: string, priceOverride?: number, sectionOverride?: string): PricingSeat {
  const [rowLabel, number] = label.split('-');
  const section = venue.sections.find((item) => item.rows.includes(rowLabel));
  if (!section) throw new Error(`Unknown row ${rowLabel}`);
  return {
    id: nextId++,
    label,
    rowLabel,
    seatNumber: Number(number),
    sectionName: sectionOverride ?? section.name,
    pricePoisha: priceOverride ?? section.pricePoisha,
  };
}

function seats(labels: string[]): PricingSeat[] {
  return labels.map((label) => seat(label));
}

function byLabel(seatsList: PricingSeat[], breakdown: ReturnType<typeof priceBooking>) {
  const netById = new Map(breakdown.netPrices.map((item) => [item.seatId, item]));
  return new Map(
    seatsList.map((item) => [item.label, netById.get(item.id)?.netPoisha ?? 0]),
  );
}

const X = ['C-1', 'C-2', 'G-1', 'G-2', 'G-3'];
const Y = ['A-1', 'A-2', 'A-3', 'A-4', 'A-5', 'A-6'];
const Z = ['H-1', 'H-2', 'H-3', 'H-4'];
const T_TC08 = new Date('2026-12-31T17:59:59Z'); // 31 Dec 2026 23:59:59 Dhaka
const T_EARLY_END = new Date('2026-12-31T18:00:00Z'); // 1 Jan 2027 00:00:00 Dhaka

test('TC-08 / TC-12: early bird, coupon beats group, fee cap and net split', () => {
  const chosen = seats(X);
  const breakdown = priceBooking(chosen, promotions, 'STAGE15', T_TC08, pricing);
  assert.equal(breakdown.grossPoisha, 832_500);
  assert.equal(breakdown.earlyBirdPoisha, 99_900);
  assert.equal(breakdown.subtotalPoisha, 732_600);
  assert.equal(breakdown.groupDiscountPoisha, 58_608);
  assert.equal(breakdown.couponDiscountPoisha, 60_000);
  assert.equal(breakdown.discountPoisha, 60_000);
  assert.equal(breakdown.discountKind, 'coupon');
  assert.equal(breakdown.serviceFeePoisha, 15_000);
  assert.equal(breakdown.vatPoisha, 34_380);
  assert.equal(breakdown.payableBdt, 7_220);
  assert.equal(breakdown.payablePoisha, 722_000);

  const nets = byLabel(chosen, breakdown);
  assert.equal(nets.get('C-1'), 181_783);
  assert.equal(nets.get('C-2'), 181_784);
  assert.equal(nets.get('G-1'), 103_011);
  assert.equal(nets.get('G-2'), 103_011);
  assert.equal(nets.get('G-3'), 103_011);
  const totalNet = [...nets.values()].reduce((sum, value) => sum + value, 0);
  assert.equal(totalNet, breakdown.subtotalPoisha - breakdown.discountPoisha);
  assert.equal(totalNet, 672_600);
});

test('TC-09: no early bird at exactly 1 Jan 2027 00:00 Dhaka, group beats coupon', () => {
  const breakdown = priceBooking(seats(X), promotions, 'STAGE15', T_EARLY_END, pricing);
  assert.equal(breakdown.grossPoisha, 832_500);
  assert.equal(breakdown.earlyBirdPoisha, 0);
  assert.equal(breakdown.subtotalPoisha, 832_500);
  assert.equal(breakdown.groupDiscountPoisha, 66_600);
  assert.equal(breakdown.couponDiscountPoisha, 60_000);
  assert.equal(breakdown.discountPoisha, 66_600);
  assert.equal(breakdown.discountKind, 'group');
  assert.equal(breakdown.serviceFeePoisha, 15_000);
  assert.equal(breakdown.vatPoisha, 39_045);
  assert.equal(breakdown.payableBdt, 8_199);
  assert.equal(breakdown.payablePoisha, 819_900);
});

test('TC-10: six VIP seats, group discount and half-up rounding of payable', () => {
  const breakdown = priceBooking(seats(Y), promotions, 'STAGE15', T_EARLY_END, pricing);
  assert.equal(breakdown.grossPoisha, 2_100_000);
  assert.equal(breakdown.earlyBirdPoisha, 0);
  assert.equal(breakdown.subtotalPoisha, 2_100_000);
  assert.equal(breakdown.groupDiscountPoisha, 168_000);
  assert.equal(breakdown.couponDiscountPoisha, 60_000);
  assert.equal(breakdown.discountPoisha, 168_000);
  assert.equal(breakdown.discountKind, 'group');
  // Exact total is 2,044,350 poisha = 20,443.50 BDT, so half-up gives 20,444.
  assert.equal(breakdown.serviceFeePoisha, 15_000);
  assert.equal(breakdown.vatPoisha, 97_350);
  assert.equal(breakdown.payableBdt, 20_444);
  assert.equal(breakdown.payablePoisha, 2_044_400);
});

test('TC-11: coupon below minimum subtotal, percentage steps round half-up to poisha', () => {
  const breakdown = priceBooking(seats(Z), promotions, 'STAGE15', T_TC08, pricing);
  assert.equal(breakdown.grossPoisha, 510_000);
  assert.equal(breakdown.earlyBirdPoisha, 61_200);
  assert.equal(breakdown.subtotalPoisha, 448_800);
  assert.equal(breakdown.couponDiscountPoisha, 0);
  assert.equal(breakdown.groupDiscountPoisha, 35_904);
  assert.equal(breakdown.discountKind, 'group');
  assert.equal(breakdown.serviceFeePoisha, 10_322); // 10322.4 poisha
  assert.equal(breakdown.vatPoisha, 21_161); // 21160.9 poisha
  assert.equal(breakdown.payableBdt, 4_444);
  assert.equal(breakdown.payablePoisha, 444_400);
});

test('TC-13 refund percentages on net prices, rounded half-up to poisha', () => {
  // At 72h before start (2027-01-12T13:00:00Z) the 90% tier applies.
  assert.equal(refundForSeat(181_783, 90), 163_605); // 163604.7
  assert.equal(refundForSeat(103_011, 90), 92_710); // 92709.9
  assert.equal(refundForSeat(181_783, 90) + refundForSeat(103_011, 90), 256_315);
  // One second later the 50% tier applies.
  assert.equal(refundForSeat(181_783, 50), 90_892); // 90891.5
  assert.equal(refundForSeat(103_011, 50), 51_506); // 51505.5
  assert.equal(refundForSeat(181_783, 50) + refundForSeat(103_011, 50), 142_398);
  assert.equal(refundForSeat(181_783, 0), 0);
});

test('discount tie goes to group; coupon cutoff and minimum subtotal are strict/inclusive as written', () => {
  // 4 synthetic seats of 187,500 poisha = 750,000 poisha subtotal.
  // Group 8% = 60,000; coupon 15% = 112,500 capped at 60,000 -> tie -> group.
  const tied = [1, 2, 3, 4].map((index) => seat(`C-${index}`, 187_500));
  const tieBreak = priceBooking(tied, promotions, 'STAGE15', T_EARLY_END, pricing);
  assert.equal(tieBreak.subtotalPoisha, 750_000);
  assert.equal(tieBreak.groupDiscountPoisha, 60_000);
  assert.equal(tieBreak.couponDiscountPoisha, 60_000);
  assert.equal(tieBreak.discountKind, 'group');

  // Coupon is "before" 10 Jan 2027 00:00 Dhaka (2027-01-09T18:00:00Z).
  const justBefore = new Date('2027-01-09T17:59:59Z');
  const atCutoff = new Date('2027-01-09T18:00:00Z');
  const before = priceBooking(seats(['G-1', 'G-2', 'G-3', 'G-4']), promotions, 'STAGE15', justBefore, pricing);
  const cutoff = priceBooking(seats(['G-1', 'G-2', 'G-3', 'G-4']), promotions, 'STAGE15', atCutoff, pricing);
  // GOLD subtotal 510,000: group 8% = 40,800, coupon 15% capped at 60,000 -> coupon wins.
  assert.equal(before.groupDiscountPoisha, 40_800);
  assert.equal(before.couponDiscountPoisha, 60_000);
  assert.equal(before.discountKind, 'coupon');
  assert.equal(cutoff.couponDiscountPoisha, 0);
  assert.equal(cutoff.discountKind, 'group');
  assert.equal(cutoff.discountPoisha, 40_800);

  // Unknown coupon does nothing.
  const unknown = priceBooking(seats(['C-1']), promotions, 'NOPE', T_TC08, pricing);
  assert.equal(unknown.couponDiscountPoisha, 0);
  assert.equal(unknown.discountPoisha, 0);
});

test('service fee floor applies to small bookings and money helpers round half-up', () => {
  const single = priceBooking(seats(['A-1']), promotions, null, T_EARLY_END, pricing);
  assert.equal(single.subtotalPoisha, 350_000);
  assert.equal(single.serviceFeePoisha, 8_750); // 2.5% is above the 40 BDT floor and below cap
  const cheap = priceBooking([seat('C-1', 10_000)], promotions, null, T_EARLY_END, pricing);
  assert.equal(cheap.serviceFeePoisha, 4_000); // floor 40 BDT
  assert.equal(roundHalfUpDiv(49, 100), 0);
  assert.equal(roundHalfUpDiv(50, 100), 1);
  assert.equal(roundHalfUpDiv(150, 100), 2);
  assert.equal(roundHalfUpDiv(250, 100), 3);
});

test('webhook signature accepts the Appendix C vector and rejects stale or altered requests', () => {
  const timestamp = '1798700000';
  const rawBody =
    '{"event_id":"evt_1001","type":"payment.succeeded","payment_ref":"PAY-1001","amount":7220}';
  const signature = '80b3d49b457bfe360e0575fcdb493bc3e406db312494266eddb9018c71d6d7d4';
  const secret = 'whsec_fullstack_test';
  const at = new Date(Number(timestamp) * 1000);

  assert.equal(verifyWebhook(timestamp, rawBody, signature, secret, at).ok, true);
  assert.equal(verifyWebhook(timestamp, rawBody, signature, secret, new Date(at.getTime() + 300_000)).ok, true);
  assert.equal(verifyWebhook(timestamp, rawBody, signature, secret, new Date(at.getTime() + 301_001)).ok, false);
  assert.equal(verifyWebhook(timestamp, rawBody, signature, secret, new Date(at.getTime() - 300_000)).ok, true);
  assert.equal(verifyWebhook(timestamp, rawBody, signature, secret, new Date(at.getTime() - 301_001)).ok, false);
  assert.equal(verifyWebhook(timestamp, rawBody.replace('7220', '7221'), signature, secret, at).ok, false);
  assert.equal(verifyWebhook(timestamp, rawBody, `${signature.slice(0, -1)}0`, secret, at).ok, false);
  assert.equal(verifyWebhook(undefined, rawBody, signature, secret, at).ok, false);
  assert.equal(verifyWebhook(timestamp, rawBody, undefined, secret, at).ok, false);

  // Second Appendix C example (Q7).
  const timestamp2 = '1798700300';
  const rawBody2 =
    '{"event_id":"evt_1002","type":"payment.failed","payment_ref":"PAY-1002","amount":4060}';
  const signature2 = '122db64ebf4ce33508c07469890222bfa31bc97269f8592d17cc77e9f5589b88';
  assert.equal(
    verifyWebhook(timestamp2, rawBody2, signature2, secret, new Date(Number(timestamp2) * 1000)).ok,
    true,
  );
});
