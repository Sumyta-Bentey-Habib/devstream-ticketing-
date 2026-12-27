export const ROUTES = {
  home: "/",
  events: "/events",
  eventDetails: (eventId: string) => `/events/${eventId}`,
  checkout: "/checkout",
  bookings: "/bookings",
  dashboard: "/dashboard",
} as const;
