import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/LegalPage";

export const metadata: Metadata = {
  title: "Mentions légales — Med Art AI",
  description: "Qui publie MedArt AI, et qui l'héberge.",
};

export default function LegalNoticePage() {
  return <LegalPage slug="mentions-legales" />;
}
