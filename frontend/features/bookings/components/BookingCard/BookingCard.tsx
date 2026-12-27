import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/common/StatusBadge";
import { BOOKINGS_TEXT } from "@/constants/text";
import type { Booking } from "@/types/booking";
import { formatCurrency } from "@/utils/currency";
import { formatDateTime, formatDate } from "@/utils/date";
import { canCancelBooking } from "@/utils/booking";
import styles from "./BookingCard.module.css";

interface BookingCardProps {
  booking: Booking;
  isExpanded: boolean;
  onToggleDetails: (bookingId: string) => void;
  onCancel: (bookingId: string) => void;
}

export function BookingCard({ booking, isExpanded, onToggleDetails, onCancel }: BookingCardProps) {
  const cancellable = canCancelBooking(booking.status, booking.canCancel);
  return (
    <Card className={styles.card}>
      <div className={styles.header}>
        <div>
          <p className={styles.eventTitle}>{booking.eventTitle}</p>
          <p className={styles.date}>{formatDateTime(booking.eventDate)}</p>
        </div>
        <StatusBadge kind="booking" status={booking.status} />
      </div>
      <div className={styles.metaGrid}>
        <div className={styles.metaItem}>
          <span className={styles.metaLabel}>{BOOKINGS_TEXT.bookingIdLabel}</span>
          <span className={styles.metaValue}>{booking.id.toUpperCase()}</span>
        </div>
        <div className={styles.metaItem}>
          <span className={styles.metaLabel}>{BOOKINGS_TEXT.bookedOnLabel}</span>
          <span className={styles.metaValue}>{formatDate(booking.bookedAt)}</span>
        </div>
        <div className={styles.metaItem}>
          <span className={styles.metaLabel}>{BOOKINGS_TEXT.seatsLabel}</span>
          <span className={styles.metaValue}>{booking.seats.join(", ")}</span>
        </div>
        <div className={styles.metaItem}>
          <span className={styles.metaLabel}>{BOOKINGS_TEXT.totalPaidLabel}</span>
          <span className={styles.metaValue}>{formatCurrency(booking.totalPaid, booking.currency)}</span>
        </div>
      </div>
      <div className={styles.actions}>
        <Button variant="secondary" size="sm" onClick={() => onToggleDetails(booking.id)}>
          {isExpanded ? BOOKINGS_TEXT.hideDetails : BOOKINGS_TEXT.viewDetails}
        </Button>
        {cancellable ? (
          <Button variant="ghost" size="sm" onClick={() => onCancel(booking.id)}>
            {BOOKINGS_TEXT.cancelBooking}
          </Button>
        ) : null}
      </div>
    </Card>
  );
}
