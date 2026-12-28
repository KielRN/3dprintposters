"use client";

import Link from "next/link";
import { DeliveryLine, PriceTag } from "@/components/promo/PromoBits";
import { SALE, type Finish } from "@/lib/promo";
import { usePromo } from "@/lib/usePromo";

const finishes: Array<{ id: Finish; title: string; body: string }> = [
  {
    id: "painted",
    title: "Painted & finished",
    body: "Hand-painted by our studio artist, sealed, and ready for the shelf.",
  },
  {
    id: "unpainted",
    title: "4-color printed (unpainted)",
    body: "Printed in four colors on our studio 3D printer.",
  },
];

// The offer, right after the hero: real prices, the crossed-out regular
// price, and each finish's true Valentine's delivery date.
export function LandingOffer() {
  const promo = usePromo();

  return (
    <section className="bg-[var(--cream)] text-[var(--ink)]">
      <div className="mx-auto max-w-7xl px-5 pb-8 pt-20 sm:px-7 lg:px-10">
        <div className="grid gap-10 rounded-2xl border border-[var(--clay)] bg-white/70 p-6 shadow-sm sm:p-10 md:grid-cols-[1fr_1.2fr] md:items-center md:gap-12">
          <div>
            <h2 className="display max-w-[16ch] text-[clamp(2rem,4.5vw,3.25rem)] leading-[1.08]">
              Give them something they&apos;ll keep.
            </h2>
            <p className="mt-5 max-w-[42ch] text-lg leading-relaxed text-[var(--ink)]/80">
              {promo === null || promo.saleActive
                ? `${SALE.name} prices on every figurine, with free shipping. Prices go back up after ${SALE.endsLabel}.`
                : "Every figurine ships free, made to order and inspected before it leaves our studio."}
            </p>
            <div className="mt-8 flex flex-col items-start gap-2">
              <Link href="/start" className="primary-button h-12 px-7 text-base">
                Start with their photo
              </Link>
              <span className="text-sm font-semibold text-[var(--muted)]">
                See their concept free before you order.
              </span>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {finishes.map((finish) => {
              const pricing = promo?.finishes[finish.id];
              const recommended =
                promo !== null &&
                promo.saleActive &&
                promo.recommendedFinish === finish.id &&
                Boolean(pricing?.arrivesByValentines);
              return (
                <div
                  key={finish.id}
                  className={`flex flex-col gap-3 rounded-xl border-2 bg-white p-5 ${
                    recommended ? "border-[var(--ember)]" : "border-[var(--line)]"
                  }`}
                >
                  <span className="font-bold">{finish.title}</span>
                  {pricing ? (
                    <PriceTag pricing={pricing} size="lg" />
                  ) : (
                    <span className="skeleton-shimmer block h-9 w-32 rounded-md" />
                  )}
                  <span className="text-sm leading-relaxed text-[var(--muted)]">
                    {finish.body}
                  </span>
                  {pricing ? <DeliveryLine pricing={pricing} /> : null}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
