import { classNames } from "@/utils/classNames";
import styles from "./Divider.module.css";

export function Divider({ className }: { className?: string }) {
  return <hr className={classNames(styles.divider, className)} />;
}
