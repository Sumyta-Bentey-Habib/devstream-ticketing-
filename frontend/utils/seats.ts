import type { Seat, SeatMap } from "@/types/seat";

export function flattenSeats(seatMap: SeatMap): Seat[] {
  return seatMap.sections.flatMap((section) => section.rows.flatMap((row) => row.seats));
}

export function getSeatById(seatMap: SeatMap, seatId: string): Seat | undefined {
  return flattenSeats(seatMap).find((seat) => seat.id === seatId);
}

export function isSeatSelectable(seat: Seat): boolean {
  return seat.status === "available";
}
