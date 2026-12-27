import { Card } from "@/components/ui/Card";
import { PriceSummary } from "@/components/common/PriceSummary";
import { OrderLineItems } from "@/features/checkout/components/OrderLineItems";
import { CHECKOUT_TEXT } from "@/constants/text";
import type { CheckoutState } from "@/types/checkout";
import styles from "./CheckoutSummary.module.css";

interface CheckoutSummaryProps {
  checkout: CheckoutState;
}

export function CheckoutSummary({ checkout }: CheckoutSummaryProps) {
  return (
    <Card className={styles.card}>
      <h2 className={styles.title}>{CHECKOUT_TEXT.orderSummaryTitle}</h2>
      <p className={styles.eventName}>{checkout.eventTitle}</p>
      <div className={styles.section}>
        <h3 className={styles.sectionTitle}>Selected seats</h3>
        <OrderLineItems items={checkout.items} currency={checkout.breakdown.currency} />
      </div>
      <div className={styles.section}>
        <h3 className={styles.sectionTitle}>{CHECKOUT_TEXT.priceBreakdownTitle}</h3>
        <PriceSummary breakdown={checkout.breakdown} />
      </div>
    </Card>
  );
}
