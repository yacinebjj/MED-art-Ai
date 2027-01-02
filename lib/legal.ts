const CONTACT_EMAIL = "medartsupport@gmail.com";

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
  name: "MedArt AI",
  /** Legal form and registration: registre du commerce, NIF, auto-entrepreneur card… */
  registration: { fr: "", en: "" },
  address: { fr: "Algérie", en: "Algeria" },
  /** Who answers for what is published, if it is someone else. */
  director: { fr: "Docteur en médecine et développeur web", en: "Medical doctor and web developer" },
  /** Public contact: read by someone who can't sign in. Another provider than Gmail? Name it in the privacy policy too. */
  email: CONTACT_EMAIL,
  phone: "",
  /** How a student asks for the refund of an individual plan. */
  refund: {
    fr: `Pour demander le remboursement d'un abonnement individuel, écris à ${CONTACT_EMAIL} en donnant la raison et ton numéro de RIP.`,
    en: `To ask for the refund of an individual plan, write to ${CONTACT_EMAIL} with the reason and your RIP number.`,
  },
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
