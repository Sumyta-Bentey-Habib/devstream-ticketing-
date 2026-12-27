"use client";

import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Divider } from "@/components/ui/Divider";
import { SeatMap } from "@/features/seats/components/SeatMap";
import { SeatLegend } from "@/features/seats/components/SeatLegend";
import { EVENT_DETAILS_TEXT } from "@/constants/text";
import { ROUTES } from "@/constants/routes";
import type { Event } from "@/types/event";
import type { SeatMap as SeatMapType } from "@/types/seat";
import { formatCurrency } from "@/utils/currency";
import { useSeatSelection } from "@/hooks/useSeatSelection";
import styles from "./SeatSelectionPanel.module.css";

interface SeatSelectionPanelProps {
  event: Event;
  seatMap: SeatMapType;
}

export function SeatSelectionPanel({ event, seatMap }: SeatSelectionPanelProps) {
  const router = useRouter();
  const { selectedSeatIds, selectedSeats, orderItems, breakdown, toggleSeat, clearSelection } = useSeatSelection(seatMap, event.title);

  const handleProceed = () => {
    const payload = {
      eventId: event.id,
      eventTitle: event.title,
      items: orderItems,
      breakdown,
    };
    sessionStorage.setItem("devstream_checkout", JSON.stringify(payload));
    router.push(ROUTES.checkout);
  };

  return (
    <Card className={styles.card}>
      <div className={styles.header}>
        <div>
          <h2 className={styles.title}>{EVENT_DETAILS_TEXT.selectSeatsTitle}</h2>
          <p className={styles.subtitle}>{EVENT_DETAILS_TEXT.selectSeatsSubtitle}</p>
        </div>
        {selectedSeatIds.length > 0 ? (
          <Button variant="ghost" size="sm" onClick={clearSelection}>Clear</Button>
        ) : null}
      </div>

      <SeatLegend />
      <div className={styles.mapWrap}>
        <SeatMap seatMap={seatMap} selectedSeatIds={selectedSeatIds} onToggleSeat={toggleSeat} />
      </div>

      <Divider />

      <div className={styles.summary}>
        <div>
          <p className={styles.summaryLabel}>{EVENT_DETAILS_TEXT.selectedSeatsLabel}</p>
          {selectedSeats.length === 0 ? (
            <p className={styles.empty}>{EVENT_DETAILS_TEXT.selectionEmpty}</p>
          ) : (
            <div className={styles.seatPills}>
              {selectedSeats.map((seat) => (
                <span key={seat.id} className={styles.pill}>{seat.label}</span>
              ))}
            </div>
          )}
        </div>
        <div className={styles.totalBlock}>
          <p className={styles.summaryLabel}>{EVENT_DETAILS_TEXT.subtotalLabel}</p>
          <p className={styles.total}>{formatCurrency(breakdown.subtotal, breakdown.currency)}</p>
        </div>
      </div>

      <div className={styles.actions}>
        <p className={styles.hint}>{selectedSeats.length === 0 ? EVENT_DETAILS_TEXT.selectionHint : `${selectedSeats.length} seat(s) selected`}</p>
        <Button onClick={handleProceed} disabled={selectedSeats.length === 0}>
          {EVENT_DETAILS_TEXT.proceedToCheckout}
        </Button>
      </div>
    </Card>
  );
}
