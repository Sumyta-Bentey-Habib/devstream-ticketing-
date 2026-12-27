import type { ID } from "./common";

export interface RevenueMetric {
  id: ID;
  label: string;
  value: string;
  change: string;
  trend: "up" | "down" | "flat";
}

export interface OccupancyStat {
  eventId: ID;
  eventTitle: string;
  sold: number;
  capacity: number;
  occupancyRate: number;
}

export interface AnalyticsPoint {
  label: string;
  bookings: number;
  revenue: number;
}

export interface ManagedEvent {
  id: ID;
  title: string;
  date: string;
  sold: number;
  capacity: number;
  revenue: number;
  currency: string;
  status: "on_sale" | "sold_out" | "draft";
}

export interface DashboardMetrics {
  revenueMetrics: RevenueMetric[];
  occupancyStats: OccupancyStat[];
  analytics: AnalyticsPoint[];
  managedEvents: ManagedEvent[];
}
