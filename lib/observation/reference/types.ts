/**
 * Observation médicale — the clinical reference shared by every terrain: one
 * practical sheet per test or manoeuvre, and per terrain the diagnoses, the
 * syndromic groupings, the work-up and the first steps of management.
 *
 * Teaching data only, in a chunk of its own (components/observation/
 * ClinicalReference.tsx loads it when the student opens the reference): never
 * sent to the model, never part of what the server checks.
 */

export type TestGroupId =
  | "cardio"
  | "pneumo"
  | "neuro"
  | "genou"
  | "epaule"
  | "main"
  | "rachis"
  | "abdo"
  | "uro"
  | "endoc"
  | "orl"
  | "ophtalmo"
  | "obst"
  | "pediatrie"
  | "urgences";

export interface ClinicalTest {
  id: string;
  name: string;
  group: TestGroupId;
  /** When to look for it. */
  indication: string;
  /** Patient and examiner. */
  position: string;
  /** Anatomical landmarks. */
  landmarks: string;
  /** Step by step. */
  steps: readonly string[];
  /** Positive: what it shows and the conditions it points to. */
  positive: string;
  /** Negative: the normal finding. */
  negative: string;
  note?: string;
}

/** Per terrain. Lists are " · "-separated, most frequent first. */
export interface ServiceReference {
  frequent: string;
  /** The life-threatening diagnoses never to miss. */
  vital: string;
  syndromes: string;
  /** First-line work-up: biology, imaging, functional tests. */
  bilan1: string;
  /** Second-line work-up, guided by the first results. */
  bilan2: string;
  /** First steps of management. */
  cat: string;
  /** The tests that matter most in this terrain, in examination order. */
  tests: readonly string[];
  /** Whole groups of tests that belong to this terrain. */
  groups?: readonly TestGroupId[];
}

export function clinicalTest(
  id: string,
  name: string,
  group: TestGroupId,
  indication: string,
  position: string,
  landmarks: string,
  steps: readonly string[],
  positive: string,
  negative: string,
  note?: string
): ClinicalTest {
  return { id, name, group, indication, position, landmarks, steps, positive, negative, note };
}
