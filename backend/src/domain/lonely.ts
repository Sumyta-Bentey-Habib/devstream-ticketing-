export interface SeatPosition {
  id: number;
  label: string;
  rowLabel: string;
  seatNumber: number;
}

export interface RuleViolation {
  ruleId: string;
  seats: string[];
  message: string;
}

function rowsByLabel(seats: SeatPosition[]): Map<string, SeatPosition[]> {
  const rows = new Map<string, SeatPosition[]>();
  for (const seat of seats) {
    const row = rows.get(seat.rowLabel) ?? [];
    row.push(seat);
    rows.set(seat.rowLabel, row);
  }
  for (const row of rows.values()) {
    row.sort((a, b) => a.seatNumber - b.seatNumber);
  }
  return rows;
}

function isLonely(
  row: SeatPosition[],
  index: number,
  taken: Set<number>,
): boolean {
  const seat = row[index];
  if (taken.has(seat.id)) return false;
  const left = index === 0 ? null : row[index - 1];
  const right = index === row.length - 1 ? null : row[index + 1];
  const leftTaken = left === null || taken.has(left.id);
  const rightTaken = right === null || taken.has(right.id);
  return leftTaken && rightTaken;
}

// Returns every free seat that was not lonely before the selection but would
// become lonely after it. A null return from skip means the caller applied the
// "last two seats" exception.
export function findNewLonelySeats(
  seats: SeatPosition[],
  taken: Set<number>,
  selection: Set<number>,
): RuleViolation[] {
  const takenAfter = new Set(taken);
  for (const id of selection) takenAfter.add(id);

  const violations: RuleViolation[] = [];
  for (const row of rowsByLabel(seats).values()) {
    row.forEach((seat, index) => {
      if (takenAfter.has(seat.id)) return;
      const lonelyAfter = isLonely(row, index, takenAfter);
      if (!lonelyAfter) return;
      const lonelyBefore = isLonely(row, index, taken);
      if (lonelyBefore) return;
      violations.push({
        ruleId: 'LONELY_SEAT',
        seats: [seat.label],
        message: `Choosing these seats would leave ${seat.label} alone with no neighbour.`,
      });
    });
  }
  return violations;
}

// D2 exception: when the whole event has only two free seats and they sit next
// to each other, a customer may buy one of them. The remaining seat is lonely
// but can still be booked later, which is better than blocking both forever.
export function isLastAdjacentPair(
  seats: SeatPosition[],
  taken: Set<number>,
  selection: Set<number>,
): boolean {
  if (selection.size === 0) return false;
  const free = seats.filter((seat) => !taken.has(seat.id));
  if (free.length !== 2) return false;
  const [first, second] = free;
  const adjacent =
    first.rowLabel === second.rowLabel &&
    Math.abs(first.seatNumber - second.seatNumber) === 1;
  if (!adjacent) return false;
  // One of the two must be in the current selection.
  return selection.has(first.id) || selection.has(second.id);
}
