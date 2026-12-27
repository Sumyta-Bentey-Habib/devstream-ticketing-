import type { SelectHTMLAttributes } from "react";
import { classNames } from "@/utils/classNames";
import styles from "./Select.module.css";

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  options: SelectOption[];
  error?: string;
}

export function Select({ label, options, error, className, id, ...props }: SelectProps) {
  const selectId = id ?? props.name;
  return (
    <div className={styles.container}>
      <label className={styles.label} htmlFor={selectId}>{label}</label>
      <select
        id={selectId}
        className={classNames(styles.select, error && styles.selectError, className)}
        aria-invalid={Boolean(error)}
        {...props}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
    </div>
  );
}
