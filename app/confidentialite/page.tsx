import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/LegalPage";

export const metadata: Metadata = {
  title: "Confidentialité — Med Art AI",
  description: "Ce que MedArt AI garde sur toi, qui d'autre le traite, et comment tout supprimer.",
};

export default function PrivacyPage() {
  return <LegalPage slug="confidentialite" />;
}
