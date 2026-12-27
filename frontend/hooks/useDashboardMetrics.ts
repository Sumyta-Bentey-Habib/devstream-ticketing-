"use client";

import { useEffect, useState } from "react";
import type { DashboardMetrics } from "@/types/dashboard";
import { getDashboardMetrics } from "@/services/dashboardService";

export function useDashboardMetrics() {
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await getDashboardMetrics();
      setMetrics(data);
    } catch {
      setError("Unable to load dashboard metrics.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return { metrics, isLoading, error, refetch: load };
}
