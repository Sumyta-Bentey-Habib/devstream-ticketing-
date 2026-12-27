"use client";

import { useEffect, useState } from "react";
import { AppHeader } from "@/components/layout/AppHeader";
import { AppFooter } from "@/components/layout/AppFooter";
import { PageContainer } from "@/components/layout/PageContainer";
import { HeroSection } from "@/features/events/components/HeroSection";
import { FeaturedEventsSection } from "@/features/events/components/FeaturedEventsSection";
import { EventListSection } from "@/features/events/components/EventListSection";
import { useEventSearch } from "@/hooks/useEventSearch";
import { getEvents } from "@/services/eventsService";
import type { Event } from "@/types/event";
import { ErrorState } from "@/components/common/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import styles from "./page.module.css";

export default function HomePage() {
  const [events, setEvents] = useState<Event[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { filters, filteredEvents, updateFilter, applyFilters, clearFilters, hasActiveFilters } = useEventSearch(events);

  const loadEvents = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await getEvents();
      setEvents(data);
    } catch {
      setError("Unable to load events.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadEvents();
  }, []);

  const featuredEvents = filteredEvents.filter((event) => event.featured);

  return (
    <div className={styles.page}>
      <AppHeader />
      <PageContainer as="main" className={styles.main}>
        <HeroSection filters={filters} onChange={updateFilter} onSubmit={applyFilters} />

        {isLoading ? (
          <div className={styles.loadingGrid} aria-label="Loading events">
            <Skeleton height="320px" />
            <Skeleton height="320px" />
            <Skeleton height="320px" />
          </div>
        ) : error ? (
          <ErrorState description={error} onRetry={loadEvents} />
        ) : (
          <>
            <FeaturedEventsSection events={featuredEvents} />
            <EventListSection
              events={filteredEvents}
              onClearFilters={clearFilters}
              hasActiveFilters={hasActiveFilters}
            />
          </>
        )}
      </PageContainer>
      <AppFooter />
    </div>
  );
}
