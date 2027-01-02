/**
 * SINGLE SOURCE OF TRUTH for every plan, price and usage limit in Med Art
 * AI. Read by the Chargily checkout/webhook, lib/subscription.ts (quota
 * gates), lib/billing-pools.ts (Promo / Groupe pooled purchases), the
 * subscription API and every pricing UI.
 *
 * MONETIZATION v4 (2026-10-08) — product rules:
 *  - FREE TRIAL, one-time (never renewed): 1 course with the full Studio,
 *    20 messages across MedArt Assistant + Copilot. Exams and module
 *    summaries are paid features. Then: paywall. Said to students in one
 *    sentence everywhere: TRIAL_OFFER.
 *  - THREE TIERS, three durations each (1 month, 4 months, and the 8 study
 *    months of the academic year). Prices are set per tier and duration
 *    (TIER_PRICES below), not derived from a discount formula:
 *      INDIVIDUEL (1):          800 / 1 600 / 2 900 DA
 *      GROUPE DE 5 (exactly 5): 650 / 1 300 / 2 500 DA per person
 *                               (order total 3 250 / 6 500 / 12 500 DA)
 *      GROUPE DE 10 (exactly 10): 500 / 1 000 / 1 700 DA per person
 *                               (order total 5 000 / 10 000 / 17 000 DA)
 *    Groupe de 5: one leader pays the 5 seats at once (4 invite codes), or
 *    each member pays their share and the plan starts at 5/5. Groupe de 10:
 *    each member pays their share; starts for everyone at 10/10. Gauge not
 *    full after 7 days: a refund is requested for each share, and the team
 *    sends the money by hand (SHARES_REFUNDED).
 *    The Cohorte plans (20 and 40 seats) are no longer sold; pools opened
 *    before v4 keep their own size and price until they complete or expire.
 *  - COURSES per month are set by the duration, the same for every tier
 *    (COURSES_PER_MONTH): 1 month 40; 4 months 60 (240 in all); the 8-month
 *    year 65 (520 in all). A deleted course is not given back.
 *  - PAID LIMITS (every paid plan, identical): 10 exams / month, 5 module
 *    summaries / month (any of its 3 tools: Résumé, Mots-clés, Dictionnaire),
 *    course AI chat included (premium model up to the daily allowance, then
 *    the standard model). Flashcards, To-Do and Notes: unlimited.
 *    The pricing copy gives these figures (PAID_LIMITS), never « illimité »:
 *    lib/subscription.ts enforces both caps.
 *  - Audio → Smart Notes is withdrawn until V2 (lib/feature-flags.ts): its
 *    limits stay defined for the gated code, never shown while it is off.
 *
 * Plan ids are "{tier}_{cycle}" (the "promo" tier id is the Groupe de 10 —
 * the former Cohorte's id, kept for existing subscriptions, pools and DB
 * rows). "annual" is the 8-study-month plan.
 */
import type { Language } from "@/providers/LanguageProvider";
import { AUDIO_SMART_NOTES_ENABLED } from "@/lib/feature-flags";

export type PricingTierId = "individual" | "group" | "promo";
export type BillingCycle = "monthly" | "quad" | "annual";
/** How a Groupe is paid: one leader for 5 seats, or each member their share. */
export type GroupPaymentMode = "leader" | "pooled";

export type PlanId =
  | "freemium"
  | "individual_monthly"
  | "individual_quad"
  | "individual_annual"
  | "group_monthly"
  | "group_quad"
  | "group_annual"
  | "promo_monthly"
  | "promo_quad"
  | "promo_annual";

export const GROUP_SIZE = 5;
/** Groupe de 10 seats (tier id "promo"). Pools created earlier keep their own size (15 or 40). */
export const PROMO_SIZE = 10;
/** A pooled purchase (Groupe de 10, or Groupe de 5 paid member by member) must fill within this many days. */
export const POOL_DEADLINE_DAYS = 7;
/**
 * A member about to pay holds their seat this long (so a pool never takes
 * more payments than seats). Longer than the 30 minutes a Chargily checkout
 * stays payable, so a payment still being confirmed when its checkout
 * expires keeps its seat until the confirmation lands.
 */
export const SEAT_HOLD_MINUTES = 35;
/**
 * After a member opens a checkout, the tracker shows only « Actualiser » for
 * this long: an Edahabia / CIB confirmation can take a few minutes, and a
 * second checkout opened meanwhile could be paid twice.
 */
export const PAYMENT_CONFIRM_GRACE_MINUTES = 10;
/** What a student is told about the refund delay once it has been requested (processed by the team). */
export const REFUND_DELAY_LABEL = "5 jours ouvrés";
/** What happens to the shares already paid when a group does not fill in time: requested by the app, sent by the team. */
export const SHARES_REFUNDED: Record<Language, string> = {
  fr: `Chaque part payée est remboursée : notre équipe envoie le montant sous ${REFUND_DELAY_LABEL}.`,
  en: "Every paid share is refunded: our team sends the amount within 5 business days.",
};

/** One-time free trial (never renewed). */
export const FREE_TRIAL = {
  courses: 1,
  messages: 20,
  /** Observation médicale: one written observation, to try it at the bedside (paid plans: unlimited). */
  observations: 1,
  /** Mode Tableau: MedArt Pro only — no free lesson (paid plans: PRO_DAILY_TABLEAU per day). */
  tableau: 0,
} as const;

/** The trial in the exact words used everywhere: site, pricing, checkout, legal pages. */
export const TRIAL_OFFER: Record<Language, string> = {
  fr: "1 cours gratuit avec accès complet pour tester toutes les fonctionnalités",
  en: "1 free course with full access to test all features",
};

/** Mode Tableau lessons a paid plan can start per day (same rolling 24 h window as the other daily counters). */
export const PRO_DAILY_TABLEAU = 5;

/** Courses a paid plan can create per month, set by its duration (every tier alike). */
export const COURSES_PER_MONTH: Record<BillingCycle, number> = { monthly: 40, quad: 60, annual: 65 };

/** Every paid plan's other usage limits. */
export const PAID_LIMITS = {
  examsPerMonth: 10,
  synthesesPerMonth: 5,
  premiumMessagesPerDay: 20,
  audioPerDay: 1,
  audioPerMonth: 30,
} as const;

export interface Plan {
  id: PlanId;
  label: string;
  tagline: string;
  /** Price PER PERSON for the whole cycle (Groupe / Promo are per person). */
  priceDZD: number;
  /** Seats the plan is sold for: 1, exactly 5, or exactly 10. */
  seats: number;
  durationMonths: number;
  /** Still purchasable (the tier is sold at this duration). */
  purchasable: boolean;
  /** Courses created per month (paid: COURSES_PER_MONTH for the plan's duration). The free trial uses FREE_TRIAL.courses instead. */
  coursesPerMonth: number;
  examsPerMonth: number;
  synthesesPerMonth: number;
  premiumMessagesPerDay: number;
  audioPerDay: number;
  audioPerMonth: number;
  /**
   * Fair-use ceiling on Studio generations (sections, Lab, podcast…) per
   * month — not a product limit students plan around, a safety net against
   * scripted abuse. Stored in generations_used.
   */
  courseCap: number;
  /** "Ask MedArt" / translate on a selection, per month (fair use). */
  highlightMessageCap: number;
  /** Legacy monthly chat pool — paid chat is limited per DAY now, then falls back to the free model. */
  chatMessageCap: number;
  flashcardCap: number;
  remediationCap: number;
  features: string[];
  tier?: PricingTierId;
  cycle?: BillingCycle;
  featured?: boolean;
}

/** Price per person for the whole duration, in DA (set per tier, not derived from a discount). */
const TIER_PRICES: Record<PricingTierId, Record<BillingCycle, number>> = {
  individual: { monthly: 800, quad: 1600, annual: 2900 },
  group: { monthly: 650, quad: 1300, annual: 2500 },
  promo: { monthly: 500, quad: 1000, annual: 1700 },
};

export const BILLING_CYCLES: { id: BillingCycle; months: number; label: Record<Language, string> }[] = [
  { id: "monthly", months: 1, label: { fr: "1 Mois", en: "1 Month" } },
  { id: "quad", months: 4, label: { fr: "4 Mois", en: "4 Months" } },
  { id: "annual", months: 8, label: { fr: "Année (8 mois)", en: "Year (8 months)" } },
];

const MONTHS: Record<BillingCycle, number> = { monthly: 1, quad: 4, annual: 8 };

/** Courses over a paid plan's whole duration: 4 months 60 × 4 = 240, the year 65 × 8 = 520. */
export function totalCourses(plan: Pick<Plan, "coursesPerMonth" | "durationMonths">): number {
  return plan.coursesPerMonth * plan.durationMonths;
}

/** A paid plan's courses line, « 60 cours par mois (240 au total) »; no total on the 1-month plan. */
export function coursesAllowanceLabel(plan: Pick<Plan, "coursesPerMonth" | "durationMonths">, language: Language): string {
  const perMonth = plan.coursesPerMonth;
  if (language === "fr") return plan.durationMonths > 1 ? `${perMonth} cours par mois (${totalCourses(plan)} au total)` : `${perMonth} cours par mois`;
  return plan.durationMonths > 1 ? `${perMonth} courses a month (${totalCourses(plan)} in total)` : `${perMonth} courses a month`;
}

const PAID_FEATURES = [
  `${COURSES_PER_MONTH.monthly} à ${COURSES_PER_MONTH.annual} cours par mois selon la durée, Studio complet`,
  `${PAID_LIMITS.examsPerMonth} examens de module par mois`,
  `${PAID_LIMITS.synthesesPerMonth} résumés de module par mois`,
  "Chat IA interactif avec tes cours inclus",
  // Listed again once Audio Smart Notes ships (lib/feature-flags.ts).
  ...(AUDIO_SMART_NOTES_ENABLED ? [`Audio → Smart Notes : ${PAID_LIMITS.audioPerDay}/jour (${PAID_LIMITS.audioPerMonth}/mois)`] : []),
  "Flashcards, To-Do et Notes illimités",
];

const PAID_CAPS = {
  examsPerMonth: PAID_LIMITS.examsPerMonth,
  synthesesPerMonth: PAID_LIMITS.synthesesPerMonth,
  premiumMessagesPerDay: PAID_LIMITS.premiumMessagesPerDay,
  audioPerDay: PAID_LIMITS.audioPerDay,
  audioPerMonth: PAID_LIMITS.audioPerMonth,
  courseCap: 1000,
  highlightMessageCap: 600,
  chatMessageCap: 1_000_000,
  flashcardCap: 1_000_000,
  remediationCap: 10,
};

interface TierMeta {
  id: PricingTierId;
  name: string;
  tagline: string;
  seats: number;
  cycles: BillingCycle[];
  features: string[];
  featured?: boolean;
}

const TIER_META: Record<PricingTierId, TierMeta> = {
  individual: {
    id: "individual",
    name: "Individuel",
    tagline: "Pour réviser à ton rythme",
    seats: 1,
    cycles: ["monthly", "quad", "annual"],
    features: PAID_FEATURES,
  },
  group: {
    id: "group",
    name: `Groupe de ${GROUP_SIZE}`,
    tagline: `Exactement ${GROUP_SIZE} amis, prix par personne`,
    seats: GROUP_SIZE,
    cycles: ["monthly", "quad", "annual"],
    features: [
      `Tout Individuel, pour chacun des ${GROUP_SIZE}`,
      `Chacun paie sa part, remboursée par notre équipe si le groupe n'est pas complet en ${POOL_DEADLINE_DAYS} jours`,
      `Activation dès que le groupe est complet (${GROUP_SIZE}/${GROUP_SIZE})`,
    ],
    featured: true,
  },
  promo: {
    id: "promo",
    name: `Groupe de ${PROMO_SIZE}`,
    tagline: `Exactement ${PROMO_SIZE} amis, prix par personne`,
    seats: PROMO_SIZE,
    cycles: ["monthly", "quad", "annual"],
    features: [
      "Tout Individuel, au prix le plus bas",
      `Chacun paie sa part, activation pour les ${PROMO_SIZE} dès que la jauge est pleine`,
      `Pas ${PROMO_SIZE}/${PROMO_SIZE} en ${POOL_DEADLINE_DAYS} jours ? Chaque part payée est remboursée par notre équipe`,
    ],
  },
};

function buildPlan(tier: TierMeta, cycle: BillingCycle): Plan {
  return {
    id: `${tier.id}_${cycle}` as PlanId,
    label: tier.name,
    tagline: tier.tagline,
    priceDZD: TIER_PRICES[tier.id][cycle],
    seats: tier.seats,
    durationMonths: MONTHS[cycle],
    purchasable: tier.cycles.includes(cycle),
    ...PAID_CAPS,
    coursesPerMonth: COURSES_PER_MONTH[cycle],
    features: tier.features,
    tier: tier.id,
    cycle,
    featured: tier.featured,
  };
}

export const PLANS: Record<PlanId, Plan> = {
  freemium: {
    id: "freemium",
    label: "Essai gratuit",
    tagline: "Pour découvrir Med Art AI",
    priceDZD: 0,
    seats: 1,
    durationMonths: 1,
    purchasable: false,
    coursesPerMonth: 0,
    examsPerMonth: 0,
    synthesesPerMonth: 0,
    premiumMessagesPerDay: FREE_TRIAL.messages,
    audioPerDay: 0,
    audioPerMonth: 0,
    courseCap: 60,
    highlightMessageCap: 1_000_000,
    chatMessageCap: 1_000_000,
    flashcardCap: 1_000_000,
    remediationCap: 0,
    features: [TRIAL_OFFER.fr, "Une seule fois, sans carte bancaire"],
  },
  individual_monthly: buildPlan(TIER_META.individual, "monthly"),
  individual_quad: buildPlan(TIER_META.individual, "quad"),
  individual_annual: buildPlan(TIER_META.individual, "annual"),
  group_monthly: buildPlan(TIER_META.group, "monthly"),
  group_quad: buildPlan(TIER_META.group, "quad"),
  group_annual: buildPlan(TIER_META.group, "annual"),
  promo_monthly: buildPlan(TIER_META.promo, "monthly"),
  promo_quad: buildPlan(TIER_META.promo, "quad"),
  promo_annual: buildPlan(TIER_META.promo, "annual"),
};

const TIER_ORDER: PricingTierId[] = ["individual", "group", "promo"];

/** The tiers sold at a given cycle, in a stable order. */
export function getPlansForCycle(cycle: BillingCycle): Plan[] {
  return TIER_ORDER.map((tierId) => PLANS[`${tierId}_${cycle}` as PlanId]).filter((plan) => plan.purchasable);
}

/** Total paid at once by a Groupe leader for the 5 seats. */
export function groupLeaderTotalDZD(plan: Plan): number {
  return plan.priceDZD * GROUP_SIZE;
}

/** Whole order of a pooled plan: price per person × seats (Groupe de 5, Groupe de 10). */
export function poolTotalDZD(plan: Plan): number {
  return plan.priceDZD * plan.seats;
}

/**
 * Saving of a longer duration against paying the tier's 1-month price every
 * month (e.g. Individuel 4 months: 1 600 vs 4 × 800 → 50 %), rounded to the
 * nearest percent; null for 1 month.
 */
export function computeSavingsPercent(tier: PricingTierId, cycle: BillingCycle): number | null {
  if (cycle === "monthly") return null;
  const monthlyEquivalent = TIER_PRICES[tier].monthly * MONTHS[cycle];
  const pct = Math.round((1 - TIER_PRICES[tier][cycle] / monthlyEquivalent) * 100);
  return pct > 0 ? pct : null;
}

export function formatDZD(amount: number): string {
  return `${amount.toLocaleString("fr-FR")} DA`;
}

export function isPlanId(value: string): value is PlanId {
  return value in PLANS;
}

export function isPaidPlanId(value: PlanId): boolean {
  return value !== "freemium";
}

export function isBillingCycle(value: unknown): value is BillingCycle {
  return value === "monthly" || value === "quad" || value === "annual";
}
