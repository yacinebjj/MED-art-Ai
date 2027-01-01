import type { AcademicYear, Specialty } from "@/types/academic";

/** A list of the sign-up and settings forms. Throws when the server could not answer: a failure is never an empty list. */
async function readList<T>(url: string, key: "specialties" | "years"): Promise<T[]> {
  const res = await fetch(url);
  const body = (await res.json()) as Partial<Record<typeof key, T[]>>;
  const list = body[key];
  if (!res.ok || !Array.isArray(list)) throw new Error(`${url}: HTTP ${res.status}`);
  return list;
}

export const fetchSpecialties = () => readList<Specialty>("/api/curriculum/specialties", "specialties");
export const fetchAcademicYears = (specialtyId: number) => readList<AcademicYear>(`/api/curriculum/years?specialtyId=${specialtyId}`, "years");
