"use client";

import { SEAT_STATUS_LABELS } from "@/constants/seatStatus";
import type { Seat } from "@/types/seat";
import { classNames } from "@/utils/classNames";
import styles from "./SeatButton.module.css";

interface SeatButtonProps {
  seat: Seat;
  isSelected: boolean;
  onToggle: (seatId: string) => void;
}

export function SeatButton({ seat, isSelected, onToggle }: SeatButtonProps) {
  const status = isSelected ? "selected" : seat.status;
  const isDisabled = seat.status !== "available";

  return (
    <button
      type="button"
      className={classNames(styles.seat, styles[status])}
      onClick={() => onToggle(seat.id)}
      disabled={isDisabled}
      aria-pressed={isSelected}
      aria-label={`Seat ${seat.label}, ${SEAT_STATUS_LABELS[status]}`}
      title={`${seat.label} · ${SEAT_STATUS_LABELS[status]}`}
    >
      {seat.number}
    </button>
  );
}
