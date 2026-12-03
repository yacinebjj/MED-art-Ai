import type { Metadata } from "next";
import { ObservationApp } from "@/components/observation/ObservationApp";
import { findTerrain } from "@/lib/observation/terrains";

export const metadata: Metadata = {
  title: "Observation médicale — Med Art AI",
  description: "Rédige ton observation médicale de stage aux normes du CHU : choisis ton terrain, note l'anamnèse et l'examen, génère.",
};

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * A deep link (?terrain=cardiologie, or ?archive=… for a saved observation)
 * renders that view's frame straight from the server, so the page never
 * flashes the picker before switching.
 */
export default function ObservationPage({ searchParams }: { searchParams?: { terrain?: string | string[]; archive?: string | string[] } }) {
  const archive = firstParam(searchParams?.archive);
  const terrain = findTerrain(firstParam(searchParams?.terrain));
  return <ObservationApp initialTerrainId={terrain?.id ?? null} initialArchiveId={archive || null} />;
}
