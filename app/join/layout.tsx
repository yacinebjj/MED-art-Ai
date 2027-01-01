import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Invitation — Med Art AI",
  description: "Rejoins ton groupe et débloquez MedArt AI ensemble, à prix réduit. Groupe incomplet ? Chaque part payée est remboursée par notre équipe.",
};

export default function JoinLayout({ children }: { children: React.ReactNode }) {
  return children;
}
