import { StatCard } from "@/components/common/StatCard";
import type { RevenueMetric } from "@/types/dashboard";
import styles from "./RevenueOverview.module.css";

interface RevenueOverviewProps {
  metrics: RevenueMetric[];
}

export function RevenueOverview({ metrics }: RevenueOverviewProps) {
  return (
    <div className={styles.grid}>
      {metrics.map((metric) => (
        <StatCard key={metric.id} label={metric.label} value={metric.value} change={metric.change} trend={metric.trend} />
      ))}
    </div>
  );
}
