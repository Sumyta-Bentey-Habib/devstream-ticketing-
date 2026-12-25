import { query } from '../lib/db';

export type SeatState = 'free' | 'held' | 'sold';

export interface SeatMapSeat {
  seatId: number;
  label: string;
  rowLabel: string;
  seatNumber: number;
  sectionId: number;
  sectionName: string;
  pricePoisha: number;
  state: SeatState;
  mine: boolean;
}

export interface SeatMapData {
  version: number;
  seats: SeatMapSeat[];
}

interface SeatMapRow {
  seat_id: number;
  label: string;
  row_label: string;
  seat_number: number;
  section_id: number;
  section_name: string;
  price_poisha: number;
  version: number;
  claim_kind: 'hold' | 'sold' | null;
  claim_user_id: number | null;
}

export async function loadSeatMap(
  eventId: number,
  at: Date,
  userId?: number,
): Promise<SeatMapData> {
  const result = await query<SeatMapRow>(
    `SELECT s.id AS seat_id, s.label, s.row_label, s.seat_number,
            sec.id AS section_id, sec.name AS section_name, sec.price_poisha,
            e.seat_version AS version,
            c.kind AS claim_kind, b.user_id AS claim_user_id
     FROM seats s
     JOIN sections sec ON sec.id = s.section_id
     JOIN events e ON e.id = s.event_id
     LEFT JOIN seat_claims c
       ON c.seat_id = s.id AND (c.kind = 'sold' OR c.expires_at > $2)
     LEFT JOIN bookings b ON b.id = c.booking_id
     WHERE s.event_id = $1
     ORDER BY sec.sort_order, s.row_label, s.seat_number`,
    [eventId, at],
  );

  return {
    version: result.rows[0]?.version ?? 0,
    seats: result.rows.map((row) => ({
      seatId: row.seat_id,
      label: row.label,
      rowLabel: row.row_label,
      seatNumber: row.seat_number,
      sectionId: row.section_id,
      sectionName: row.section_name,
      pricePoisha: row.price_poisha,
      state:
        row.claim_kind === 'sold' ? 'sold' : row.claim_kind === 'hold' ? 'held' : 'free',
      mine: userId !== undefined && row.claim_user_id === userId,
    })),
  };
}
