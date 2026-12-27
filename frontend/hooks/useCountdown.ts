"use client";

import { useEffect, useState } from "react";

export function useCountdown(initialSeconds: number, isActive: boolean = true) {
  const [secondsLeft, setSecondsLeft] = useState(initialSeconds);

  useEffect(() => {
    setSecondsLeft(initialSeconds);
  }, [initialSeconds]);

  useEffect(() => {
    if (!isActive) return;
    if (secondsLeft <= 0) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isActive, secondsLeft]);

  return {
    secondsLeft,
    isExpired: secondsLeft <= 0,
    isWarning: secondsLeft > 0 && secondsLeft <= 120,
  };
}
