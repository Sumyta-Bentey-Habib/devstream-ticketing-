"use client";

import { useRouter } from "next/navigation";
import { AppHeader } from "@/components/layout/AppHeader";
import { AppFooter } from "@/components/layout/AppFooter";
import { PageContainer } from "@/components/layout/PageContainer";
import { BookingList } from "@/features/bookings/components/BookingList";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { useBookings } from "@/hooks/useBookings";
import { BOOKINGS_TEXT } from "@/constants/text";
import { ROUTES } from "@/constants/routes";
import styles from "./page.module.css";

export default function BookingsPage() {
  const router = useRouter();
  const {
    bookings,
    isLoading,
    error,
    expandedBookingId,
    pendingCancelId,
    load,
    toggleDetails,
    requestCancel,
    closeCancelModal,
    confirmCancel,
  } = useBookings();

  return (
    <div className={styles.page}>
      <AppHeader />
      <PageContainer as="main" className={styles.main}>
        <div className={styles.header}>
          <div>
            <p className={styles.eyebrow}>Your tickets</p>
            <h1 className={styles.title}>{BOOKINGS_TEXT.title}</h1>
            <p className={styles.subtitle}>{BOOKINGS_TEXT.subtitle}</p>
          </div>
        </div>

        {isLoading ? (
          <div className={styles.loading}>
            <Skeleton height="160px" />
            <Skeleton height="160px" />
            <Skeleton height="160px" />
          </div>
        ) : error ? (
          <ErrorState description={error} onRetry={load} />
        ) : bookings.length === 0 ? (
          <EmptyState
            title={BOOKINGS_TEXT.emptyTitle}
            description={BOOKINGS_TEXT.emptyDescription}
            actionLabel={BOOKINGS_TEXT.browseEvents}
            onAction={() => router.push(ROUTES.home)}
          />
        ) : (
          <BookingList
            bookings={bookings}
            expandedBookingId={expandedBookingId}
            onToggleDetails={toggleDetails}
            onCancel={requestCancel}
          />
        )}
      </PageContainer>
      <AppFooter />

      <Modal
        isOpen={Boolean(pendingCancelId)}
        title={BOOKINGS_TEXT.confirmCancelTitle}
        onClose={closeCancelModal}
        actions={
          <>
            <Button variant="secondary" onClick={closeCancelModal}>{BOOKINGS_TEXT.keepBooking}</Button>
            <Button variant="danger" onClick={confirmCancel}>{BOOKINGS_TEXT.confirmCancel}</Button>
          </>
        }
      >
        <p>{BOOKINGS_TEXT.confirmCancelDescription}</p>
      </Modal>
    </div>
  );
}
