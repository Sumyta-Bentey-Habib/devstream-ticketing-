import { Card } from "@/components/ui/Card";
import { BOOKINGS_TEXT } from "@/constants/text";
import type { Booking } from "@/types/booking";
import { formatDateTime } from "@/utils/date";
import styles from "./BookingDetails.module.css";

interface BookingDetailsProps {
  booking: Booking;
}

export function BookingDetails({ booking }: BookingDetailsProps) {
  return (
    <Card className={styles.card} padding="sm">
      <h3 className={styles.title}>{BOOKINGS_TEXT.ticketDetailsTitle}</h3>
      <div className={styles.grid}>
        <div className={styles.item}><span className={styles.label}>{BOOKINGS_TEXT.ticketCodeLabel}</span><span className={styles.value}>{booking.ticket.ticketCode}</span></div>
        <div className={styles.item}><span className={styles.label}>{BOOKINGS_TEXT.venueLabel}</span><span className={styles.value}>{booking.ticket.venueName}, {booking.ticket.venueAddress}</span></div>
        <div className={styles.item}><span className={styles.label}>{BOOKINGS_TEXT.statusLabel}</span><span className={styles.value}>{booking.status}</span></div>
        <div className={styles.item}><span className={styles.label}>Event date</span><span className={styles.value}>{formatDateTime(booking.ticket.eventDate)}</span></div>
      </div>
    </Card>
  );
}
