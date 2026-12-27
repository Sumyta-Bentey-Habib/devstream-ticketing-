import { MOCK_BOOKINGS } from "@/constants/mockData";
import type { Booking } from "@/types/booking";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function getBookings(): Promise<Booking[]> {
  await delay(150);
  return MOCK_BOOKINGS;
}
