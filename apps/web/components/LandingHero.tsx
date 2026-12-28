"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useFrameScrub, type FrameSet } from "@/lib/useFrameScrub";
import { StoryfrontAccountNav } from "@/components/storyfront/StoryfrontAccountNav";
import { PromoBar } from "@/components/promo/PromoBits";
import { formatPrice } from "@/lib/promo";
import { usePromo } from "@/lib/usePromo";

// Photo -> hand-painted chibi on her named base (first half of the
// Valentine's hero cut). Desktop frames are the full 16:9 shot; mobile frames
// are a square crop centred on the subject so she fills a phone screen.
const DESKTOP: FrameSet = { dir: "/landing/hero/desktop", count: 121 };
const MOBILE: FrameSet = { dir: "/landing/hero/mobile", count: 121 };
const STATIC_FRAME = "/landing/hero/desktop/frame-0121.webp";
const PX_PER_FRAME = 20;

function LandingHeader({ solid, showBar }: { solid: boolean; showBar: boolean }) {
  return (
    <header className="fixed inset-x-0 top-0 z-40">
      {showBar ? <PromoBar /> : null}
      <div
        className={`border-b transition-colors duration-300 max-md:border-[var(--line)] max-md:bg-[var(--cream)] ${
          solid
            ? "border-[var(--line)] bg-[var(--cream)]/95 backdrop-blur"
            : "border-transparent"
        }`}
      >
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5 sm:px-7 lg:px-10">
          <Link
            href="/"
            className={`display text-xl tracking-tight transition-colors max-md:text-[var(--ember)] ${
              solid ? "text-[var(--ink)]" : "text-white"
            }`}
          >
            3DPrintYou
          </Link>
          <div className="flex items-center gap-4">
            <StoryfrontAccountNav
              className="hidden items-center gap-4 text-sm font-semibold sm:flex"
              signInHref="/start?auth=sign-in#account"
              createHref="/start?auth=create#account"
              signInClassName={`transition-colors ${
                solid
                  ? "text-[var(--ink)] hover:text-[var(--ember)]"
                  : "text-white/85 hover:text-white"
              }`}
              createClassName={`transition-colors ${
                solid
                  ? "text-[var(--ink)] hover:text-[var(--ember)]"
                  : "text-white/90 hover:text-white"
              }`}
              emailClassName={solid ? "text-[var(--muted)]" : "text-white/70"}
            />
            <Link
              href="/start"
              className="inline-flex h-9 items-center rounded-lg bg-[var(--ember)] px-4 text-sm font-extrabold text-white transition-colors hover:bg-[var(--terracotta)]"
            >
              Start
            </Link>
          </div>
        </div>
      </div>
    </header>
  );
}

function HeroCta({ fromCents }: { fromCents: number | null }) {
  return (
    <div className="flex flex-col items-start gap-2">
      <Link href="/start" className="primary-button h-12 px-7 text-base">
        {fromCents ? `Make theirs from ${formatPrice(fromCents)}` : "Make theirs"}
      </Link>
      <span className="text-sm font-semibold text-[var(--ink)]/75">
        See their concept free before you order.
      </span>
    </div>
  );
}

export function LandingHero() {
  const [scrub, setScrub] = useState(false);
  const [solidHeader, setSolidHeader] = useState(false);
  const promo = usePromo();

  const sectionRef = useRef<HTMLElement>(null);
  const stickyRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);

  // reserve the sale bar until hydration says the sale is over
  const showBar = promo === null || promo.saleActive;
  const valentinesReady = Boolean(
    promo &&
      (promo.finishes.painted.arrivesByValentines ||
        promo.finishes.unpainted.arrivesByValentines)
  );
  const fromCents = promo?.fromCents ?? null;
  const offsets = { "--bar-h": showBar ? "2.25rem" : "0px" } as CSSProperties;

  useEffect(() => {
    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    const nav = navigator as Navigator & {
      deviceMemory?: number;
      connection?: { saveData?: boolean };
    };
    const lowPower =
      (typeof nav.deviceMemory === "number" && nav.deviceMemory <= 2) ||
      nav.connection?.saveData === true;
    if (!reduce && !lowPower) setScrub(true);
  }, []);

  // header turns solid once the top sentinel scrolls out of view
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => setSolidHeader(!entry.isIntersecting),
      { rootMargin: "-100px 0px 0px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [scrub]);

  useFrameScrub({
    canvasRef,
    scrollRef: sectionRef,
    progressRef: stickyRef,
    enabled: scrub,
    desktop: DESKTOP,
    mobile: MOBILE,
    pxPerFrame: PX_PER_FRAME,
    mobileAspect: 1
  });

  // opacity windows driven by the --p scroll var (0 -> 1 across the scrub).
  // No giant wordmark beat: the photo itself is the opening, and the header
  // carries the brand.
  const line1 = "clamp(0, calc((0.36 - var(--p, 0)) / 0.06), 1)";
  const line2 =
    "min(clamp(0, calc((var(--p, 0) - 0.36) / 0.06), 1), clamp(0, calc((0.68 - var(--p, 0)) / 0.06), 1))";
  const line3 = "clamp(0, calc((var(--p, 0) - 0.66) / 0.06), 1)";

  const lines = [
    { text: "One photo of your person.", opacity: line1 },
    { text: "Sculpted into a figurine with their name.", opacity: line2 },
    {
      text: valentinesReady ? "Ready for Valentine's Day." : "Theirs to keep.",
      opacity: line3
    }
  ];

  const crossfade = (className: string) => (
    <div className="grid text-[var(--ink)]">
      {lines.map((line) => (
        <span
          key={line.text}
          className={`display col-start-1 row-start-1 leading-[1.05] ${className}`}
          style={{ opacity: line.opacity }}
        >
          {line.text}
        </span>
      ))}
    </div>
  );

  return (
    <div style={offsets} className="pt-[var(--bar-h)]">
      <LandingHeader solid={solidHeader || !scrub} showBar={showBar} />
      <div ref={sentinelRef} aria-hidden className="absolute top-0 h-1 w-full" />

      {scrub ? (
        <section ref={sectionRef} className="relative mt-16 bg-[var(--cream)]">
          <div
            ref={stickyRef}
            className="sticky top-[calc(var(--bar-h)+4rem)] w-full overflow-hidden bg-[var(--cream)]"
          >
            {/* the frame band, below the fixed header: 16:9 on desktop, square on mobile */}
            <div className="relative h-[min(calc(100dvh-var(--bar-h)-4rem),100vw)] w-full md:h-[min(calc(100dvh-var(--bar-h)-4rem),56.25vw)]">
              <canvas
                ref={canvasRef}
                aria-hidden="true"
                className="absolute inset-0 h-full w-full"
              />
              {/* thin ink rule at the base of the frame (desktop) */}
              <div
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 hidden h-[6px] bg-[var(--ink)] md:block"
              />
              {/* soft cream wash behind the lower-left copy (desktop) */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 hidden md:block"
                style={{
                  background:
                    "radial-gradient(ellipse 55% 50% at 0% 100%, rgba(245,241,234,0.85) 0%, rgba(245,241,234,0) 100%)"
                }}
              />

              {/* accessible heading, visually hidden while the canvas plays */}
              <h1 className="sr-only">
                One photo of your person, sculpted into a figurine with their name.
              </h1>

              {/* desktop copy + CTA inside the frame, lower-left */}
              <div className="absolute inset-x-0 bottom-[6vh] hidden px-5 sm:px-7 md:block lg:px-10">
                <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
                  <div aria-hidden="true">
                    {crossfade("max-w-[22ch] text-[clamp(1.75rem,3.4vw,3rem)]")}
                  </div>
                  <HeroCta fromCents={fromCents} />
                </div>
              </div>
            </div>

            {/* mobile copy + CTA beneath the square frame, pinned with it */}
            <div className="flex flex-col gap-5 border-t border-[var(--line)] px-5 pb-6 pt-5 md:hidden">
              <div aria-hidden="true">{crossfade("text-[1.6rem]")}</div>
              <HeroCta fromCents={fromCents} />
            </div>
          </div>
        </section>
      ) : (
        <section className="relative mt-16 overflow-hidden bg-[var(--cream)]">
          <img
            src={STATIC_FRAME}
            alt="A hand-painted chibi figurine of a smiling woman on a cream base engraved Maya"
            className="aspect-video w-full object-cover"
          />
          <div className="mx-auto flex max-w-7xl flex-col gap-6 px-5 py-10 sm:px-7 lg:px-10">
            <h1 className="display max-w-[18ch] text-[clamp(1.75rem,4.5vw,3rem)] leading-[1.05]">
              One photo of your person, sculpted into a figurine with their name.
            </h1>
            <HeroCta fromCents={fromCents} />
          </div>
        </section>
      )}
    </div>
  );
}
