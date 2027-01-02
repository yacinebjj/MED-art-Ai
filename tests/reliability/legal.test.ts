import assert from "node:assert/strict";
import { test } from "node:test";
import { PUBLISHER } from "@/lib/legal";
import { LEGAL_TEXTS, type LegalSlug } from "@/lib/legal-texts";

/** The legal pages (lib/legal.ts, lib/legal-texts.ts): what the publisher wrote is there, in both languages. */

const page = (slug: LegalSlug, language: "fr" | "en") =>
  LEGAL_TEXTS[slug][language].sections
    .flatMap((section) => section.blocks)
    .flatMap((block) => (typeof block === "string" ? [block] : "missing" in block ? [block.value] : [...block]))
    .join("\n");

test("someone who can't sign in finds where to write, in both languages", () => {
  assert.match(PUBLISHER.email, /^[\w.+-]+@[\w-]+\.[\w.-]+$/);
  for (const slug of ["contact", "mentions-legales", "conditions"] as const) {
    for (const language of ["fr", "en"] as const) assert.ok(page(slug, language).includes(PUBLISHER.email), `${slug} ${language}`);
  }
});

test("a line written in one language is written in the other", () => {
  for (const line of [PUBLISHER.registration, PUBLISHER.address, PUBLISHER.director, PUBLISHER.refund]) assert.equal(Boolean(line.fr), Boolean(line.en));
});

test("the privacy policy names who carries the e-mails written to the team", () => {
  if (!PUBLISHER.email.endsWith("@gmail.com")) return;
  for (const language of ["fr", "en"] as const) assert.match(page("confidentialite", language), /Google \(Gmail\)/);
});
