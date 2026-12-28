import type { Metadata } from "next";
import { LandingHero } from "@/components/LandingHero";
import { LandingOffer } from "@/components/LandingOffer";
import { LandingSections } from "@/components/LandingSections";
import { LandingFooter } from "@/components/LandingFooter";
import { SALE, formatPrice, getPromoState } from "@/lib/promo";

// Re-render hourly so the sale title/description switch off on their own
// after the sale ends, without a redeploy.
export const revalidate = 3600;

export function generateMetadata(): Metadata {
  const promo = getPromoState(new Date());
  const title = promo.saleActive
    ? `${SALE.name}: Custom Figurines From Your Photo, From ${formatPrice(promo.fromCents)} | 3DPrintYou`
    : "3DPrintYou | Custom 3D Printed Figurines From Your Photo";
  const description = promo.saleActive
    ? `Turn one photo of your person into a figurine with their name on the base. ${SALE.name} from ${formatPrice(promo.fromCents)} with free shipping. Prices go back up after ${SALE.endsLabel}.`
    : "Turn one photo of your person into a figurine with their name on the base. See their concept free before you order. Free shipping.";
  const image = {
    url: "/og/chibi-gift.jpg",
    width: 1200,
    height: 630,
    alt: "A hand-painted chibi figurine on a cream base engraved with her name",
  };
  return {
    title,
    description,
    alternates: { canonical: "/" },
    openGraph: { title, description, url: "/", type: "website", images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image.url] },
  };
}

export default function Home() {
  return (
    <main className="bg-[var(--cream)] text-[var(--ink)]">
      <LandingHero />
      <LandingOffer />
      <LandingSections />
      <LandingFooter />
    </main>
  );
}

