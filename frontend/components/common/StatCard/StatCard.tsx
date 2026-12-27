import { Card } from "@/components/ui/Card";
import styles from "./StatCard.module.css";

interface StatCardProps {
  label: string;
  value: string;
  change: string;
  trend: "up" | "down" | "flat";
}

export function StatCard({ label, value, change, trend }: StatCardProps) {
  return (
    <Card className={styles.card} padding="md">
      <p className={styles.label}>{label}</p>
      <p className={styles.value}>{value}</p>
      <p className={`${styles.change} ${styles[trend]}`}>{change}</p>
    </Card>
  );
}
