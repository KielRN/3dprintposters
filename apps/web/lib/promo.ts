// Valentine's Day Sale: the one source of truth for on-site sale copy, prices,
// order-by dates and countdowns. Every boundary is a real date. Checkout
// applies the matching discount server-side from the mirror in
// apps/functions/src/figurinePromo.ts (a functions test keeps the two in step).
// All instants are Central time; each cutoff is exclusive (the first moment the
// rule no longer applies), so "order by Jan 23" ends at 11:59 pm on Jan 23.

export type Finish = "painted" | "unpainted";

export const SALE = {
  name: "Valentine's Day Sale",
  startsAt: "2026-12-28T00:00:00-06:00",
  endsAt: "2027-02-15T00:00:00-06:00",
  endsLabel: "Feb 14",
  finishes: {
    painted: {
      regularCents: 14900,
      saleCents: 12900,
      deliveryCutoff: "2027-01-24T00:00:00-06:00",
      orderByLabel: "Jan 23",
    },
    unpainted: {
      regularCents: 9900,
      saleCents: 5900,
      deliveryCutoff: "2027-02-03T00:00:00-06:00",
      orderByLabel: "Feb 2",
    },
  },
} as const;

export type FinishPricing = {
  finish: Finish;
  regularCents: number;
  priceCents: number;
  saveCents: number;
  onSale: boolean;
  /** true while an order placed now still arrives by Valentine's Day */
  arrivesByValentines: boolean;
  orderByLabel: string;
};

export type PromoDeadline = {
  kind: "painted-delivery" | "unpainted-delivery" | "sale-end";
  at: Date;
  /** short label for the countdown, e.g. "Painted Valentine's delivery ends in" */
  label: string;
};

export type PromoState = {
  saleActive: boolean;
  finishes: Record<Finish, FinishPricing>;
  /** the nearest real deadline still ahead, or null once the sale is over */
  nextDeadline: PromoDeadline | null;
  /** the finish to pre-select: the best one that still arrives in time */
  recommendedFinish: Finish;
  /** lowest price on offer right now, for "from $59" copy */
  fromCents: number;
  fromRegularCents: number;
};

const at = (iso: string) => new Date(iso).getTime();

export function getPromoState(now: Date): PromoState {
  const t = now.getTime();
  const saleActive = t >= at(SALE.startsAt) && t < at(SALE.endsAt);

  const pricing = (finish: Finish): FinishPricing => {
    const f = SALE.finishes[finish];
    const priceCents = saleActive ? f.saleCents : f.regularCents;
    return {
      finish,
      regularCents: f.regularCents,
      priceCents,
      saveCents: f.regularCents - priceCents,
      onSale: saleActive,
      arrivesByValentines: saleActive && t < at(f.deliveryCutoff),
      orderByLabel: f.orderByLabel,
    };
  };

  const finishes = { painted: pricing("painted"), unpainted: pricing("unpainted") };

  let nextDeadline: PromoDeadline | null = null;
  if (saleActive) {
    if (finishes.painted.arrivesByValentines) {
      nextDeadline = {
        kind: "painted-delivery",
        at: new Date(SALE.finishes.painted.deliveryCutoff),
        label: "Painted Valentine's delivery ends in",
      };
    } else if (finishes.unpainted.arrivesByValentines) {
      nextDeadline = {
        kind: "unpainted-delivery",
        at: new Date(SALE.finishes.unpainted.deliveryCutoff),
        label: "4-color Valentine's delivery ends in",
      };
    } else {
      nextDeadline = {
        kind: "sale-end",
        at: new Date(SALE.endsAt),
        label: "Sale ends in",
      };
    }
  }

  const recommendedFinish: Finish =
    finishes.painted.arrivesByValentines || !finishes.unpainted.arrivesByValentines
      ? "painted"
      : "unpainted";

  return {
    saleActive,
    finishes,
    nextDeadline,
    recommendedFinish,
    fromCents: finishes.unpainted.priceCents,
    fromRegularCents: finishes.unpainted.regularCents,
  };
}

export function formatPrice(cents: number): string {
  const dollars = cents / 100;
  return Number.isInteger(dollars) ? `$${dollars}` : `$${dollars.toFixed(2)}`;
}

/** "3d 4h 12m", or "4h 12m 05s" inside the last day. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  return `${h}h ${String(m).padStart(2, "0")}m ${String(s).padStart(2, "0")}s`;
}

/** Compact deadline line for narrow sale bars, e.g. "Order by Jan 23 for Feb 14". */
export function deadlineShort(state: PromoState): string | null {
  switch (state.nextDeadline?.kind) {
    case "painted-delivery":
      return `Order by ${SALE.finishes.painted.orderByLabel} for Feb 14`;
    case "unpainted-delivery":
      return `4-color by ${SALE.finishes.unpainted.orderByLabel} for Feb 14`;
    case "sale-end":
      return `Ends ${SALE.endsLabel}`;
    default:
      return null;
  }
}

/** One-line delivery note for a finish card, or null when no promise applies. */
export function deliveryNote(pricing: FinishPricing): string | null {
  if (!pricing.onSale) return null;
  if (pricing.arrivesByValentines) {
    return `Order by ${pricing.orderByLabel} for Valentine's delivery`;
  }
  return "Arrives after Valentine's Day";
}
