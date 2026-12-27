import { Card } from "@/components/ui/Card";
import type { OccupancyStat } from "@/types/dashboard";
import styles from "./OccupancyStats.module.css";

interface OccupancyStatsProps {
  stats: OccupancyStat[];
}

export function OccupancyStats({ stats }: OccupancyStatsProps) {
  return (
    <Card className={styles.card}>
      <div className={styles.list}>
        {stats.map((stat) => (
          <div key={stat.eventId} className={styles.item}>
            <div className={styles.rowTop}>
              <p className={styles.title}>{stat.eventTitle}</p>
              <p className={styles.value}>{stat.sold} / {stat.capacity} ({stat.occupancyRate}%)</p>
            </div>
            <div className={styles.track} aria-hidden="true">
              <div className={styles.fill} style={{ width: `${stat.occupancyRate}%` }} />
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
