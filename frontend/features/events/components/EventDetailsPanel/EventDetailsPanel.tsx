import { Card } from "@/components/ui/Card";
import { EVENT_DETAILS_TEXT } from "@/constants/text";
import type { Event } from "@/types/event";
import { formatDateTime } from "@/utils/date";
import styles from "./EventDetailsPanel.module.css";

interface EventDetailsPanelProps {
  event: Event;
}

export function EventDetailsPanel({ event }: EventDetailsPanelProps) {
  return (
    <Card className={styles.card}>
      <p className={styles.category}>{event.category}</p>
      <h1 className={styles.title}>{event.title}</h1>
      <div className={styles.metaGrid}>
        <div className={styles.metaItem}>
          <span className={styles.metaLabel}>{EVENT_DETAILS_TEXT.dateLabel}</span>
          <span className={styles.metaValue}>{formatDateTime(event.date)}</span>
        </div>
        <div className={styles.metaItem}>
          <span className={styles.metaLabel}>{EVENT_DETAILS_TEXT.locationLabel}</span>
          <span className={styles.metaValue}>{event.venue.name}, {event.venue.city}</span>
        </div>
      </div>
      <div className={styles.about}>
        <h2 className={styles.sectionTitle}>{EVENT_DETAILS_TEXT.aboutTitle}</h2>
        <p className={styles.description}>{event.description}</p>
      </div>
      <div className={styles.tags}>
        {event.tags.map((tag) => (
          <span key={tag} className={styles.tag}>{tag}</span>
        ))}
      </div>
    </Card>
  );
}
