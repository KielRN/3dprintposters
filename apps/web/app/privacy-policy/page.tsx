import type { Metadata } from "next";
import { LegalTextPage } from "@/components/LegalTextPage";
import { privacyPolicy } from "@/lib/legal-content";

export const metadata: Metadata = {
  title: "Privacy Policy | 3DPrintYou",
  description:
    "Privacy Policy for 3DPrintYou, a property of Texas AI Consulting, LLC.",
  alternates: {
    canonical: "/privacy-policy",
  },
};

export default function PrivacyPolicyPage() {
  return <LegalTextPage document={privacyPolicy} />;
}
