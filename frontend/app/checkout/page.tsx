"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AppHeader } from "@/components/layout/AppHeader";
import { AppFooter } from "@/components/layout/AppFooter";
import { PageContainer } from "@/components/layout/PageContainer";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { CountdownTimer } from "@/components/common/CountdownTimer";
import { EmptyState } from "@/components/common/EmptyState";
import { CheckoutSummary } from "@/features/checkout/components/CheckoutSummary";
import { PaymentMethodSelector } from "@/features/checkout/components/PaymentMethodSelector";
import { CheckoutActions } from "@/features/checkout/components/CheckoutActions";
import { CHECKOUT_TEXT } from "@/constants/text";
import { ROUTES } from "@/constants/routes";
import { PRICING_CONFIG } from "@/constants/payment";
import { useCountdown } from "@/hooks/useCountdown";
import { useCheckout } from "@/hooks/useCheckout";
import type { CheckoutState } from "@/types/checkout";
import styles from "./page.module.css";

export default function CheckoutPage() {
  const router = useRouter();
  const [checkoutState, setCheckoutState] = useState<CheckoutState | null>(null);
  const [isReady, setIsReady] = useState(false);
  const { secondsLeft, isExpired, isWarning } = useCountdown(PRICING_CONFIG.holdDurationSeconds, true);
  const { paymentMethod, setPaymentMethod, isSubmitting, isSuccess, error, canSubmit, submit } = useCheckout(checkoutState);

  useEffect(() => {
    const raw = sessionStorage.getItem("devstream_checkout");
    if (raw) {
      try {
        setCheckoutState(JSON.parse(raw) as CheckoutState);
      } catch {
        setCheckoutState(null);
      }
    }
    setIsReady(true);
  }, []);

  useEffect(() => {
    if (isSuccess) {
      sessionStorage.removeItem("devstream_checkout");
    }
  }, [isSuccess]);

  const handleBack = () => {
    if (checkoutState?.eventId) {
      router.push(ROUTES.eventDetails(checkoutState.eventId));
      return;
    }
    router.push(ROUTES.home);
  };

  return (
    <div className={styles.page}>
      <AppHeader />
      <PageContainer as="main" className={styles.main}>
        <div className={styles.header}>
          <div>
            <p className={styles.eyebrow}>Secure checkout</p>
            <h1 className={styles.title}>{CHECKOUT_TEXT.title}</h1>
            <p className={styles.subtitle}>{CHECKOUT_TEXT.subtitle}</p>
          </div>
        </div>

        {!isReady ? null : !checkoutState || checkoutState.items.length === 0 ? (
          <EmptyState
            title={CHECKOUT_TEXT.noSelectionTitle}
            description={CHECKOUT_TEXT.noSelectionDescription}
            actionLabel={CHECKOUT_TEXT.browseEvents}
            onAction={() => router.push(ROUTES.home)}
          />
        ) : isSuccess ? (
          <Card className={styles.successCard}>
            <div className={styles.successIcon} aria-hidden="true">✓</div>
            <h2 className={styles.successTitle}>{CHECKOUT_TEXT.successTitle}</h2>
            <p className={styles.successDescription}>{CHECKOUT_TEXT.successDescription}</p>
            <div className={styles.successActions}>
              <Link href={ROUTES.bookings}><Button>{CHECKOUT_TEXT.viewBookings}</Button></Link>
              <Link href={ROUTES.home}><Button variant="secondary">Browse more events</Button></Link>
            </div>
          </Card>
        ) : (
          <div className={styles.layout}>
            <div className={styles.left}>
              <CheckoutSummary checkout={checkoutState} />
            </div>
            <div className={styles.right}>
              <Card className={styles.paymentCard}>
                <h2 className={styles.sectionTitle}>{CHECKOUT_TEXT.paymentTitle}</h2>
                <CountdownTimer
                  label={CHECKOUT_TEXT.holdTimerLabel}
                  secondsLeft={secondsLeft}
                  isWarning={isWarning}
                  isExpired={isExpired}
                  expiredMessage={CHECKOUT_TEXT.holdTimerExpired}
                />
                <div className={styles.block}>
                  <h3 className={styles.blockTitle}>{CHECKOUT_TEXT.paymentMethodLabel}</h3>
                  <PaymentMethodSelector selectedMethodId={paymentMethod} onChange={setPaymentMethod} />
                </div>
                {error ? <p className={styles.error} role="alert">{error}</p> : null}
                <p className={styles.note}>{CHECKOUT_TEXT.secureNote}</p>
                <p className={styles.terms}>{CHECKOUT_TEXT.termsNote}</p>
                <CheckoutActions
                  onPay={submit}
                  onBack={handleBack}
                  isSubmitting={isSubmitting}
                  isDisabled={!canSubmit || isExpired}
                />
              </Card>
            </div>
          </div>
        )}
      </PageContainer>
      <AppFooter />
    </div>
  );
}
