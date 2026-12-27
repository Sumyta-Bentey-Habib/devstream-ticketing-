import type { Booking } from "@/types/booking";
import { BookingCard } from "@/features/bookings/components/BookingCard";
import { BookingDetails } from "@/features/bookings/components/BookingDetails";
import styles from "./BookingList.module.css";

interface BookingListProps {
  bookings: Booking[];
  expandedBookingId: string | null;
  onToggleDetails: (bookingId: string) => void;
  onCancel: (bookingId: string) => void;
}

export function BookingList({ bookings, expandedBookingId, onToggleDetails, onCancel }: BookingListProps) {
  return (
    <div className={styles.list}>
      {bookings.map((booking) => (
        <div key={booking.id} className={styles.item}>
          <BookingCard booking={booking} isExpanded={expandedBookingId === booking.id} onToggleDetails={onToggleDetails} onCancel={onCancel} />
          {expandedBookingId === booking.id ? <BookingDetails booking={booking} /> : null}
        </div>
      ))}
    </div>
  );
}
