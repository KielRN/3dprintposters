import type { Metadata } from "next";
import { LandingHero } from "@/components/LandingHero";
import { LandingSections } from "@/components/LandingSections";
import { LandingFooter } from "@/components/LandingFooter";

export const metadata: Metadata = {
  alternates: {
    canonical: "/",
  },
};

export default function Home() {
  return (
    <main className="bg-[var(--cream)] text-[var(--ink)]">
      <LandingHero />
      <LandingSections />
      <LandingFooter />
    </main>
  );
}

