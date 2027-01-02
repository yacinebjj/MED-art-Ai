import type { QcmItem, QrocItem } from "@/lib/types";

/** One question whose day has come (GET /api/srs/due), as the student saw it in its course. */
export interface DueQuestion {
  courseSlug: string;
  /** « qcm-3 », « qroc-1 »: its number in the course. */
  qcmId: string;
  courseId: number;
  courseTitle: string;
  moduleId: number | null;
  /** One of the two. */
  qcm?: QcmItem;
  qroc?: QrocItem;
}

export interface DueQuestions {
  /** Every question due, those of `items` included. */
  total: number;
  /** The first ones, the longest overdue first. */
  items: DueQuestion[];
}
