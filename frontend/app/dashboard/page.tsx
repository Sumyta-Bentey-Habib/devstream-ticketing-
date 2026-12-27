"use client";

import { AppHeader } from "@/components/layout/AppHeader";
import { AppFooter } from "@/components/layout/AppFooter";
import { PageContainer } from "@/components/layout/PageContainer";
import { SectionHeader } from "@/components/layout/SectionHeader";
import { ErrorState } from "@/components/common/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { RevenueOverview } from "@/features/dashboard/components/RevenueOverview";
import { OccupancyStats } from "@/features/dashboard/components/OccupancyStats";
import { BookingAnalyticsChart } from "@/features/dashboard/components/BookingAnalyticsChart";
import { EventManagementTable } from "@/features/dashboard/components/EventManagementTable";
import { useDashboardMetrics } from "@/hooks/useDashboardMetrics";
import { DASHBOARD_TEXT } from "@/constants/text";
import styles from "./page.module.css";

export default function DashboardPage() {
  const { metrics, isLoading, error, refetch } = useDashboardMetrics();

  return (
    <div className={styles.page}>
      <AppHeader />
      <PageContainer as="main" className={styles.main}>
        <div className={styles.header}>
          <div>
            <p className={styles.eyebrow}>Organizer</p>
            <h1 className={styles.title}>{DASHBOARD_TEXT.title}</h1>
            <p className={styles.subtitle}>{DASHBOARD_TEXT.subtitle}</p>
          </div>
        </div>

        {isLoading ? (
          <div className={styles.loading}>
            <div className={styles.metricsLoading}>
              <Skeleton height="120px" />
              <Skeleton height="120px" />
              <Skeleton height="120px" />
              <Skeleton height="120px" />
            </div>
            <Skeleton height="320px" />
          </div>
        ) : error || !metrics ? (
          <ErrorState description={error ?? "Unable to load dashboard."} onRetry={refetch} />
        ) : (
          <div className={styles.content}>
            <section className={styles.section}>
              <SectionHeader title={DASHBOARD_TEXT.revenueTitle} subtitle="A snapshot of your ticketing performance." />
              <RevenueOverview metrics={metrics.revenueMetrics} />
            </section>

            <section className={styles.gridSection}>
              <div className={styles.panel}>
                <SectionHeader title={DASHBOARD_TEXT.analyticsTitle} subtitle="Track booking volume across the week." />
                <BookingAnalyticsChart data={metrics.analytics} />
              </div>
              <div className={styles.panel}>
                <SectionHeader title={DASHBOARD_TEXT.occupancyTitle} subtitle="See how each event is filling up." />
                <OccupancyStats stats={metrics.occupancyStats} />
              </div>
            </section>

            <section className={styles.section}>
              <SectionHeader title={DASHBOARD_TEXT.eventsTitle} subtitle="Manage your events and monitor sales at a glance." />
              <div className={styles.tableCard}>
                <EventManagementTable events={metrics.managedEvents} />
              </div>
            </section>
          </div>
        )}
      </PageContainer>
      <AppFooter />
    </div>
  );
}
