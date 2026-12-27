import { Divider } from "@/components/ui/Divider";
import { CHECKOUT_TEXT } from "@/constants/text";
import type { PriceBreakdown } from "@/types/checkout";
import { formatCurrency } from "@/utils/currency";
import styles from "./PriceSummary.module.css";

interface PriceSummaryProps {
  breakdown: PriceBreakdown;
}

export function PriceSummary({ breakdown }: PriceSummaryProps) {
  const rows = [
    { label: CHECKOUT_TEXT.subtotal, value: breakdown.subtotal },
    { label: CHECKOUT_TEXT.discount, value: -breakdown.discount },
    { label: CHECKOUT_TEXT.serviceFee, value: breakdown.serviceFee },
    { label: CHECKOUT_TEXT.vat, value: breakdown.vat },
  ];

  return (
    <div className={styles.container}>
      <div className={styles.rows}>
        {rows.map((row) => (
          <div key={row.label} className={styles.row}>
            <span className={styles.label}>{row.label}</span>
            <span className={styles.value}>
              {row.value < 0 ? `- ${formatCurrency(Math.abs(row.value), breakdown.currency)}` : formatCurrency(row.value, breakdown.currency)}
            </span>
          </div>
        ))}
      </div>
      <Divider className={styles.divider} />
      <div className={styles.totalRow}>
        <span className={styles.totalLabel}>{CHECKOUT_TEXT.total}</span>
        <span className={styles.totalValue}>{formatCurrency(breakdown.total, breakdown.currency)}</span>
      </div>
    </div>
  );
}
