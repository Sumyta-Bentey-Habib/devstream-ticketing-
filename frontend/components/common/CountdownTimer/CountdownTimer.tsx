import { formatDuration } from "@/utils/date";
import { classNames } from "@/utils/classNames";
import styles from "./CountdownTimer.module.css";

interface CountdownTimerProps {
  label: string;
  secondsLeft: number;
  isWarning: boolean;
  isExpired: boolean;
  expiredMessage: string;
}

export function CountdownTimer({ label, secondsLeft, isWarning, isExpired, expiredMessage }: CountdownTimerProps) {
  return (
    <div className={classNames(styles.container, isWarning && styles.warning, isExpired && styles.expired)} aria-live="polite">
      <div>
        <p className={styles.label}>{label}</p>
        <p className={styles.time}>{isExpired ? "00:00" : formatDuration(secondsLeft)}</p>
      </div>
      {isExpired ? <p className={styles.message}>{expiredMessage}</p> : <p className={styles.message}>Complete payment to secure your seats.</p>}
    </div>
  );
}
