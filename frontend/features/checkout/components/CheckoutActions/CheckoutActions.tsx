"use client";

import { Button } from "@/components/ui/Button";
import { CHECKOUT_TEXT } from "@/constants/text";
import styles from "./CheckoutActions.module.css";

interface CheckoutActionsProps {
  onPay: () => void;
  onBack: () => void;
  isSubmitting: boolean;
  isDisabled: boolean;
}

export function CheckoutActions({ onPay, onBack, isSubmitting, isDisabled }: CheckoutActionsProps) {
  return (
    <div className={styles.actions}>
      <Button onClick={onPay} isLoading={isSubmitting} disabled={isDisabled} fullWidth>
        {isSubmitting ? CHECKOUT_TEXT.processing : CHECKOUT_TEXT.payNow}
      </Button>
      <Button variant="ghost" onClick={onBack} fullWidth>
        {CHECKOUT_TEXT.backToEvent}
      </Button>
    </div>
  );
}
