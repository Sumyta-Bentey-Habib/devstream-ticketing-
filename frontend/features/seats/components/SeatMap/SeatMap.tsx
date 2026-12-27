"use client";

import type { SeatMap as SeatMapType } from "@/types/seat";
import { SeatButton } from "../SeatButton/SeatButton";
import styles from "./SeatMap.module.css";

interface SeatMapProps {
  seatMap: SeatMapType;
  selectedSeatIds: string[];
  onToggleSeat: (seatId: string) => void;
}

export function SeatMap({ seatMap, selectedSeatIds, onToggleSeat }: SeatMapProps) {
  return (
    <div className={styles.container}>
      <div className={styles.screenWrap}>
        <div className={styles.screen}>Stage / Screen</div>
      </div>
      <div className={styles.sections}>
        {seatMap.sections.map((section) => (
          <div key={section.id} className={styles.section}>
            <div className={styles.sectionHeader}>
              <h3 className={styles.sectionName}>{section.name}</h3>
            </div>
            <div className={styles.rows}>
              {section.rows.map((row) => (
                <div key={row.row} className={styles.row}>
                  <span className={styles.rowLabel}>{row.row}</span>
                  <div className={styles.seats}>
                    {row.seats.map((seat) => (
                      <SeatButton
                        key={seat.id}
                        seat={seat}
                        isSelected={selectedSeatIds.includes(seat.id)}
                        onToggle={onToggleSeat}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
