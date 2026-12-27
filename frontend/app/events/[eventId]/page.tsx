"use client";

import { use } from "react";
import Link from "next/link";
import { AppHeader } from "@/components/layout/AppHeader";
import { AppFooter } from "@/components/layout/AppFooter";
import { PageContainer } from "@/components/layout/PageContainer";
import { EventDetailsPanel } from "@/features/events/components/EventDetailsPanel";
import { VenueInfoCard } from "@/features/events/components/VenueInfoCard";
import { PricingCategoryList } from "@/features/events/components/PricingCategoryList";
import { SeatSelectionPanel } from "@/features/seats/components/SeatSelectionPanel";
import { ErrorState } from "@/components/common/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { useEventDetails } from "@/hooks/useEventDetails";
import { ROUTES } from "@/constants/routes";
import { EVENT_DETAILS_TEXT } from "@/constants/text";
import styles from "./page.module.css";

interface EventDetailsPageProps {
  params: Promise<{ eventId: string }>;
}

export default function EventDetailsPage({ params }: EventDetailsPageProps) {
  const { eventId } = use(params);
  const { event, seatMap, isLoading, error, refetch } = useEventDetails(eventId);

  return (
    <div className={styles.page}>
      <AppHeader />
      <PageContainer as="main" className={styles.main}>
        <Link href={ROUTES.home} className={styles.backLink}>
          ← {EVENT_DETAILS_TEXT.backToEvents}
        </Link>

        {isLoading ? (
          <div className={styles.loading}>
            <Skeleton height="220px" />
            <Skeleton height="320px" />
          </div>
        ) : error || !event || !seatMap ? (
          <ErrorState description={error ?? "Event not found."} onRetry={refetch} />
        ) : (
          <div className={styles.content}>
            <div className={styles.topGrid}>
              <EventDetailsPanel event={event} />
              <div className={styles.sideColumn}>
                <VenueInfoCard venue={event.venue} />
                <PricingCategoryList categories={event.pricingCategories} />
              </div>
            </div>

            <SeatSelectionPanel event={event} seatMap={seatMap} />
          </div>
        )}
      </PageContainer>
      <AppFooter />
    </div>
  );
}
