export const EVENT_CATEGORIES = [
  { value: "all", label: "All categories" },
  { value: "music", label: "Music" },
  { value: "conference", label: "Conference" },
  { value: "theater", label: "Theater" },
  { value: "sports", label: "Sports" },
] as const;

export type EventCategory = (typeof EVENT_CATEGORIES)[number]["value"];
