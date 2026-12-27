import { classNames } from "@/utils/classNames";
import styles from "./Badge.module.css";

export type BadgeTone = "neutral" | "info" | "success" | "warning" | "danger";

export interface BadgeProps {
  label: string;
  tone?: BadgeTone;
  className?: string;
}

export function Badge({ label, tone = "neutral", className }: BadgeProps) {
  return <span className={classNames(styles.badge, styles[tone], className)}>{label}</span>;
}
