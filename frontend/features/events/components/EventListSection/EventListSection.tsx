import { SectionHeader } from "@/components/layout/SectionHeader";
import { EventCard } from "@/components/common/EventCard";
import { EmptyState } from "@/components/common/EmptyState";
import { HOME_TEXT } from "@/constants/text";
import type { Event } from "@/types/event";
import styles from "./EventListSection.module.css";

interface EventListSectionProps {
  events: Event[];
  onClearFilters: () => void;
  hasActiveFilters: boolean;
}

export function EventListSection({ events, onClearFilters, hasActiveFilters }: EventListSectionProps) {
  return (
    <section className={styles.section} id="events" aria-labelledby="events-title">
      <SectionHeader title={HOME_TEXT.listingsTitle} subtitle={HOME_TEXT.listingsSubtitle} />
      {events.length === 0 ? (
        <EmptyState
          title={HOME_TEXT.noEventsTitle}
          description={HOME_TEXT.noEventsDescription}
          actionLabel={hasActiveFilters ? HOME_TEXT.clearFilters : undefined}
          onAction={hasActiveFilters ? onClearFilters : undefined}
        />
      ) : (
        <div className={styles.grid}>
          {events.map((event) => (
            <EventCard key={event.id} event={event} />
          ))}
        </div>
      )}
    </section>
  );
}
