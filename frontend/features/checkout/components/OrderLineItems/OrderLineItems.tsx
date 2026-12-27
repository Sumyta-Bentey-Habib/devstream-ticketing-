import type { OrderItem } from "@/types/checkout";
import { formatCurrency } from "@/utils/currency";
import styles from "./OrderLineItems.module.css";

interface OrderLineItemsProps {
  items: OrderItem[];
  currency: string;
}

export function OrderLineItems({ items, currency }: OrderLineItemsProps) {
  return (
    <div className={styles.list}>
      {items.map((item) => (
        <div key={item.seatId} className={styles.item}>
          <div>
            <p className={styles.seat}>Seat {item.seatLabel}</p>
            <p className={styles.category}>{item.categoryName}</p>
          </div>
          <p className={styles.price}>{formatCurrency(item.price, currency)}</p>
        </div>
      ))}
    </div>
  );
}
