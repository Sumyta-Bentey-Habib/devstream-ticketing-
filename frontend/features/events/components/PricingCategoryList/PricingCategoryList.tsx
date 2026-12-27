import { Card } from "@/components/ui/Card";
import { EVENT_DETAILS_TEXT } from "@/constants/text";
import type { PricingCategory } from "@/types/event";
import { formatCurrency } from "@/utils/currency";
import styles from "./PricingCategoryList.module.css";

interface PricingCategoryListProps {
  categories: PricingCategory[];
}

export function PricingCategoryList({ categories }: PricingCategoryListProps) {
  return (
    <Card className={styles.card}>
      <h2 className={styles.title}>{EVENT_DETAILS_TEXT.pricingTitle}</h2>
      <div className={styles.list}>
        {categories.map((category) => (
          <div key={category.id} className={styles.item}>
            <div className={styles.info}>
              <p className={styles.name}>{category.name}</p>
              <p className={styles.description}>{category.description}</p>
              <p className={styles.availability}>{category.available} {EVENT_DETAILS_TEXT.seatsRemaining}</p>
            </div>
            <p className={styles.price}>{formatCurrency(category.price, category.currency)}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}
