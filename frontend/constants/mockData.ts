import type { Booking } from "@/types/booking";
import type { DashboardMetrics } from "@/types/dashboard";
import type { Event } from "@/types/event";
import type { SeatMap, SeatSection } from "@/types/seat";

export const MOCK_EVENTS: Event[] = [
  {
    id: "evt-1",
    title: "Indigo Nights Live",
    description:
      "An immersive live music experience featuring emerging indie artists, cinematic lighting, and a curated setlist designed for an intimate evening.",
    category: "music",
    date: "2026-10-12T19:00:00Z",
    endDate: "2026-10-12T22:00:00Z",
    venue: {
      name: "Skyline Concert Hall",
      address: "12 Harbor Avenue",
      city: "San Francisco, CA",
      capacity: 320,
      note: "Doors open 60 minutes before showtime. Mobile tickets accepted.",
    },
    image:
      "https://images.unsplash.com/photo-1470229722913-7c0e2dbbafd3?auto=format&fit=crop&w=1200&q=80",
    priceFrom: 49,
    currency: "USD",
    featured: true,
    tags: ["Live music", "Indoor"],
    pricingCategories: [
      { id: "vip", name: "VIP", price: 129, currency: "USD", available: 24, description: "Front rows with lounge access" },
      { id: "standard", name: "Standard", price: 79, currency: "USD", available: 120, description: "Great view, balanced value" },
      { id: "economy", name: "Economy", price: 49, currency: "USD", available: 80, description: "Affordable seats, full experience" },
    ],
  },
  {
    id: "evt-2",
    title: "Product Builders Conference 2026",
    description:
      "A full-day conference for product managers, designers, and engineers. Learn practical strategies for building products users love.",
    category: "conference",
    date: "2026-11-05T09:00:00Z",
    endDate: "2026-11-05T17:00:00Z",
    venue: {
      name: "Riverfront Convention Center",
      address: "88 Market Street",
      city: "Austin, TX",
      capacity: 500,
      note: "Badge pickup starts at 8:00 AM. Complimentary coffee and lunch included.",
    },
    image:
      "https://images.unsplash.com/photo-1540575467063-178a50c2df87?auto=format&fit=crop&w=1200&q=80",
    priceFrom: 89,
    currency: "USD",
    featured: true,
    tags: ["Tech", "Networking"],
    pricingCategories: [
      { id: "premium", name: "Premium", price: 199, currency: "USD", available: 40, description: "Workshop access + front seating" },
      { id: "standard", name: "Standard", price: 129, currency: "USD", available: 200, description: "Full conference access" },
      { id: "student", name: "Student", price: 89, currency: "USD", available: 60, description: "Valid student ID required" },
    ],
  },
  {
    id: "evt-3",
    title: "The Midnight Play",
    description:
      "A modern theater production blending drama and humor with a striking stage design. A memorable night for theater lovers.",
    category: "theater",
    date: "2026-10-28T18:30:00Z",
    endDate: "2026-10-28T21:00:00Z",
    venue: {
      name: "Grand Oak Theatre",
      address: "5 Crescent Road",
      city: "Chicago, IL",
      capacity: 240,
      note: "Late entry is restricted during the opening act.",
    },
    image:
      "https://images.unsplash.com/photo-1503095396549-807759245b35?auto=format&fit=crop&w=1200&q=80",
    priceFrom: 39,
    currency: "USD",
    featured: false,
    tags: ["Theater", "Drama"],
    pricingCategories: [
      { id: "front", name: "Front", price: 89, currency: "USD", available: 30, description: "Closest to the stage" },
      { id: "middle", name: "Middle", price: 59, currency: "USD", available: 90, description: "Balanced view and comfort" },
      { id: "balcony", name: "Balcony", price: 39, currency: "USD", available: 70, description: "Budget-friendly seats" },
    ],
  },
  {
    id: "evt-4",
    title: "City Derby Finals",
    description:
      "The season's most anticipated matchup. Experience the energy of the crowd and every moment of the action live from the stadium.",
    category: "sports",
    date: "2026-12-02T16:00:00Z",
    endDate: "2026-12-02T18:30:00Z",
    venue: {
      name: "National Arena",
      address: "1 Stadium Way",
      city: "Seattle, WA",
      capacity: 800,
      note: "Gates open 2 hours before kickoff. Security screening required.",
    },
    image:
      "https://images.unsplash.com/photo-1508098682722-e99c43a406b2?auto=format&fit=crop&w=1200&q=80",
    priceFrom: 35,
    currency: "USD",
    featured: false,
    tags: ["Sports", "Outdoor"],
    pricingCategories: [
      { id: "premium", name: "Premium", price: 120, currency: "USD", available: 50, description: "Best sightlines" },
      { id: "standard", name: "Standard", price: 65, currency: "USD", available: 300, description: "Great atmosphere" },
      { id: "general", name: "General", price: 35, currency: "USD", available: 250, description: "General admission seating" },
    ],
  },
];

function buildSection(
  eventId: string,
  sectionId: string,
  sectionName: string,
  rows: string[],
  seatsPerRow: number,
  price: number,
  categoryId: string,
  bookedKeys: string[] = [],
  heldKeys: string[] = [],
): SeatSection {
  return {
    id: sectionId,
    name: sectionName,
    rows: rows.map((row) => ({
      row,
      seats: Array.from({ length: seatsPerRow }, (_, index) => {
        const number = index + 1;
        const id = `${eventId}-${sectionId}-${row}-${number}`;
        const key = `${row}-${number}`;
        const status = bookedKeys.includes(key)
          ? "booked"
          : heldKeys.includes(key)
            ? "held"
            : "available";
        return {
          id,
          row,
          number,
          label: `${row}${number}`,
          status,
          price,
          categoryId,
        };
      }),
    })),
  };
}

export const MOCK_SEAT_MAPS: Record<string, SeatMap> = {
  "evt-1": {
    eventId: "evt-1",
    sections: [
      buildSection("evt-1", "vip", "VIP", ["A", "B"], 8, 129, "vip", ["A-3", "A-4", "B-5"], ["A-6"]),
      buildSection("evt-1", "standard", "Standard", ["C", "D", "E"], 10, 79, "standard", ["C-2", "D-7", "D-8", "E-1"], ["C-5", "C-6"]),
      buildSection("evt-1", "economy", "Economy", ["F", "G"], 12, 49, "economy", ["F-10", "G-3", "G-4"], []),
    ],
  },
  "evt-2": {
    eventId: "evt-2",
    sections: [
      buildSection("evt-2", "premium", "Premium", ["A", "B"], 8, 199, "premium", ["A-1", "B-8"], ["A-2"]),
      buildSection("evt-2", "standard", "Standard", ["C", "D", "E"], 10, 129, "standard", ["C-3", "D-5", "E-9"], ["D-6"]),
      buildSection("evt-2", "student", "Student", ["F", "G"], 10, 89, "student", ["F-1", "F-2"], []),
    ],
  },
  "evt-3": {
    eventId: "evt-3",
    sections: [
      buildSection("evt-3", "front", "Front", ["A", "B"], 8, 89, "front", ["A-4"], ["B-2"]),
      buildSection("evt-3", "middle", "Middle", ["C", "D", "E"], 10, 59, "middle", ["C-5", "D-1"], []),
      buildSection("evt-3", "balcony", "Balcony", ["F", "G"], 10, 39, "balcony", ["F-8", "G-9"], []),
    ],
  },
  "evt-4": {
    eventId: "evt-4",
    sections: [
      buildSection("evt-4", "premium", "Premium", ["A", "B"], 10, 120, "premium", ["A-5", "A-6"], ["B-1"]),
      buildSection("evt-4", "standard", "Standard", ["C", "D", "E"], 12, 65, "standard", ["C-7", "D-2", "E-10"], []),
      buildSection("evt-4", "general", "General", ["F", "G"], 12, 35, "general", ["F-3", "G-11"], ["G-12"]),
    ],
  },
};

export const MOCK_BOOKINGS: Booking[] = [
  {
    id: "bk-1001",
    eventId: "evt-1",
    eventTitle: "Indigo Nights Live",
    eventDate: "2026-10-12T19:00:00Z",
    bookedAt: "2026-09-20T10:15:00Z",
    status: "confirmed",
    seats: ["C5", "C6"],
    totalPaid: 173.8,
    currency: "USD",
    ticket: {
      ticketCode: "DST-IND-1001",
      venueName: "Skyline Concert Hall",
      venueAddress: "12 Harbor Avenue, San Francisco, CA",
      eventDate: "2026-10-12T19:00:00Z",
      seats: ["C5", "C6"],
    },
    canCancel: true,
  },
  {
    id: "bk-1002",
    eventId: "evt-2",
    eventTitle: "Product Builders Conference 2026",
    eventDate: "2026-11-05T09:00:00Z",
    bookedAt: "2026-09-28T14:40:00Z",
    status: "pending",
    seats: ["D4"],
    totalPaid: 141.9,
    currency: "USD",
    ticket: {
      ticketCode: "DST-PBC-1002",
      venueName: "Riverfront Convention Center",
      venueAddress: "88 Market Street, Austin, TX",
      eventDate: "2026-11-05T09:00:00Z",
      seats: ["D4"],
    },
    canCancel: true,
  },
  {
    id: "bk-1003",
    eventId: "evt-3",
    eventTitle: "The Midnight Play",
    eventDate: "2026-10-28T18:30:00Z",
    bookedAt: "2026-08-14T09:05:00Z",
    status: "cancelled",
    seats: ["B3", "B4"],
    totalPaid: 195.8,
    currency: "USD",
    ticket: {
      ticketCode: "DST-TMP-1003",
      venueName: "Grand Oak Theatre",
      venueAddress: "5 Crescent Road, Chicago, IL",
      eventDate: "2026-10-28T18:30:00Z",
      seats: ["B3", "B4"],
    },
    canCancel: false,
  },
];

export const MOCK_DASHBOARD_METRICS: DashboardMetrics = {
  revenueMetrics: [
    { id: "rev", label: "Total revenue", value: "$48,920", change: "+12.5% vs last month", trend: "up" },
    { id: "tickets", label: "Tickets sold", value: "1,284", change: "+8.1% vs last month", trend: "up" },
    { id: "events", label: "Active events", value: "12", change: "2 launching this week", trend: "flat" },
    { id: "occupancy", label: "Avg. occupancy", value: "76%", change: "+4.3% vs last month", trend: "up" },
  ],
  occupancyStats: [
    { eventId: "evt-1", eventTitle: "Indigo Nights Live", sold: 214, capacity: 320, occupancyRate: 67 },
    { eventId: "evt-2", eventTitle: "Product Builders Conference 2026", sold: 410, capacity: 500, occupancyRate: 82 },
    { eventId: "evt-3", eventTitle: "The Midnight Play", sold: 168, capacity: 240, occupancyRate: 70 },
    { eventId: "evt-4", eventTitle: "City Derby Finals", sold: 688, capacity: 800, occupancyRate: 86 },
  ],
  analytics: [
    { label: "Mon", bookings: 42, revenue: 3200 },
    { label: "Tue", bookings: 58, revenue: 4100 },
    { label: "Wed", bookings: 51, revenue: 3900 },
    { label: "Thu", bookings: 76, revenue: 5600 },
    { label: "Fri", bookings: 95, revenue: 7400 },
    { label: "Sat", bookings: 120, revenue: 9800 },
    { label: "Sun", bookings: 84, revenue: 6200 },
  ],
  managedEvents: [
    { id: "evt-1", title: "Indigo Nights Live", date: "2026-10-12T19:00:00Z", sold: 214, capacity: 320, revenue: 16840, currency: "USD", status: "on_sale" },
    { id: "evt-2", title: "Product Builders Conference 2026", date: "2026-11-05T09:00:00Z", sold: 410, capacity: 500, revenue: 52900, currency: "USD", status: "on_sale" },
    { id: "evt-3", title: "The Midnight Play", date: "2026-10-28T18:30:00Z", sold: 240, capacity: 240, revenue: 14160, currency: "USD", status: "sold_out" },
    { id: "evt-4", title: "City Derby Finals", date: "2026-12-02T16:00:00Z", sold: 688, capacity: 800, revenue: 44720, currency: "USD", status: "on_sale" },
  ],
};
