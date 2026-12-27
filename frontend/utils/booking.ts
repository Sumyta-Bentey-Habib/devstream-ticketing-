import { BOOKING_STATUS, BOOKING_STATUS_LABELS, type BookingStatusValue } from "@/constants/bookingStatus";

export function getBookingStatusLabel(status: BookingStatusValue): string {
  return BOOKING_STATUS_LABELS[status];
}

export function canCancelBooking(status: BookingStatusValue, canCancel: boolean): boolean {
  return canCancel && status !== BOOKING_STATUS.cancelled;
}
