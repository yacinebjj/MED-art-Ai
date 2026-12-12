import type { Metadata } from "next";
import { VocalPrintView } from "@/components/vocal/VocalPrintView";

export const metadata: Metadata = {
  title: "Explication du vocal — Med Art AI",
  robots: { index: false, follow: false },
};

// Outside (shell) on purpose: no sidebar/topbar on the A4 page that becomes the PDF.
export default function VocalPrintPage({ params }: { params: { id: string } }) {
  return <VocalPrintView id={params.id} />;
}
