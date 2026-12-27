import type { ID } from "./common";
import type { SeatStatusValue } from "@/constants/seatStatus";

export interface Seat {
  id: ID;
  row: string;
  number: number;
  label: string;
  status: Exclude<SeatStatusValue, "selected">;
  price: number;
  categoryId: string;
}

export interface SeatRow {
  row: string;
  seats: Seat[];
}

export interface SeatSection {
  id: ID;
  name: string;
  rows: SeatRow[];
}

export interface SeatMap {
  eventId: ID;
  sections: SeatSection[];
}
