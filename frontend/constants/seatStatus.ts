export const SEAT_STATUS = {
  available: "available",
  selected: "selected",
  held: "held",
  booked: "booked",
} as const;

export type SeatStatusValue = (typeof SEAT_STATUS)[keyof typeof SEAT_STATUS];

export const SEAT_STATUS_LABELS: Record<SeatStatusValue, string> = {
  available: "Available",
  selected: "Selected",
  held: "Temporarily held",
  booked: "Booked",
};
