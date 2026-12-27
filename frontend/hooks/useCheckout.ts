"use client";

import { useMemo, useState } from "react";
import type { CheckoutState } from "@/types/checkout";
import { submitCheckoutOrder } from "@/services/checkoutService";
import { PAYMENT_METHODS, type PaymentMethodId } from "@/constants/payment";

export function useCheckout(initialState: CheckoutState | null) {
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodId>(PAYMENT_METHODS[0].id);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = useMemo(() => {
    return Boolean(initialState && initialState.items.length > 0 && !isSubmitting && !isSuccess);
  }, [initialState, isSubmitting, isSuccess]);

  const submit = async () => {
    if (!initialState || initialState.items.length === 0) return;
    setIsSubmitting(true);
    setError(null);
    try {
      await submitCheckoutOrder({ ...initialState, paymentMethod });
      setIsSuccess(true);
    } catch {
      setError("Payment could not be completed. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return { paymentMethod, setPaymentMethod, isSubmitting, isSuccess, error, canSubmit, submit };
}
