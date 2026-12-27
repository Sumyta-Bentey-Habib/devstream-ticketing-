import { classNames } from "@/utils/classNames";
import styles from "./Skeleton.module.css";

export interface SkeletonProps {
  width?: string;
  height?: string;
  className?: string;
}

export function Skeleton({ width, height, className }: SkeletonProps) {
  return <div className={classNames(styles.skeleton, className)} style={{ width, height }} aria-hidden="true" />;
}
