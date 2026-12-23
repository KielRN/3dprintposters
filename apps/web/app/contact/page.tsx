import type { Metadata } from "next";
import Link from "next/link";
import Script from "next/script";
import { HeroClip } from "@/components/HeroClip";
import { LandingFooter } from "@/components/LandingFooter";

const liveForms = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === "app-3dprintyou";

export const metadata: Metadata = {
  title: "Contact & Questions | 3DPrintYou",
  description:
    "Questions about custom 3D printed figurines, gift timing, or orders? Reach the 3DPrintYou team or start sculpting your hero from a single photo.",
  alternates: { canonical: "/contact" },
};

const beats = [
  {
    n: "1",
    title: "Send the photo",
    body: "One picture of the hero you have in mind. That's the whole ask.",
  },
  {
    n: "2",
    title: "Approve the concept",
    body: "We forge a custom concept. Nothing gets printed until you say it's them.",
  },
  {
    n: "3",
    title: "Claim your hero",
    body: "Studio-reviewed, printed, inspected, and shipped. Roughly 6 inches of shelf presence.",
  },
];

export default function ContactPage() {
  return (
    <>
      <main className="contact-main">
        <header className="shell contact-header">
          <Link
            className="brand"
            href="/"
            style={{ textDecoration: "none", color: "var(--ink)" }}
          >
            3DPrintYou
          </Link>
          <div className="flex items-center gap-4">
            <Link href="/start" className="button-primary-compact">
              Create your hero
            </Link>
            <Link href="/" className="contact-back">
              ← Back home
            </Link>
          </div>
        </header>

        <section className="shell contact-hero">
          <HeroClip
            image="/landing/cards/chibi_fantasy_male_ruins.png"
            video="/landing/contact/recruit.mp4"
            caption="Chibi Heroic Fantasy · No. 001"
            label="A hand-painted chibi heroic-fantasy hero standing in ancient ruins, calling for reinforcements."
          />
          <div>
            <h1 className="display contact-title">
              He&apos;s recruiting his next hero.
            </h1>
            <p className="contact-lead">
              This one was forged from a single photo — a character someone
              loved, printed into something you can actually hold. Ready to make
              yours right now?{" "}
              <Link
                href="/start"
                className="font-bold text-[var(--ember)] underline underline-offset-4 hover:text-[var(--terracotta)]"
              >
                Start your hero here
              </Link>
              , or send us a question below.
            </p>
          </div>
        </section>

        <section className="shell">
          <div className="contact-beats">
            {beats.map((b) => (
              <div key={b.n} className="contact-beat">
                <span className="contact-beat-n">{b.n}</span>
                <h2>{b.title}</h2>
                <p>{b.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="shell">
          <div className="contact-form-wrap">
            <div>
              <h2
                className="display"
                style={{
                  margin: 0,
                  fontSize: "clamp(2rem, 4.4vw, 3.4rem)",
                  lineHeight: 1,
                }}
              >
                Get in touch.
              </h2>
              <p className="contact-lead" style={{ maxWidth: "34ch" }}>
                Questions about sizing, gift deadlines, or an existing order?
                Send us a note and we&apos;ll reply by email.
              </p>
            </div>

            <div className="contact-form-panel">
              {liveForms ? (
                <iframe
                  src="https://link.texasaiconsulting.com/widget/form/JtOvAiX4th5XmUBlSKPg"
                  style={{
                    width: "100%",
                    minHeight: "773px",
                    border: "none",
                    borderRadius: "8px",
                  }}
                  id="inline-JtOvAiX4th5XmUBlSKPg"
                  data-layout="{'id':'INLINE'}"
                  data-trigger-type="alwaysShow"
                  data-trigger-value=""
                  data-activation-type="alwaysActivated"
                  data-activation-value=""
                  data-deactivation-type="leadCollected"
                  data-deactivation-value=""
                  data-form-name="3DPY – Contact"
                  data-height="773"
                  data-layout-iframe-id="inline-JtOvAiX4th5XmUBlSKPg"
                  data-form-id="JtOvAiX4th5XmUBlSKPg"
                  title="3DPY – Contact"
                />
              ) : (
                <p>Live form disabled in development.</p>
              )}
              <p className="contact-privacy">
                We&apos;ll only use your details to talk with you about your
                figurine. See our{" "}
                <Link
                  href="/privacy-policy"
                  style={{
                    color: "var(--muted)",
                    textUnderlineOffset: "3px",
                  }}
                >
                  Privacy Policy
                </Link>
                .
              </p>
            </div>
          </div>
        </section>
      </main>

      <LandingFooter />
      {liveForms && (
        <Script
          src="https://link.texasaiconsulting.com/js/form_embed.js"
          strategy="afterInteractive"
        />
      )}
    </>
  );
}
