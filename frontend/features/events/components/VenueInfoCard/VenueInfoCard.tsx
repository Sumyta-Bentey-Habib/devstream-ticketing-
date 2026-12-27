import { Card } from "@/components/ui/Card";
import { EVENT_DETAILS_TEXT } from "@/constants/text";
import type { Venue } from "@/types/event";
import styles from "./VenueInfoCard.module.css";

interface VenueInfoCardProps {
  venue: Venue;
}

export function VenueInfoCard({ venue }: VenueInfoCardProps) {
  return (
    <Card className={styles.card}>
      <h2 className={styles.title}>{EVENT_DETAILS_TEXT.venueTitle}</h2>
      <div className={styles.content}>
        <p className={styles.name}>{venue.name}</p>
        <p className={styles.address}>{venue.address}</p>
        <p className={styles.address}>{venue.city}</p>
        <p className={styles.note}>{venue.note}</p>
      </div>
    </Card>
  );
}
