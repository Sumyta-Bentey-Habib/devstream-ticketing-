// All amounts here are integer poisha. Nothing in this file touches a database
// or asks for the current time: the caller passes both in.

export interface PricingConfig {
  serviceFeeBps: number;
  serviceFeeMinPoisha: number;
  serviceFeeMaxPoisha: number;
  vatBps: number;
}

export interface PromotionRow {
  kind: 'early_bird' | 'group' | 'coupon';
  active: boolean;
  config: Record<string, unknown>;
}

export interface PricingSeat {
  id: number;
  label: string;
  rowLabel: string;
  seatNumber: number;
  sectionName: string;
  pricePoisha: number;
}

export interface SeatPrice {
  seatId: number;
  earlyBirdPoisha: number;
  netPoisha: number;
}

export interface PriceBreakdown {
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
  netPrices: SeatPrice[];
}

// Round a non-negative fraction to the nearest integer, halves up.
export function roundHalfUpDiv(numerator: number, denominator: number): number {
  if (numerator < 0) throw new Error('Negative money is not supported');
  return Math.floor((2 * numerator + denominator) / (2 * denominator));
}

function percentOf(amount: number, percent: number): number {
  return roundHalfUpDiv(amount * percent, 100);
}

function readNumber(config: Record<string, unknown>, key: string): number {
  const value = config[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Promotion config is missing numeric "${key}"`);
  }
  return value;
}

function before(at: Date, iso: unknown): boolean {
  return typeof iso === 'string' && at.getTime() < new Date(iso).getTime();
}

export function priceBooking(
  seats: PricingSeat[],
  promotions: PromotionRow[],
  couponCode: string | null,
  at: Date,
  pricing: PricingConfig,
): PriceBreakdown {
  const active = promotions.filter((promotion) => promotion.active);
  const earlyBird = active.find((promotion) => promotion.kind === 'early_bird');
  const group = active.find((promotion) => promotion.kind === 'group');
  const coupons = active.filter((promotion) => promotion.kind === 'coupon');

  const grossPoisha = seats.reduce((sum, seat) => sum + seat.pricePoisha, 0);

  // Step 2: early bird, rounded per seat.
  let earlyBirdPoisha = 0;
  const afterEarly = seats.map((seat) => {
    let discount = 0;
    if (earlyBird && before(at, earlyBird.config.until)) {
      const eligibleSections = Array.isArray(earlyBird.config.sectionNames)
        ? (earlyBird.config.sectionNames as unknown[]).map(String)
        : [];
      if (eligibleSections.includes(seat.sectionName)) {
        discount = percentOf(seat.pricePoisha, readNumber(earlyBird.config, 'percent'));
      }
    }
    earlyBirdPoisha += discount;
    return seat.pricePoisha - discount;
  });
  const subtotalPoisha = grossPoisha - earlyBirdPoisha;

  // Step 3: group and coupon are calculated, then the larger one wins.
  const groupDiscountPoisha =
    group && seats.length >= readNumber(group.config, 'minSeats')
      ? percentOf(subtotalPoisha, readNumber(group.config, 'percent'))
      : 0;

  let couponDiscountPoisha = 0;
  if (couponCode) {
    const wanted = couponCode.trim().toUpperCase();
    const coupon = coupons.find(
      (promotion) => String(promotion.config.code ?? '').toUpperCase() === wanted,
    );
    if (
      coupon &&
      before(at, coupon.config.until) &&
      subtotalPoisha >= readNumber(coupon.config, 'minSubtotalPoisha')
    ) {
      const raw = percentOf(subtotalPoisha, readNumber(coupon.config, 'percent'));
      couponDiscountPoisha = Math.min(raw, readNumber(coupon.config, 'capPoisha'));
    }
  }

  let discountPoisha = 0;
  let discountKind: 'group' | 'coupon' | null = null;
  if (groupDiscountPoisha > 0 || couponDiscountPoisha > 0) {
    // A tie goes to the group discount (P2).
    if (groupDiscountPoisha >= couponDiscountPoisha) {
      discountPoisha = groupDiscountPoisha;
      discountKind = 'group';
    } else {
      discountPoisha = couponDiscountPoisha;
      discountKind = 'coupon';
    }
  }

  // Step 4: service fee.
  const afterDiscount = subtotalPoisha - discountPoisha;
  const rawFee = roundHalfUpDiv(afterDiscount * pricing.serviceFeeBps, 10_000);
  const serviceFeePoisha = Math.min(
    Math.max(rawFee, pricing.serviceFeeMinPoisha),
    pricing.serviceFeeMaxPoisha,
  );

  // Step 5: VAT.
  const vatPoisha = roundHalfUpDiv(
    (afterDiscount + serviceFeePoisha) * pricing.vatBps,
    10_000,
  );

  // Step 6: payable, rounded to whole BDT.
  const payableExactPoisha = afterDiscount + serviceFeePoisha + vatPoisha;
  const payableBdt = roundHalfUpDiv(payableExactPoisha, 100);
  const payablePoisha = payableBdt * 100;

  // Net price per seat: split the discount in proportion to each seat's price
  // after early bird. Floors first, then one poisha to the largest remainders.
  const order = seats
    .map((seat, index) => ({ index, seat }))
    .sort((a, b) => {
      const row = a.seat.rowLabel.localeCompare(b.seat.rowLabel);
      if (row !== 0) return row;
      return a.seat.seatNumber - b.seat.seatNumber;
    });

  const shares = afterEarly.map((price, index) => {
    if (subtotalPoisha === 0) return { index, floor: 0, remainder: 0 };
    const numerator = discountPoisha * price;
    return {
      index,
      floor: Math.floor(numerator / subtotalPoisha),
      remainder: numerator % subtotalPoisha,
    };
  });

  const leftover = discountPoisha - shares.reduce((sum, share) => sum + share.floor, 0);
  const positionInOrder = new Map<number, number>();
  order.forEach((item, position) => positionInOrder.set(item.index, position));

  const ranked = [...shares].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder - a.remainder;
    return (positionInOrder.get(a.index) ?? 0) - (positionInOrder.get(b.index) ?? 0);
  });
  for (let i = 0; i < leftover; i += 1) {
    const share = ranked[i];
    if (share) share.floor += 1;
  }

  const netPrices: SeatPrice[] = seats.map((seat, index) => ({
    seatId: seat.id,
    earlyBirdPoisha: seat.pricePoisha - afterEarly[index],
    netPoisha: afterEarly[index] - shares[index].floor,
  }));

  return {
    grossPoisha,
    earlyBirdPoisha,
    subtotalPoisha,
    groupDiscountPoisha,
    couponDiscountPoisha,
    discountPoisha,
    discountKind,
    serviceFeePoisha,
    vatPoisha,
    payablePoisha,
    payableBdt,
    netPrices,
  };
}

export function refundForSeat(netPoisha: number, percent: number): number {
  return roundHalfUpDiv(netPoisha * percent, 100);
}
