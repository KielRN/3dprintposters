import { LandingFooter } from "@/components/LandingFooter";
import { LandingHero } from "@/components/LandingHero";
import { LandingOffer } from "@/components/LandingOffer";
import { LandingSections } from "@/components/LandingSections";

export default function LandingPage() {
  return (
    <main className="bg-[var(--cream)] text-[var(--ink)]">
      <LandingHero />
      <LandingOffer />
      <LandingSections />
      <LandingFooter />
    </main>
  );
}
