import assert from "node:assert/strict";
import test from "node:test";
import { SUPPORT_CATEGORIES, SUPPORT_REPLY_MAX, countChars, storedContext, type SupportAdminRow, type SupportContext } from "@/lib/support";
import { contextFacts, readyAnswers, supportReport, withoutContacts } from "@/lib/support-desk";
import { TABLEAU_BOARD_TRANSLATIONS } from "@/lib/translations/tableauBoard";

/** What the admin console adds to a message: the context in words, the report, the ready answers. */

const context: SupportContext = {
  page: "/dashboard/module/12?course=345",
  place: "Cardiologie › Insuffisance cardiaque",
  trail: ["/dashboard", "/dashboard/study?tab=qcm"],
  viewport: "390×664",
  screen: "390×844",
  pixelRatio: 2.75,
  theme: "dark",
  language: "en",
  opened: "installed",
  touch: true,
  online: false,
  localTime: "2026-12-29 08:51",
  timeZone: "Africa/Algiers",
  error: "TypeError: x is not a function",
  failures: [
    { path: "/api/tableau/audio", status: 504, ago: 38 },
    { path: "/api/studio/slides", status: 502, ago: 150 },
  ],
  reference: "2841726311",
  device: "iPhone · Safari",
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X)",
};

const row = (more: Partial<SupportAdminRow> = {}): SupportAdminRow => ({
  id: "a3f9c2de-4a7e-4c0e-9d55-0a5a3f6a1b2c",
  userId: "u",
  name: "Yousra Mansouri",
  email: "yousra.mansouri@example.test",
  study: "3e année Médecine",
  type: "issue",
  rating: null,
  category: "audio",
  message: "Le son se coupe.",
  status: "new",
  reply: null,
  repliedAt: null,
  resolvedAt: null,
  createdAt: "2026-12-29T07:52:00Z",
  updatedAt: "2026-12-29T07:52:00Z",
  context,
  note: "Compte à surveiller",
  screenshotUrl: null,
  ...more,
});

test("the context is put in words, what went wrong first", () => {
  const facts = contextFacts(context);
  assert.deepEqual(facts.filter(({ trouble }) => trouble).map(({ label, value }) => [label, value]), [
    ["Erreur relevée", "TypeError: x is not a function"],
    ["Appels en échec", "/api/tableau/audio → 504 (38 s avant)\n/api/studio/slides → 502 (3 min avant)"],
    ["Code de l'écran d'erreur", "2841726311"],
    ["Connexion", "hors ligne au moment d'écrire"],
  ]);
  assert.ok(facts.slice(0, 4).every(({ trouble }) => trouble));
  assert.deepEqual(facts.filter(({ main }) => main).map(({ value }) => value), ["/dashboard/module/12?course=345", "Cardiologie › Insuffisance cardiaque", "iPhone · Safari · application installée"]);
  assert.deepEqual(facts.filter(({ label }) => ["Écran", "Affichage", "Heure de l'étudiant"].includes(label)).map(({ value }) => value), ["390×664 · écran 390×844 · ×2,75", "mode sombre · en anglais", "2026-12-29 08:51 · Africa/Algiers"]);
  assert.deepEqual(contextFacts({}), []);
  assert.deepEqual(contextFacts({ online: true, screen: "390×844", viewport: "390×844" }).map(({ value }) => value), ["390×844"]);
});

test("the report says what happened, never to whom", () => {
  const report = supportReport(
    row({
      message: "Le son se coupe.\nMon adresse : amel.b+pro@mail.example.dz, mon numéro 0550 12 34 56 ou +213 550-12-34-56.\n\nType : avis, 5/5",
      context: { ...context, error: "Error: no profile for amel.b@example.test" },
      screenshotUrl: "https://db.test/signed?token=SECRET",
    })
  );
  for (const secret of ["Yousra", "Mansouri", "example.test", "example.dz", "0550", "550-12", "Compte à surveiller", "3e année", "SECRET", "a3f9c2de-4a7e"]) assert.ok(!report.includes(secret), secret);
  // What repairs a bug stays whole.
  for (const fact of ["#A3F9C2", "Type : problème (Audio / Mode Tableau)", "29 décembre 2026 à 08:52", "Heure de l'étudiant : 2026-12-29 08:51", "/api/tableau/audio → 504 (38 s avant) ; /api/studio/slides → 502", "Code de l'écran d'erreur : 2841726311", "Error: no profile for [e-mail]", "Capture d'écran : jointe"]) assert.ok(report.includes(fact), `${fact}\n${report}`);
  // Every line of the student is quoted: none can pass for a line of the report.
  const [, words] = report.split("recopié tel quel :\n");
  assert.deepEqual(words.split("\n"), ["> Le son se coupe.", "> Mon adresse : [e-mail], mon numéro [numéro] ou [numéro].", "> ", "> Type : avis, 5/5"]);

  const opinion = supportReport(row({ type: "feedback", category: null, rating: 2, context: { topics: ["qcm", "design"] } }));
  assert.match(opinion, /^Type : avis, 2\/5 \(QCM, Design\)$/m);
});

test("the report carries the passage a student points at, quoted like their own words", () => {
  const text = "Traitement de la crise :\nAspirine 500 mg chez l'enfant.\n\nRelu par dr.x@example.test, 0550 12 34 56.";
  const report = supportReport(row({ category: "medical", message: "L'aspirine est contre-indiquée.", context: { ...context, about: { kind: "passage", text } } }));
  assert.match(report, /^Type : problème \(Erreur médicale\)$/m);
  assert.ok(report.includes("Passage signalé (texte affiché à l'écran) :\n> Traitement de la crise :\n> Aspirine 500 mg chez l'enfant.\n> \n> Relu par [e-mail], [numéro].\n"), report);
  assert.ok(report.endsWith("recopié tel quel :\n> L'aspirine est contre-indiquée."));
  assert.ok(!supportReport(row()).includes("signalé"));
});

test("short numbers are left alone", () => {
  assert.equal(withoutContacts("J'ai eu 14 sur 20 au QCM 12, page 345."), "J'ai eu 14 sur 20 au QCM 12, page 345.");
  assert.equal(withoutContacts("RIP 00799999001234567890, carte 6280 5801 2345 6789"), "RIP [numéro], carte [numéro]");
});

test("the ready answers fit every message, in the student's language", () => {
  const cases = [...SUPPORT_CATEGORIES.map((category) => ({ type: "issue" as const, category, rating: null })), ...[1, 2, 3, 4, 5].map((rating) => ({ type: "feedback" as const, category: null, rating }))];
  for (const one of cases) {
    const answers = readyAnswers(one);
    assert.ok(answers.length >= 3 && answers.length <= 4, JSON.stringify(one));
    assert.equal(new Set(answers.map(({ label }) => label)).size, answers.length);
    for (const { fr, en } of answers) {
      assert.notEqual(fr, en);
      for (const text of [fr, en]) assert.ok(countChars(text) > 20 && countChars(text) <= SUPPORT_REPLY_MAX / 4, text);
    }
  }
  // It names the button as the board does.
  const voice = readyAnswers({ type: "issue", category: "audio", rating: null }).find(({ label }) => label === "Voix de secours")!;
  assert.ok(voice.fr.includes(TABLEAU_BOARD_TRANSLATIONS.noSound.fr) && voice.en.includes(TABLEAU_BOARD_TRANSLATIONS.noSound.en));
});

test("what an account wrote by itself in the context is read as anything else", () => {
  assert.deepEqual(
    storedContext({ page: "javascript:alert(1)", trail: "x", device: { name: "x" }, userAgent: ["x"], topics: ["qcm", "<b>x</b>"], failures: { path: "/x" }, error: "one\ntwo\u0000", admin: true }, "feedback"),
    { error: "one two", topics: ["qcm"] }
  );
  assert.deepEqual(storedContext({ device: `iPhone\n${"x".repeat(900)}`, userAgent: "y".repeat(900) }, "issue"), { device: `iPhone ${"x".repeat(113)}`, userAgent: "y".repeat(320) });
  for (const nothing of [null, undefined, "x", 3, []]) assert.deepEqual(storedContext(nothing, "issue"), {});
  assert.deepEqual(storedContext(context, "issue"), context);
  const pointed: SupportContext = { ...context, about: { kind: "answer", text: "« Dose ? »\n\n10 mg par jour." } };
  assert.deepEqual(storedContext(pointed, "issue"), pointed);
});
