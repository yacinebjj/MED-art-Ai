/**
 * The name shown for an academic year. `curriculum_academic_years.level` is
 * the source of truth; the stored `name` is only a label, and the live table
 * carries a wrong one: Médecine's level-6 row is named "4ème année"
 * (verified on GET /api/curriculum/years?specialtyId=1, 2026-11-28), so a
 * 6th-year student saw "4ème année" twice and no "6ème année" in the year
 * pickers, and the Copilot was told the wrong year. A stored name whose
 * number contradicts its level is replaced by the level's own name; any
 * other name (consistent, or with no number at all) is kept as it is.
 * supabase/migrations/20261128_year_specialty_switch.sql fixes the row itself.
 */
export function academicYearName(level: number, storedName: string): string {
  if (!Number.isInteger(level) || level < 1) return storedName;
  const canonical = level === 1 ? "1ère année" : `${level}ème année`;
  const stated = storedName.match(/^\s*(\d+)/);
  if (!stated) return storedName.trim() ? storedName : canonical;
  return Number(stated[1]) === level ? storedName : canonical;
}
