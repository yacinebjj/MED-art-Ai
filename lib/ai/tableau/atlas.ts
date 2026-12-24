/**
 * Mode Tableau — the Atlas Zoom plates a lesson can put on the board: realistic plates with their legends in
 * French, drawn for MedArt. The model picks an id from atlasCatalogue(); the server turns it into the plate's
 * address, size and named structures (atlasPlate), so the board never shows a plate the model made up.
 *
 * Server-only (the list is 50 KB): ./atlas-plates.json, written from the atlas pages by scripts/tableau-plates.mjs,
 * which leaves out every plate one of whose printed legends the atlas itself corrects. A plate's file keeps its own
 * access rule (lib/atlas-access.ts): the browser asks for the Atlas pass before it shows one.
 */
import data from "./atlas-plates.json";
import type { TableauPicturePin } from "./types";

type StoredPlate = { v: string; w: number; h: number; title: string; pins: [number, number, string][] };
const ATLASES = data as unknown as Record<string, { name: string; plates: Record<string, StoredPlate> }>;

export type AtlasPlate = { src: string; w: number; h: number; title: string; pins: TableauPicturePin[] };

/** The plate of an id such as « coeur/p1 », or null when there is none. */
export function atlasPlate(id: unknown): (AtlasPlate & { id: string }) | null {
  if (typeof id !== "string") return null;
  const [slug, name, ...rest] = id.trim().toLowerCase().replace(/\.webp$/, "").split("/");
  if (!slug || !name || rest.length > 0 || !Object.prototype.hasOwnProperty.call(ATLASES, slug)) return null;
  const { plates } = ATLASES[slug];
  if (!Object.prototype.hasOwnProperty.call(plates, name)) return null;
  const plate = plates[name];
  return {
    id: `${slug}/${name}`,
    src: `/atlas-zoom/${slug}/${name}.webp?v=${plate.v}`,
    w: plate.w,
    h: plate.h,
    title: plate.title,
    pins: plate.pins.map(([x, y, t]) => ({ x, y, t })),
  };
}

/** Every plate, one line per atlas: what the prompt lets the model choose from. */
export function atlasCatalogue(): string {
  return Object.entries(ATLASES)
    .map(([slug, atlas]) => `- ${atlas.name} : ${Object.entries(atlas.plates).map(([name, plate]) => `${slug}/${name} ${plate.title}`).join(" ; ")}`)
    .join("\n");
}
