import { SEAT_STATUS, SEAT_STATUS_LABELS } from "@/constants/seatStatus";
import styles from "./SeatLegend.module.css";

const LEGEND_ITEMS = [SEAT_STATUS.available, SEAT_STATUS.selected, SEAT_STATUS.held, SEAT_STATUS.booked] as const;

export function SeatLegend() {
  return (
    <div className={styles.legend} aria-label="Seat legend">
      {LEGEND_ITEMS.map((status) => (
        <div key={status} className={styles.item}>
          <span className={`${styles.swatch} ${styles[status]}`} aria-hidden="true" />
          <span className={styles.label}>{SEAT_STATUS_LABELS[status]}</span>
        </div>
      ))}
    </div>
  );
}
