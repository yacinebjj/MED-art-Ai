import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/LegalPage";

export const metadata: Metadata = {
  title: "Conditions d'utilisation — Med Art AI",
  description: "Les règles d'utilisation de MedArt AI.",
};

export default function TermsPage() {
  return <LegalPage slug="conditions" />;
}
