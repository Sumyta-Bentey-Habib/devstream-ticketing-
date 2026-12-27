import type { ID } from "./common";

export interface Venue {
  name: string;
  address: string;
  city: string;
  capacity: number;
  note: string;
}

export interface PricingCategory {
  id: ID;
  name: string;
  price: number;
  currency: string;
  available: number;
  description: string;
}

export interface Event {
  id: ID;
  title: string;
  description: string;
  category: "music" | "conference" | "theater" | "sports";
  date: string; // ISO
  endDate: string; // ISO
  venue: Venue;
  image: string;
  priceFrom: number;
  currency: string;
  featured: boolean;
  pricingCategories: PricingCategory[];
  tags: string[];
}
