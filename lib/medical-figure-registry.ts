import { createContext } from "react";
import type { VerifiedMedicalImage } from "@/lib/medical-images";

/**
 * One reply's pictures, kept distinct (product order 2026-11-09: several
 * images for a broad question, never the same one twice). Each figure of the
 * reply registers its place in the reply and its candidates (the verified
 * picture, then its alternatives — lib/medical-images.ts); in reply order,
 * each figure gets its first candidate no earlier figure has taken. A figure
 * whose candidates are all taken shows nothing. The answer depends only on
 * the places and the candidates, never on which check came back first.
 *
 * The candidates no figure shows are the reply's gallery
 * (components/assistant/ReplyImageGallery.tsx): more verified pictures of the
 * same subjects, already found by the same checks — they cost no request.
 */
export interface FigureRegistry {
  /** `galleryOnly`: pictures for the gallery alone, never a figure's (the reply's topic pictures, components/assistant/TopicImages.tsx). */
  register(id: string, order: number, candidates: readonly VerifiedMedicalImage[], galleryOnly?: boolean): void;
  unregister(id: string): void;
  /** The picture (its src) this figure shows; null when every candidate is taken; undefined while it isn't registered. */
  chosen(id: string): string | null | undefined;
  /** The candidates no figure shows, each once — every figure's best leftover first, then their next ones. Same array while unchanged. */
  extras(): readonly VerifiedMedicalImage[];
  subscribe(listener: () => void): () => void;
}

const NO_IMAGES: readonly VerifiedMedicalImage[] = [];

function sameImages(a: readonly VerifiedMedicalImage[], b: readonly VerifiedMedicalImage[]): boolean {
  return a.length === b.length && a.every((image, index) => image.src === b[index].src);
}

export function createFigureRegistry(): FigureRegistry {
  const entries = new Map<string, { order: number; candidates: readonly VerifiedMedicalImage[]; galleryOnly: boolean }>();
  const listeners = new Set<() => void>();
  let assignment = new Map<string, string | null>();
  let leftovers: readonly VerifiedMedicalImage[] = NO_IMAGES;

  function assign() {
    const next = new Map<string, string | null>();
    const taken = new Set<string>();
    const ordered = Array.from(entries.entries()).sort(([idA, a], [idB, b]) => a.order - b.order || (idA < idB ? -1 : idA > idB ? 1 : 0));
    for (const [id, entry] of ordered) {
      if (entry.galleryOnly) continue;
      const pick = entry.candidates.find((image) => !taken.has(image.src))?.src ?? null;
      if (pick) taken.add(pick);
      next.set(id, pick);
    }
    // Round by round across the figures, so the gallery's first pictures cover every subject of the reply.
    const more: VerifiedMedicalImage[] = [];
    const longest = ordered.reduce((max, [, entry]) => Math.max(max, entry.candidates.length), 0);
    for (let round = 0; round < longest; round++) {
      for (const [, entry] of ordered) {
        const image = entry.candidates[round];
        if (image && !taken.has(image.src)) {
          taken.add(image.src);
          more.push(image);
        }
      }
    }
    assignment = next;
    if (!sameImages(more, leftovers)) leftovers = more.length > 0 ? more : NO_IMAGES;
    listeners.forEach((listener) => listener());
  }

  return {
    register(id, order, candidates, galleryOnly = false) {
      const current = entries.get(id);
      if (current && current.order === order && current.galleryOnly === galleryOnly && sameImages(current.candidates, candidates)) return;
      entries.set(id, { order, candidates, galleryOnly });
      assign();
    },
    unregister(id) {
      if (entries.delete(id)) assign();
    },
    chosen(id) {
      return assignment.has(id) ? (assignment.get(id) ?? null) : undefined;
    },
    extras() {
      return leftovers;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** The reply's registry (components/assistant/StreamedMarkdown.tsx gives one to each reply). */
export const FigureRegistryContext = createContext<FigureRegistry | null>(null);

/** Which top-level block of the reply a figure sits in: with its offset in the block, its place in the reply. */
export const FigureBlockContext = createContext(0);
