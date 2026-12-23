import type { Metadata } from "next";
import { LegalTextPage } from "@/components/LegalTextPage";
import { termsAndConditions } from "@/lib/legal-content";

export const metadata: Metadata = {
  title: "Terms of Use | 3DPrintYou",
  description:
    "Terms and Conditions for 3DPrintYou, a property of Texas AI Consulting, LLC.",
  alternates: {
    canonical: "/terms-and-conditions",
  },
};

export default function TermsAndConditionsPage() {
  return <LegalTextPage document={termsAndConditions} />;
}
