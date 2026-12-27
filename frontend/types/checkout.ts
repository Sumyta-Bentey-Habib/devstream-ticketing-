import type { ID } from "./common";

export interface OrderItem {
  seatId: ID;
  seatLabel: string;
  categoryName: string;
  price: number;
}

export interface PriceBreakdown {
  subtotal: number;
  discount: number;
  serviceFee: number;
  vat: number;
  total: number;
  currency: string;
}

export interface CheckoutState {
  eventId: ID | null;
  eventTitle: string;
  items: OrderItem[];
  breakdown: PriceBreakdown;
}
