import { MOCK_DASHBOARD_METRICS } from "@/constants/mockData";
import type { DashboardMetrics } from "@/types/dashboard";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function getDashboardMetrics(): Promise<DashboardMetrics> {
  await delay(150);
  return MOCK_DASHBOARD_METRICS;
}
