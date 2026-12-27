import type { InputHTMLAttributes } from "react";
import { classNames } from "@/utils/classNames";
import styles from "./Input.module.css";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  helpText?: string;
  containerClassName?: string;
}

export function Input({ label, error, helpText, containerClassName, className, id, ...props }: InputProps) {
  const inputId = id ?? props.name;
  return (
    <div className={classNames(styles.container, containerClassName)}>
      <label className={styles.label} htmlFor={inputId}>
        {label}
      </label>
      <input
        id={inputId}
        className={classNames(styles.input, error && styles.inputError, className)}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${inputId}-error` : helpText ? `${inputId}-help` : undefined}
        {...props}
      />
      {error ? (
        <p className={styles.error} id={`${inputId}-error`} role="alert">
          {error}
        </p>
      ) : helpText ? (
        <p className={styles.help} id={`${inputId}-help`}>
          {helpText}
        </p>
      ) : null}
    </div>
  );
}
