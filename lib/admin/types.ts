import type { ActivityGroup } from "@/lib/activity-kinds";

/** Shapes exchanged between /api/admin/** and the /admin console. Types and plain constants only. */

export type Filiere = "medecine" | "pharmacie" | "dentaire" | "autre";
export type PayStatus = "chargily" | "code" | "baridimob" | "admin" | "expired" | "free";
export type DeviceKind = "mobile" | "desktop" | "both";

export const FILIERE_LABEL: Record<Filiere, string> = {
  medecine: "Médecine",
  pharmacie: "Pharmacie",
  dentaire: "Dentaire",
  autre: "Non renseignée",
};

export const STATUS_LABEL: Record<PayStatus, string> = {
  chargily: "Payant Chargily",
  code: "Payant Code",
  baridimob: "Payant BaridiMob",
  admin: "Offert (admin)",
  expired: "Expiré",
  free: "Gratuit",
};

export interface StudentRow {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  filiere: Filiere;
  yearId: number | null;
  yearLevel: number | null;
  yearLabel: string;
  yearShort: string;
  university: string;
  wilaya: string;
  status: PayStatus;
  plan: string;
  planLabel: string;
  periodEnd: string | null;
  /** AI launches over 30 days from the activity journal (null until the migration is applied). */
  ai30: number | null;
  generationsUsed: number;
  createdAt: string;
  lastActiveAt: string | null;
  online: boolean;
  device: DeviceKind | null;
  deviceCount: number;
  suspended: boolean;
  confirmed: boolean;
  isAdmin: boolean;
}

export interface YearOption {
  id: number;
  level: number;
  label: string;
  filiere: Filiere;
}

export interface StudentsData {
  generatedAt: string;
  rows: StudentRow[];
  years: YearOption[];
  activityLog: boolean;
}

/** Money in, by way of paying (DZD). */
export interface RevenueBy {
  card: number;
  baridimob: number;
  code: number;
}

export interface OverviewData {
  generatedAt: string;
  activityLog: boolean;
  students: { total: number; today: number; week: number; month: number };
  presence: { online: number; today: number; week: number };
  paid: { active: number; chargily: number; code: number; baridimob: number; admin: number; conversion: number; expiringSoon: number };
  /** Every way of paying together: cards, BaridiMob transfers and codes sold for cash (at their sale price). `paymentsMonth`: cards and BaridiMob. */
  revenue: { total: number; month: number; today: number; paymentsMonth: number; codesMonth: number; edahabia: number; cib: number; monthBy: RevenueBy };
  ai: {
    generationsToday: number | null;
    generationsMonth: number | null;
    /** The busiest day of the last thirty: what the daily ceiling has to be compared with. */
    generationsPeak: { day: string; count: number } | null;
    dailyCeiling: number;
    assistantToday: number | null;
    assistantMonth: number | null;
    eventsToday: number | null;
    eventsMonth: number | null;
    top: { kind: string; label: string; count: number }[];
  };
  years: { key: string; label: string; total: number; medecine: number; pharmacie: number; dentaire: number; autre: number }[];
  series: { day: string; signups: number; payments: number; revenue: number; codes: number }[];
}

export interface JournalEntry {
  at: string;
  group: ActivityGroup;
  title: string;
  detail?: string;
}

export interface BillingEntry {
  id: string;
  kind: "chargily" | "baridimob" | "code" | "refund";
  at: string;
  amount: number | null;
  status: string;
  method: string;
  planLabel: string;
  ref: string;
  expiresAt: string | null;
}

export interface StudentDetail {
  generatedAt: string;
  student: StudentRow;
  auth: { createdAt: string; lastSignInAt: string | null; confirmedAt: string | null; providers: string[]; bannedUntil: string | null };
  subscription: {
    plan: string;
    planLabel: string;
    status: string;
    periodStart: string | null;
    periodEnd: string | null;
    generationsUsed: number;
    chatUsed: number | null;
    highlightUsed: number | null;
    reference: string | null;
  } | null;
  billing: BillingEntry[];
  devices: { id: string; label: string; kind: "mobile" | "desktop"; createdAt: string; lastSeenAt: string | null }[];
  replacements30: number;
  failedCodes30: number;
  counters: { courses: number; exams: number; lab: number; events: number | null; chat: number; qcm: number | null };
  journal: JournalEntry[];
  years: YearOption[];
}

export interface PaymentEntry {
  id: string;
  kind: "chargily" | "baridimob" | "code";
  userId: string | null;
  name: string;
  email: string;
  context: string;
  amount: number | null;
  method: string;
  status: string;
  plan: string;
  planLabel: string;
  at: string;
  expiresAt: string | null;
  ref: string;
}

export interface PaymentsData {
  generatedAt: string;
  rows: PaymentEntry[];
  totals: {
    /** Cards, BaridiMob and codes together. */
    revenue: number;
    revenueMonth: number;
    revenueBy: RevenueBy;
    /** Card and BaridiMob payments confirmed. */
    paid: number;
    pending: number;
    failed: number;
    codes: number;
    codesMonth: number;
    edahabia: number;
    cib: number;
    baridimob: number;
  };
}

export interface FeedItem {
  id: string;
  at: string;
  userId: string | null;
  who: string;
  context: string;
  text: string;
  group: ActivityGroup;
}

export interface LiveData {
  generatedAt: string;
  activityLog: boolean;
  items: FeedItem[];
}

export interface RadarSharing {
  userId: string;
  name: string;
  email: string;
  context: string;
  status: PayStatus;
  score: number;
  reasons: string[];
  devices: number;
}

export interface RadarContact {
  userId: string;
  name: string;
  email: string;
  context: string;
  planLabel: string;
  periodEnd: string | null;
  days: number;
  lastActiveAt: string | null;
  message: string;
}

export interface RadarData {
  generatedAt: string;
  activityLog: boolean;
  sharing: RadarSharing[];
  renewSoon: RadarContact[];
  lapsed: RadarContact[];
  dormant: RadarContact[];
  funnel: { windowDays: number; cohort: number; imported: number; usedAi: number; paid: number };
  audit: { at: string; label: string; target: string; detail: string }[];
}

export type AnnouncementTone = "info" | "success" | "warning" | "urgent";

export interface AnnouncementView {
  id: string;
  message: string;
  tone: AnnouncementTone;
  linkUrl: string | null;
  linkLabel: string | null;
  active: boolean;
  startsAt: string;
  endsAt: string | null;
  createdAt: string;
}
