import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ROUTES } from "@/constants/routes";
import { HOME_TEXT } from "@/constants/text";
import type { Event } from "@/types/event";
import { formatCurrency } from "@/utils/currency";
import { formatDateTime } from "@/utils/date";
import styles from "./EventCard.module.css";

interface EventCardProps {
  event: Event;
}

export function EventCard({ event }: EventCardProps) {
  return (
    <Card className={styles.card} padding="none">
      <div className={styles.imageWrap}>
        <Image src={event.image} alt={event.title} fill className={styles.image} sizes="(max-width: 768px) 100vw, 33vw" />
        <span className={styles.category}>{event.category}</span>
      </div>
      <div className={styles.body}>
        <p className={styles.date}>{formatDateTime(event.date)}</p>
        <h3 className={styles.title}>{event.title}</h3>
        <p className={styles.venue}>{event.venue.name} · {event.venue.city}</p>
        <div className={styles.footer}>
          <div>
            <span className={styles.from}>{HOME_TEXT.fromLabel}</span>
            <p className={styles.price}>{formatCurrency(event.priceFrom, event.currency)}</p>
          </div>
          <Link href={ROUTES.eventDetails(event.id)}>
            <Button variant="secondary" size="sm">{HOME_TEXT.viewDetails}</Button>
          </Link>
        </div>
      </div>
    </Card>
  );
}
