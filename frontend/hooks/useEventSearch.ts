"use client";

import { useMemo, useState } from "react";
import type { Event } from "@/types/event";

export interface EventSearchFilters {
  query: string;
  location: string;
  date: string;
  category: string;
}

const INITIAL_FILTERS: EventSearchFilters = {
  query: "",
  location: "",
  date: "",
  category: "all",
};

export function useEventSearch(events: Event[]) {
  const [filters, setFilters] = useState<EventSearchFilters>(INITIAL_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState<EventSearchFilters>(INITIAL_FILTERS);

  const filteredEvents = useMemo(() => {
    return events.filter((event) => {
      const query = appliedFilters.query.trim().toLowerCase();
      const location = appliedFilters.location.trim().toLowerCase();
      const matchesQuery =
        !query ||
        event.title.toLowerCase().includes(query) ||
        event.venue.name.toLowerCase().includes(query) ||
        event.venue.city.toLowerCase().includes(query);
      const matchesLocation = !location || event.venue.city.toLowerCase().includes(location) || event.venue.name.toLowerCase().includes(location);
      const matchesCategory = appliedFilters.category === "all" || event.category === appliedFilters.category;
      const matchesDate = !appliedFilters.date || event.date.slice(0, 10) === appliedFilters.date;
      return matchesQuery && matchesLocation && matchesCategory && matchesDate;
    });
  }, [events, appliedFilters]);

  const updateFilter = <K extends keyof EventSearchFilters>(key: K, value: EventSearchFilters[K]) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  const applyFilters = () => setAppliedFilters(filters);
  const clearFilters = () => {
    setFilters(INITIAL_FILTERS);
    setAppliedFilters(INITIAL_FILTERS);
  };

  return { filters, filteredEvents, updateFilter, applyFilters, clearFilters, hasActiveFilters: JSON.stringify(appliedFilters) !== JSON.stringify(INITIAL_FILTERS) };
}
