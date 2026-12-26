import type { CurriculumYearData } from "@/types/academic";

const cacheKey = (specialty: string, level: number) => `medart:curriculum:${specialty}:${level}`;

let lastRead: { key: string; raw: string; data: CurriculumYearData } | null = null;

/** The modules of a year as this device last saw them (null = never, or not readable). The program is the same for every student: nothing personal here. */
export function readCachedCurriculum(specialty: string, level: number): CurriculumYearData | null {
  try {
    const key = cacheKey(specialty, level);
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    // The same object for the same modules: nothing re-renders for a copy.
    if (lastRead?.key !== key || lastRead.raw !== raw) lastRead = { key, raw, data: JSON.parse(raw) as CurriculumYearData };
    return lastRead.data;
  } catch {
    return null;
  }
}

/** Keeps them for the next visit, and returns what to show: the very object already on screen when nothing changed, so nothing is redrawn. */
export function cacheCurriculum(specialty: string, level: number, data: CurriculumYearData): CurriculumYearData {
  const key = cacheKey(specialty, level);
  const raw = JSON.stringify(data);
  if (lastRead?.key === key && lastRead.raw === raw) return lastRead.data;
  lastRead = { key, raw, data };
  try {
    localStorage.setItem(key, raw);
  } catch {
    // Storage full / blocked: the cache is only a speed-up.
  }
  return data;
}
