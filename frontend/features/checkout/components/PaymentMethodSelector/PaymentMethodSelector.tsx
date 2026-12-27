"use client";

import { PAYMENT_METHODS, type PaymentMethodId } from "@/constants/payment";
import styles from "./PaymentMethodSelector.module.css";

interface PaymentMethodSelectorProps {
  selectedMethodId: PaymentMethodId;
  onChange: (methodId: PaymentMethodId) => void;
}

export function PaymentMethodSelector({ selectedMethodId, onChange }: PaymentMethodSelectorProps) {
  return (
    <div className={styles.list} role="radiogroup" aria-label="Payment method">
      {PAYMENT_METHODS.map((method) => (
        <label key={method.id} className={styles.option}>
          <input
            className={styles.radio}
            type="radio"
            name="paymentMethod"
            value={method.id}
            checked={selectedMethodId === method.id}
            onChange={() => onChange(method.id)}
          />
          <span className={styles.content}>
            <span className={styles.label}>{method.label}</span>
            <span className={styles.description}>{method.description}</span>
          </span>
        </label>
      ))}
    </div>
  );
}
