export function formatDate(isoDate: string, locale: string = "en-US"): string {
  const date = new Date(isoDate);
  return new Intl.DateTimeFormat(locale, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

export function formatTime(isoDate: string, locale: string = "en-US"): string {
  const date = new Date(isoDate);
  return new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function formatDateTime(isoDate: string, locale: string = "en-US"): string {
  return `${formatDate(isoDate, locale)} · ${formatTime(isoDate, locale)}`;
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const remainingSeconds = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
}
