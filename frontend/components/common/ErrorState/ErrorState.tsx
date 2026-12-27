import { Button } from "@/components/ui/Button";
import { COMMON_TEXT } from "@/constants/text";
import styles from "./ErrorState.module.css";

interface ErrorStateProps {
  title?: string;
  description: string;
  onRetry?: () => void;
}

export function ErrorState({ title = COMMON_TEXT.errorTitle, description, onRetry }: ErrorStateProps) {
  return (
    <div className={styles.container} role="alert">
      <h3 className={styles.title}>{title}</h3>
      <p className={styles.description}>{description}</p>
      {onRetry ? <Button variant="secondary" onClick={onRetry}>{COMMON_TEXT.retry}</Button> : null}
    </div>
  );
}
