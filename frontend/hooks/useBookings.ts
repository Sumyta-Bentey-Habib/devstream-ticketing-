"use client";

import { useEffect, useState } from "react";
import type { Booking } from "@/types/booking";
import { getBookings } from "@/services/bookingsService";
import { BOOKING_STATUS } from "@/constants/bookingStatus";

export function useBookings() {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedBookingId, setExpandedBookingId] = useState<string | null>(null);
  const [pendingCancelId, setPendingCancelId] = useState<string | null>(null);

  const load = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await getBookings();
      setBookings(data);
    } catch {
      setError("Unable to load bookings.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const toggleDetails = (bookingId: string) => {
    setExpandedBookingId((prev) => (prev === bookingId ? null : bookingId));
  };

  const requestCancel = (bookingId: string) => setPendingCancelId(bookingId);
  const closeCancelModal = () => setPendingCancelId(null);
  const confirmCancel = () => {
    if (!pendingCancelId) return;
    setBookings((prev) =>
      prev.map((booking) =>
        booking.id === pendingCancelId
          ? { ...booking, status: BOOKING_STATUS.cancelled, canCancel: false }
          : booking,
      ),
    );
    setPendingCancelId(null);
  };

  return { bookings, isLoading, error, expandedBookingId, pendingCancelId, load, toggleDetails, requestCancel, closeCancelModal, confirmCancel };
}
