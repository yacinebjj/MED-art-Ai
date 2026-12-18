/**
 * MedArt's realistic visuals: what a medical student has to recognize on sight,
 * computed by the app from the parameters the Copilot chooses, never drawn by
 * the model itself:
 *  - "ecg": a 12-lead ECG or a rhythm strip, simulated beat by beat (ecg.ts);
 *  - "graph": a physiology or pharmacology curve from its equation (graph.ts).
 * They come in the same ```medart-schema block as the schemas
 * (lib/medart-schema.ts), told apart by their "type";
 * components/assistant/SchemaFigure.tsx shows both.
 */

import { looseJson, type DrawOptions, type Drawing } from "./kit";
import { ecgAlt, ecgEyebrow, parseEcg, renderEcg, type EcgSpec } from "./ecg";
import { graphAlt, graphEyebrow, parseGraph, renderGraph, type GraphSpec } from "./graph";

export type VisualSpec = EcgSpec | GraphSpec;

/** Only these types are visuals: any other block (a flow, a cycle, a timeline…) stays a schema. */
const ECG_TYPE = /^(?:ecg|ekg|[eé]lectrocardiogramme?|electrocardiogram)$/;
const GRAPH_TYPE = /^(?:graph|graphe|curve|courbe|plot)$/;

/** The visual a block holds, or null when it holds none (a schema then, or nothing that can be drawn). Never a throw. */
export function parseVisual(source: string): VisualSpec | null {
  try {
    const value = looseJson(source);
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    let record = value as Record<string, unknown>;
    if (!record.type && record.schema && typeof record.schema === "object" && !Array.isArray(record.schema)) record = record.schema as Record<string, unknown>;
    const type = String(record.type ?? "").trim().toLowerCase();
    if (ECG_TYPE.test(type)) return parseEcg(record);
    if (GRAPH_TYPE.test(type)) return parseGraph(record);
  } catch {
    // An unreadable block is no visual.
  }
  return null;
}

export function renderVisual(spec: VisualSpec, options: DrawOptions): Drawing {
  return spec.type === "ecg" ? renderEcg(spec, options) : renderGraph(spec, options);
}

export function visualEyebrow(spec: VisualSpec): string {
  return spec.type === "ecg" ? ecgEyebrow(spec) : graphEyebrow(spec);
}

export function visualAlt(spec: VisualSpec): string {
  return spec.type === "ecg" ? ecgAlt(spec) : graphAlt(spec);
}
