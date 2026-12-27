import { Badge } from "@/components/ui/Badge";
import { BOOKING_STATUS_LABELS, type BookingStatusValue } from "@/constants/bookingStatus";
import { SEAT_STATUS_LABELS, type SeatStatusValue } from "@/constants/seatStatus";

interface StatusBadgeProps {
  kind: "booking" | "seat";
  status: BookingStatusValue | SeatStatusValue;
}

export function StatusBadge({ kind, status }: StatusBadgeProps) {
  if (kind === "booking") {
    const value = status as BookingStatusValue;
    const tone = value === "confirmed" ? "success" : value === "pending" ? "warning" : "danger";
    return <Badge label={BOOKING_STATUS_LABELS[value]} tone={tone} />;
  }
  const value = status as SeatStatusValue;
  const tone = value === "available" ? "success" : value === "selected" ? "info" : value === "held" ? "warning" : "neutral";
  return <Badge label={SEAT_STATUS_LABELS[value]} tone={tone} />;
}
