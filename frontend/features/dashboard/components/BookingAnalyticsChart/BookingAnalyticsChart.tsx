import { Card } from "@/components/ui/Card";
import type { AnalyticsPoint } from "@/types/dashboard";
import styles from "./BookingAnalyticsChart.module.css";

interface BookingAnalyticsChartProps {
  data: AnalyticsPoint[];
}

export function BookingAnalyticsChart({ data }: BookingAnalyticsChartProps) {
  const max = Math.max(...data.map((point) => point.bookings), 1);
  return (
    <Card className={styles.card}>
      <div className={styles.chart}>
        {data.map((point) => (
          <div key={point.label} className={styles.column}>
            <div className={styles.barWrap} aria-label={`${point.label} ${point.bookings} bookings`}>
              <div className={styles.bar} style={{ height: `${(point.bookings / max) * 100}%` }} />
            </div>
            <span className={styles.label}>{point.label}</span>
          </div>
        ))}
      </div>
      <p className={styles.caption}>Bookings per day (last 7 days)</p>
    </Card>
  );
}
