"use client";

import { useMemo, useSyncExternalStore } from "react";
import { getPromoState, type PromoState } from "@/lib/promo";

// Shared clocks. The landing page is statically prerendered, so the server
// snapshot is 0 ("time unknown") and sale-dependent UI renders only after
// hydration, from the visitor's real clock. Two tick rates keep price blocks
// from re-rendering every second while the countdown does.
function makeClock(intervalMs: number) {
  let now = Date.now();
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setInterval> | null = null;
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (!timer) {
        now = Date.now();
        timer = setInterval(() => {
          now = Date.now();
          listeners.forEach((fn) => fn());
        }, intervalMs);
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && timer) {
          clearInterval(timer);
          timer = null;
        }
      };
    },
    getSnapshot: () => now,
    getServerSnapshot: () => 0,
  };
}

const secondClock = makeClock(1000);
const minuteClock = makeClock(30_000);

/** Current time in ms, or 0 during SSR and hydration. */
export function useNow(tick: "second" | "minute" = "minute"): number {
  const clock = tick === "second" ? secondClock : minuteClock;
  return useSyncExternalStore(
    clock.subscribe,
    clock.getSnapshot,
    clock.getServerSnapshot
  );
}

/** Sale state for the visitor's clock, or null before hydration. */
export function usePromo(): PromoState | null {
  const now = useNow("minute");
  return useMemo(() => (now ? getPromoState(new Date(now)) : null), [now]);
}
