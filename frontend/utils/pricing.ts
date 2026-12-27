import type { OrderItem, PriceBreakdown } from "@/types/checkout";

interface PricingConfig {
  serviceFeeRate: number;
  vatRate: number;
  currency: string;
  discountRate?: number;
}

export function calculateSubtotal(items: OrderItem[]): number {
  return items.reduce((sum, item) => sum + item.price, 0);
}

export function calculateDiscount(subtotal: number, discountRate: number = 0): number {
  return subtotal * discountRate;
}

export function calculateServiceFee(subtotal: number, serviceFeeRate: number): number {
  return subtotal * serviceFeeRate;
}

export function calculateVat(taxableAmount: number, vatRate: number): number {
  return taxableAmount * vatRate;
}

export function calculatePriceBreakdown(items: OrderItem[], config: PricingConfig): PriceBreakdown {
  const subtotal = calculateSubtotal(items);
  const discount = calculateDiscount(subtotal, config.discountRate ?? 0);
  const taxable = Math.max(0, subtotal - discount);
  const serviceFee = calculateServiceFee(taxable, config.serviceFeeRate);
  const vat = calculateVat(taxable + serviceFee, config.vatRate);
  const total = taxable + serviceFee + vat;

  return {
    subtotal,
    discount,
    serviceFee,
    vat,
    total,
    currency: config.currency,
  };
}
