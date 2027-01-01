/**
 * ⚠️ TO COMPLETE AND REVIEW BEFORE GOING LIVE — the identity shown on the legal
 * pages (/mentions-legales, /contact). Only the publisher knows these facts.
 *
 * A line left empty is never shown to the students. Everywhere but in
 * production it appears highlighted on the page: « À COMPLÉTER ».
 * The texts themselves are in lib/legal-texts.ts, to be read by a lawyer too.
 */
export const PUBLISHER = {
  /** The person or the company that publishes the site. */
  name: "",
  /** Legal form and registration: registre du commerce, NIF, auto-entrepreneur card… */
  registration: "",
  address: "",
  /** Who answers for what is published, if it is someone else. */
  director: "",
  /** Public contact: read by someone who can't sign in. */
  email: "",
  phone: "",
  /** What happens when a student asks for the refund of an individual plan, in French then in English. */
  refundFr: "",
  refundEn: "",
};

/**
 * Version of the terms and of the privacy policy: kept with each new account
 * (terms_version). Change it, and the dates below, whenever the texts change.
 */
export const LEGAL_VERSION = "2027-01";
export const LEGAL_DATE = { fr: "janvier 2027", en: "January 2027" };

export const LEGAL_PAGES = [
  { href: "/conditions", fr: "Conditions d'utilisation", en: "Terms of use" },
  { href: "/confidentialite", fr: "Confidentialité", en: "Privacy" },
  { href: "/mentions-legales", fr: "Mentions légales", en: "Legal notice" },
  { href: "/contact", fr: "Contact", en: "Contact" },
] as const;
