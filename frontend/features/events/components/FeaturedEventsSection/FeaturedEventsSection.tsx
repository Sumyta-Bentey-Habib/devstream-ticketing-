import { SectionHeader } from "@/components/layout/SectionHeader";
import { EventCard } from "@/components/common/EventCard";
import { HOME_TEXT } from "@/constants/text";
import type { Event } from "@/types/event";
import styles from "./FeaturedEventsSection.module.css";

interface FeaturedEventsSectionProps {
  events: Event[];
}

export function FeaturedEventsSection({ events }: FeaturedEventsSectionProps) {
  if (events.length === 0) return null;
  return (
    <section className={styles.section} aria-labelledby="featured-events-title">
      <SectionHeader title={HOME_TEXT.featuredTitle} subtitle={HOME_TEXT.featuredSubtitle} />
      <div className={styles.grid}>
        {events.map((event) => (
          <EventCard key={event.id} event={event} />
        ))}
      </div>
    </section>
  );
}
