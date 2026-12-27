export const PAYMENT_METHODS = [
  { id: "card", label: "Credit / Debit card", description: "Visa, Mastercard, Amex" },
  { id: "wallet", label: "Digital wallet", description: "Apple Pay / Google Pay" },
  { id: "bank", label: "Bank transfer", description: "Pay directly from your bank" },
] as const;

export type PaymentMethodId = (typeof PAYMENT_METHODS)[number]["id"];

export const PRICING_CONFIG = {
  serviceFeeRate: 0.05,
  vatRate: 0.1,
  holdDurationSeconds: 10 * 60,
  currency: "USD",
  locale: "en-US",
} as const;
