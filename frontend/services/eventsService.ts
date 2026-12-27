import { MOCK_EVENTS, MOCK_SEAT_MAPS } from "@/constants/mockData";
import type { Event } from "@/types/event";
import type { SeatMap } from "@/types/seat";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function getEvents(): Promise<Event[]> {
  await delay(150);
  return MOCK_EVENTS;
}

export async function getEventById(eventId: string): Promise<Event | null> {
  await delay(120);
  return MOCK_EVENTS.find((event) => event.id === eventId) ?? null;
}

export async function getSeatMap(eventId: string): Promise<SeatMap | null> {
  await delay(120);
  return MOCK_SEAT_MAPS[eventId] ?? null;
}
