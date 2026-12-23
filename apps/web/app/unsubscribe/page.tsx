import type { Metadata } from "next";
import Link from "next/link";
import Script from "next/script";
import { LandingFooter } from "@/components/LandingFooter";

const liveForms = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === "app-3dprintyou";

export const metadata: Metadata = {
  title: "Unsubscribe | 3DPrintYou",
  description: "Stop receiving 3DPrintYou marketing emails.",
  alternates: { canonical: "/unsubscribe" },
  robots: { index: false, follow: true },
};

export default function UnsubscribePage() {
  return (
    <>
      <main className="legal-page">
        <header className="shell legal-header">
          <Link className="brand" href="/">
            3DPrintYou
          </Link>
          <nav className="legal-header-links" aria-label="Legal pages">
            <Link href="/privacy-policy">Privacy Policy</Link>
            <Link href="/terms-and-conditions">Terms and Conditions</Link>
          </nav>
        </header>

        <section className="legal-shell" aria-labelledby="unsubscribe-title">
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Email preferences
          </p>
          <h1 id="unsubscribe-title" className="display legal-title">
            Unsubscribe
          </h1>
          <div
            className="legal-copy"
            style={{ marginTop: "18px", marginBottom: "34px" }}
          >
            <p>
              Enter the email address you&apos;d like removed and submit the
              form. Your unsubscribe takes effect as soon as you submit.
            </p>
            <p>
              If you have an active order, we&apos;ll still send the updates you
              need about that order. Questions? Email{" "}
              <a href="mailto:support@3dprintyou.com">
                support@3dprintyou.com
              </a>
              .
            </p>
          </div>

          <div className="contact-form-panel">
            {liveForms ? (
              <iframe
                src="https://link.texasaiconsulting.com/widget/form/EYoKQV0jzJZGZHkFNqaN"
                style={{
                  width: "100%",
                  height: "739px",
                  border: "none",
                  borderRadius: "8px",
                }}
                id="inline-EYoKQV0jzJZGZHkFNqaN"
                data-layout="{'id':'INLINE'}"
                data-trigger-type="alwaysShow"
                data-trigger-value=""
                data-activation-type="alwaysActivated"
                data-activation-value=""
                data-deactivation-type="neverDeactivate"
                data-deactivation-value=""
                data-form-name="Unsubscribe"
                data-height="739"
                data-layout-iframe-id="inline-EYoKQV0jzJZGZHkFNqaN"
                data-form-id="EYoKQV0jzJZGZHkFNqaN"
                title="Unsubscribe"
              />
            ) : (
              <p>Live form disabled in development.</p>
            )}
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
