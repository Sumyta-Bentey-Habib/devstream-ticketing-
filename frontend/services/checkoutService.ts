import type { CheckoutState } from "@/types/checkout";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function submitCheckoutOrder(payload: CheckoutState & { paymentMethod: string }): Promise<{ confirmationId: string }> {
  await delay(700);
  return {
    confirmationId: `conf-${payload.eventId ?? "unknown"}-${Date.now()}`,
  };
}
