export const BOOKING_STATUS = {
  confirmed: "confirmed",
  pending: "pending",
  cancelled: "cancelled",
} as const;

export type BookingStatusValue = (typeof BOOKING_STATUS)[keyof typeof BOOKING_STATUS];

export const BOOKING_STATUS_LABELS: Record<BookingStatusValue, string> = {
  confirmed: "Confirmed",
  pending: "Pending",
  cancelled: "Cancelled",
};
