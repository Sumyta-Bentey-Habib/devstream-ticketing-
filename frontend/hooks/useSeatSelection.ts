"use client";

import { useMemo, useState } from "react";
import type { SeatMap } from "@/types/seat";
import type { OrderItem } from "@/types/checkout";
import { flattenSeats } from "@/utils/seats";
import { calculatePriceBreakdown } from "@/utils/pricing";
import { PRICING_CONFIG } from "@/constants/payment";

export function useSeatSelection(seatMap: SeatMap | null, eventTitle: string) {
  const [selectedSeatIds, setSelectedSeatIds] = useState<string[]>([]);

  const toggleSeat = (seatId: string) => {
    if (!seatMap) return;
    const seat = flattenSeats(seatMap).find((item) => item.id === seatId);
    if (!seat || seat.status !== "available") return;
    setSelectedSeatIds((prev) => (prev.includes(seatId) ? prev.filter((id) => id !== seatId) : [...prev, seatId]));
  };

  const clearSelection = () => setSelectedSeatIds([]);

  const selectedSeats = useMemo(() => {
    if (!seatMap) return [];
    const seats = flattenSeats(seatMap);
    return selectedSeatIds
      .map((id) => seats.find((seat) => seat.id === id))
      .filter((seat): seat is NonNullable<typeof seat> => Boolean(seat));
  }, [seatMap, selectedSeatIds]);

  const orderItems: OrderItem[] = useMemo(() => {
    return selectedSeats.map((seat) => ({
      seatId: seat.id,
      seatLabel: seat.label,
      categoryName: seat.categoryId.charAt(0).toUpperCase() + seat.categoryId.slice(1),
      price: seat.price,
    }));
  }, [selectedSeats]);

  const breakdown = useMemo(() => {
    return calculatePriceBreakdown(orderItems, {
      serviceFeeRate: PRICING_CONFIG.serviceFeeRate,
      vatRate: PRICING_CONFIG.vatRate,
      currency: PRICING_CONFIG.currency,
      discountRate: 0,
    });
  }, [orderItems]);

  return { selectedSeatIds, selectedSeats, orderItems, breakdown, toggleSeat, clearSelection, eventTitle };
}
