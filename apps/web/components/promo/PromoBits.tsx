"use client";

import {
  deadlineShort,
  deliveryNote,
  formatCountdown,
  formatPrice,
  type FinishPricing,
} from "@/lib/promo";
import { useNow, usePromo } from "@/lib/usePromo";

/** Live countdown to a real deadline. Empty until hydration. */
export function Countdown({ to }: { to: Date }) {
  const now = useNow("second");
  if (!now) return null;
  return (
    <span className="tabular-nums" suppressHydrationWarning>
      {formatCountdown(to.getTime() - now)}
    </span>
  );
}

/**
 * Thin ink sale bar. Holds its 36px height before hydration so nothing jumps,
 * and renders nothing once the sale is over.
 */
export function PromoBar({ className = "" }: { className?: string }) {
  const promo = usePromo();

  if (promo && !promo.saleActive) return null;

  return (
    <div
      className={`flex h-9 items-center justify-center bg-[var(--ink)] px-4 text-[13px] font-semibold text-[var(--cream)] ${className}`}
      role="region"
      aria-label="Valentine's Day Sale"
    >
      {promo ? (
        <>
          {/* narrow screens: one compact line */}
          <p className="truncate sm:hidden">
            <span className="text-[var(--ember)]">Valentine&apos;s Sale</span>
            {`: from ${formatPrice(promo.fromCents)}. ${deadlineShort(promo) ?? ""}`}
          </p>
          {/* wider screens: offer + live countdown to the next real deadline */}
          <p className="hidden items-center gap-3 sm:flex">
            <span className="text-[var(--ember)]">Valentine&apos;s Day Sale</span>
            <span aria-hidden="true" className="text-[var(--cream)]/40">
              ·
            </span>
            <span>
              From {formatPrice(promo.fromCents)}{" "}
              <s className="font-normal text-[var(--cream)]/60">
                {formatPrice(promo.fromRegularCents)}
              </s>
              , free shipping
            </span>
            {promo.nextDeadline ? (
              <>
                <span aria-hidden="true" className="text-[var(--cream)]/40">
                  ·
                </span>
                <span className="font-normal text-[var(--cream)]/80">
                  {promo.nextDeadline.label}{" "}
                  <strong className="font-bold text-[var(--cream)]">
                    <Countdown to={promo.nextDeadline.at} />
                  </strong>
                </span>
              </>
            ) : null}
          </p>
        </>
      ) : null}
    </div>
  );
}

/** Sale price, the crossed-out regular price, and the saving. */
export function PriceTag({
  pricing,
  size = "md",
}: {
  pricing: FinishPricing;
  size?: "md" | "lg";
}) {
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <span
        className={`font-extrabold text-[var(--ink)] ${
          size === "lg" ? "text-3xl" : "text-xl"
        }`}
      >
        <span className="sr-only">{pricing.onSale ? "Sale price " : "Price "}</span>
        {formatPrice(pricing.priceCents)}
      </span>
      {pricing.onSale && pricing.saveCents > 0 ? (
        <>
          <s className="text-sm font-semibold text-[var(--muted)]">
            <span className="sr-only">Regular price </span>
            {formatPrice(pricing.regularCents)}
          </s>
          <span className="rounded-full bg-[var(--ember)]/10 px-2 py-0.5 text-xs font-bold text-[var(--terracotta)]">
            Save {formatPrice(pricing.saveCents)}
          </span>
        </>
      ) : null}
    </span>
  );
}

/** Delivery promise line under a finish, true to the order-by dates. */
export function DeliveryLine({ pricing }: { pricing: FinishPricing }) {
  const note = deliveryNote(pricing);
  if (!note) return null;
  return (
    <span
      className={`text-sm ${
        pricing.arrivesByValentines
          ? "font-semibold text-[var(--moss)]"
          : "text-[var(--muted)]"
      }`}
    >
      {note}
    </span>
  );
}
