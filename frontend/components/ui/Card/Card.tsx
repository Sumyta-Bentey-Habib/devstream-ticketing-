import type { HTMLAttributes, ReactNode } from "react";
import { classNames } from "@/utils/classNames";
import styles from "./Card.module.css";

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  padding?: "none" | "sm" | "md" | "lg";
}

export function Card({ children, padding = "md", className, ...props }: CardProps) {
  return (
    <div className={classNames(styles.card, styles[padding], className)} {...props}>
      {children}
    </div>
  );
}
