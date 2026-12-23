import Link from "next/link";
import type { LegalDocument } from "@/lib/legal-content";
import { LandingFooter } from "./LandingFooter";

type LegalTextPageProps = {
  document: LegalDocument;
};

export function LegalTextPage({ document }: LegalTextPageProps) {
  const blocks = document.text.trim().split(/\n{2,}/);

  return (
    <>
      <main className="legal-page">
        <header className="shell legal-header">
          <Link className="brand" href="/">
            3DPrintYou
          </Link>
          <nav className="legal-header-links" aria-label="Legal pages">
            <Link href="/start">Start</Link>
            <Link href="/privacy-policy">Privacy Policy</Link>
            <Link href="/terms-and-conditions">Terms and Conditions</Link>
          </nav>
        </header>

        <article className="legal-shell" aria-labelledby="legal-title">
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Legal
          </p>
          <h1 id="legal-title" className="display legal-title">
            {document.title}
          </h1>
          <p className="legal-effective">
            Effective Date: {document.effectiveDate}
          </p>
          <div className="legal-copy">
            {blocks.map((block, index) => (
              <p key={`${document.title}-${index}`}>{block}</p>
            ))}
          </div>
        </article>
      </main>
      <LandingFooter />
    </>
  );
}
