import type { Metadata } from "next";
import { VocalStudio } from "@/components/vocal/VocalStudio";

export const metadata: Metadata = {
  title: "Vocal du prof — Med Art AI",
  description: "Importe l'enregistrement d'un TD, d'un cours ou d'une discussion : explication exhaustive en darija, exportable en PDF.",
};

export default function VocalPage() {
  return (
    <div className="w-full min-w-0 max-w-full overflow-x-hidden">
      <VocalStudio />
    </div>
  );
}
