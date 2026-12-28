// Server-side mirror of apps/web/lib/promo.ts: the Valentine's Day Sale
// schedule checkout enforces. test/figurinePromo.test.mjs fails if the dates or
// amounts drift from the web copy. Cutoffs are exclusive Central-time instants.

export type PaintOption = "painted" | "unpainted";

export const FIGURINE_SALE = {
  name: "Valentine's Day Sale",
  startsAt: "2026-12-28T00:00:00-06:00",
  endsAt: "2027-02-15T00:00:00-06:00",
  finishes: {
    painted: {
      regularCents: 14900,
      saleCents: 12900,
      couponId: "valentines-2027-painted",
      deliveryCutoff: "2027-01-24T00:00:00-06:00",
      orderByLabel: "Jan 23",
    },
    unpainted: {
      regularCents: 9900,
      saleCents: 5900,
      couponId: "valentines-2027-unpainted",
      deliveryCutoff: "2027-02-03T00:00:00-06:00",
      orderByLabel: "Feb 2",
    },
  },
} as const;

export type FigurineCheckoutPricing = {
  regularCents: number;
  /** coupon to apply, or null when no sale discount applies */
  couponId: string | null;
  discountCents: number;
  /** what the customer pays for the figurine */
  chargedCents: number;
  /** shown under Stripe's pay button, or null */
  deliveryMessage: string | null;
};

const at = (iso: string) => new Date(iso).getTime();

export function isFigurineSaleActive(now: Date): boolean {
  const t = now.getTime();
  return t >= at(FIGURINE_SALE.startsAt) && t < at(FIGURINE_SALE.endsAt);
}

/**
 * Pricing for one figurine checkout. `listCents` is the configured Stripe
 * price's unit amount: the sale coupon applies only when that price is the
 * regular price, so a stale price ID (for example the old $129 launch price)
 * can never be discounted twice.
 */
export function figurineCheckoutPricing(input: {
  paintOption: PaintOption;
  listCents: number;
  now: Date;
}): FigurineCheckoutPricing {
  const finish = FIGURINE_SALE.finishes[input.paintOption];
  const active = isFigurineSaleActive(input.now);
  const couponApplies = active && input.listCents === finish.regularCents;
  const discountCents = couponApplies ? finish.regularCents - finish.saleCents : 0;

  let deliveryMessage: string | null = null;
  if (active) {
    const label = input.paintOption === "painted" ? "Painted" : "4-color";
    deliveryMessage =
      input.now.getTime() < at(finish.deliveryCutoff)
        ? `${label} orders placed by ${finish.orderByLabel} arrive by Valentine's Day.`
        : `${label} orders placed now arrive after Valentine's Day.`;
  }

  return {
    regularCents: finish.regularCents,
    couponId: couponApplies ? finish.couponId : null,
    discountCents,
    chargedCents: input.listCents - discountCents,
    deliveryMessage,
  };
}
