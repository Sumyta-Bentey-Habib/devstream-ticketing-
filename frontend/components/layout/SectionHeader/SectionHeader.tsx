import type { ReactNode } from "react";
import { classNames } from "@/utils/classNames";
import styles from "./SectionHeader.module.css";

export interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  className?: string;
  align?: "left" | "center";
}

export function SectionHeader({ title, subtitle, action, className, align = "left" }: SectionHeaderProps) {
  return (
    <div className={classNames(styles.header, styles[align], className)}>
      <div>
        <h2 className={styles.title}>{title}</h2>
        {subtitle ? <p className={styles.subtitle}>{subtitle}</p> : null}
      </div>
      {action ? <div className={styles.action}>{action}</div> : null}
    </div>
  );
}
