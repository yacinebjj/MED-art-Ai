import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/LegalPage";

export const metadata: Metadata = {
  title: "Contact — Med Art AI",
  description: "Écrire à l'équipe MedArt AI.",
};

export default function ContactPage() {
  return <LegalPage slug="contact" />;
}
