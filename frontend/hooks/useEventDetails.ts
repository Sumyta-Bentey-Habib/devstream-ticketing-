"use client";

import { useEffect, useState } from "react";
import type { Event } from "@/types/event";
import type { SeatMap } from "@/types/seat";
import { getEventById, getSeatMap } from "@/services/eventsService";

export function useEventDetails(eventId: string) {
  const [event, setEvent] = useState<Event | null>(null);
  const [seatMap, setSeatMap] = useState<SeatMap | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [eventResult, seatMapResult] = await Promise.all([getEventById(eventId), getSeatMap(eventId)]);
      if (!eventResult) {
        setError("Event not found.");
      }
      setEvent(eventResult);
      setSeatMap(seatMapResult);
    } catch {
      setError("Unable to load event details.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);

  return { event, seatMap, isLoading, error, refetch: load };
}
