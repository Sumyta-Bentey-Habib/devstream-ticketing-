"use client";

import type { FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { EVENT_CATEGORIES } from "@/constants/eventCategories";
import { HOME_TEXT } from "@/constants/text";
import type { EventSearchFilters } from "@/hooks/useEventSearch";
import styles from "./SearchBar.module.css";

interface SearchBarProps {
  filters: EventSearchFilters;
  onChange: <K extends keyof EventSearchFilters>(key: K, value: EventSearchFilters[K]) => void;
  onSubmit: () => void;
}

export function SearchBar({ filters, onChange, onSubmit }: SearchBarProps) {
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmit();
  };

  return (
    <form className={styles.form} onSubmit={handleSubmit} role="search">
      <div className={styles.fieldGrow}>
        <Input
          id="search-query"
          name="query"
          label={HOME_TEXT.searchTitle}
          placeholder={HOME_TEXT.searchPlaceholder}
          value={filters.query}
          onChange={(e) => onChange("query", e.target.value)}
        />
      </div>
      <div className={styles.field}>
        <Input
          id="search-location"
          name="location"
          label="Location"
          placeholder={HOME_TEXT.searchLocationPlaceholder}
          value={filters.location}
          onChange={(e) => onChange("location", e.target.value)}
        />
      </div>
      <div className={styles.field}>
        <Input
          id="search-date"
          name="date"
          label={HOME_TEXT.searchDateLabel}
          type="date"
          value={filters.date}
          onChange={(e) => onChange("date", e.target.value)}
        />
      </div>
      <div className={styles.field}>
        <Select
          id="search-category"
          name="category"
          label={HOME_TEXT.searchCategoryLabel}
          value={filters.category}
          onChange={(e) => onChange("category", e.target.value)}
          options={EVENT_CATEGORIES.map((c) => ({ value: c.value, label: c.label }))}
        />
      </div>
      <div className={styles.action}>
        <Button type="submit" fullWidth>{HOME_TEXT.searchButton}</Button>
      </div>
    </form>
  );
}
