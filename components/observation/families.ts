import type { TerrainFamily } from "@/lib/observation/terrains";

/**
 * One colour per family of terrains, like the blocks of a periodic table.
 * Full class names (Tailwind only generates what it can read).
 */
export const FAMILY_STYLE: Record<TerrainFamily, { gradient: string; text: string; soft: string; bar: string }> = {
  medecine: {
    gradient: "from-sky-500 to-blue-600",
    text: "from-sky-600 to-blue-700 dark:from-sky-300 dark:to-blue-400",
    soft: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
    bar: "bg-sky-500",
  },
  chirurgie: {
    gradient: "from-rose-500 to-red-600",
    text: "from-rose-600 to-red-700 dark:from-rose-300 dark:to-red-400",
    soft: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
    bar: "bg-rose-500",
  },
  "mere-enfant": {
    gradient: "from-fuchsia-500 to-pink-600",
    text: "from-fuchsia-600 to-pink-700 dark:from-fuchsia-300 dark:to-pink-400",
    soft: "bg-fuchsia-500/10 text-fuchsia-700 dark:text-fuchsia-300",
    bar: "bg-fuchsia-500",
  },
  specialites: {
    gradient: "from-violet-500 to-indigo-600",
    text: "from-violet-600 to-indigo-700 dark:from-violet-300 dark:to-indigo-400",
    soft: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
    bar: "bg-violet-500",
  },
  urgences: {
    gradient: "from-amber-500 to-orange-600",
    text: "from-amber-600 to-orange-700 dark:from-amber-300 dark:to-orange-400",
    soft: "bg-amber-500/10 text-amber-800 dark:text-amber-300",
    bar: "bg-amber-500",
  },
};
