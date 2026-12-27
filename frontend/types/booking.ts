import type { ID } from "./common";
import type { BookingStatusValue } from "@/constants/bookingStatus";

export interface BookingTicketDetails {
  ticketCode: string;
  venueName: string;
  venueAddress: string;
  eventDate: string;
  seats: string[];
}

export interface Booking {
  id: ID;
  eventId: ID;
  eventTitle: string;
  eventDate: string;
  bookedAt: string;
  status: BookingStatusValue;
  seats: string[];
  totalPaid: number;
  currency: string;
  ticket: BookingTicketDetails;
  canCancel: boolean;
}
