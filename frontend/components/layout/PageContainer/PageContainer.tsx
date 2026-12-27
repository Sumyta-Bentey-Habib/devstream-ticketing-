import type { ReactNode } from "react";
import { classNames } from "@/utils/classNames";
import styles from "./PageContainer.module.css";

export interface PageContainerProps {
  children: ReactNode;
  className?: string;
  as?: "div" | "main" | "section";
}

export function PageContainer({ children, className, as: Component = "div" }: PageContainerProps) {
  return <Component className={classNames(styles.container, className)}>{children}</Component>;
}
