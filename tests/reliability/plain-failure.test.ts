import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { mock, test } from "node:test";
import { plainBrowserMessage, shownError } from "@/lib/browser-error";
import { failureForStudent } from "@/lib/heartbeat-fetch";
import { plainFailure, studentErrorMessage } from "@/lib/plain-failure";

mock.method(console, "error", () => {});
mock.method(console, "warn", () => {});

test("a technical reason never reaches the student", () => {
  const raw = [
    "duplicate key value violates unique constraint \"notes_pkey\"",
    "canceling statement due to statement timeout",
    "TypeError: fetch failed",
    "Unexpected token < in JSON at position 0",
    "HTTP 502 <html><head>",
    "Could not find the function public.reserve_x in the schema cache",
    "relation \"studio_courses\" does not exist",
    "OPENROUTER_API_KEY n'est pas configurée sur le serveur.",
    "La réponse de l'IA ne contient pas de chunks exploitables.",
    "Smart Summary (1-5) incomplet : 3/5 sections complètes.",
  ];
  for (const message of raw) {
    assert.equal(studentErrorMessage(new Error(message)), "MedArt Neural Engine n'a pas pu terminer. Réessaie dans un instant.", message);
    assert.ok(!plainFailure("read", { message }).includes(message));
  }
  assert.match(studentErrorMessage({ weird: true }), /Réessaie/);
  assert.match(studentErrorMessage(new Error("bad zip"), "file"), /Ce fichier n'a pas pu être lu/);
});

test("our own sentences go through as written", () => {
  for (const message of [
    "L'extraction a pris trop de temps — le fichier est peut-être trop volumineux ou trop complexe.",
    "La carte mentale générée est trop pauvre pour être utile. Réessaie.",
    "L'IA n'a pas produit un cas clinique exploitable. Réessaie.",
    "MedArt Neural Engine met trop de temps à répondre. Réessaie dans un instant.",
    "La transcription est revenue vide — le fichier est peut-être inaudible ou silencieux.",
  ])
    assert.equal(studentErrorMessage(new Error(message)), message);
});

test("no route answers with a raw database or JSON error", () => {
  const routes = (folder: string): string[] =>
    readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? routes(join(folder, entry.name)) : entry.name === "route.ts" ? [join(folder, entry.name)] : []));
  const sent = /error: (?:`[^`]*\$\{[^}]*(?:\.message|errorMessage\()|errorMessage\(|(?:error|\w+Error)\??\.message)/;
  // Errors whose text is written for the reader, by class.
  const written = /instanceof (?:OpenRouterError|LedgerBusyError|StudioGenerationFailure|PoolError|ImportError|CurriculumLookupError|AdminActionError|AnnouncementError|BaridiError|ActivationAdminError)/;
  const offenders = routes(new URL("../../app/api", import.meta.url).pathname).flatMap((file) => {
    const lines = readFileSync(file, "utf8").split("\n");
    return lines.flatMap((line, index) => (sent.test(line) && ![line, lines[index - 1] ?? "", lines[index - 2] ?? ""].some((near) => written.test(near)) ? [`${file}:${index + 1} ${line.trim()}`] : []));
  });
  assert.deepEqual(offenders, []);
});

test("what a browser says by itself is put in plain words, and nothing else is changed", () => {
  for (const message of ["Failed to fetch", "TypeError: Load failed", "NetworkError when attempting to fetch resource.", "L'envoi du fichier a échoué : Failed to fetch"]) assert.match(plainBrowserMessage(message), /^Connexion interrompue/);
  for (const message of ["The operation was aborted.", "signal is aborted without reason", "The user aborted a request.", "signal timed out"]) assert.match(plainBrowserMessage(message), /^La réponse a mis trop de temps/);
  for (const message of ["Unexpected token '<', \"<!DOCTYPE \"... is not valid JSON", "Unexpected end of JSON input", "JSON.parse: unexpected character at line 1", "The string did not match the expected pattern.", "undefined is not an object (evaluating 'e.data')", "Cannot read properties of undefined (reading 'map')"]) assert.match(plainBrowserMessage(message), /^La réponse est arrivée incomplète/);
  for (const message of ["Trop de requêtes — réessaie dans quelques minutes.", "Examen prêt", "Your notes couldn't be loaded.", "Note enregistrée", "تم الحفظ"]) assert.equal(plainBrowserMessage(message), message);
  assert.equal(plainBrowserMessage(undefined), undefined);
  assert.equal(shownError("x", "Erreur inconnue."), "Erreur inconnue.");
  assert.equal(shownError(new Error("Ce fichier est vide."), "Erreur inconnue."), "Ce fichier est vide.");
});

test("a generation that fails keeps its trace for the console, and says one plain sentence", () => {
  const said = (diagnostic: string, data: Record<string, unknown> = {}) => failureForStudent({ ok: false, status: 0, data, retryAfterSeconds: null, diagnostic, cut: false }, "Réessaie.");
  assert.match(said("échec réseau après 3s, 0 signal(aux) reçu(s) — TypeError: Failed to fetch"), /^Connexion interrompue/);
  assert.match(said("flux interrompu après 40s, 2 signal(aux) reçu(s) — TypeError: network error"), /^Connexion interrompue/);
  assert.match(said("échec réseau après 320s, 0 signal(aux) reçu(s) — AbortError: signal is aborted without reason"), /^La réponse a mis trop de temps/);
  assert.equal(said("flux terminé sans résultat après 1s, 0 signal(aux) reçu(s)"), "Réessaie.");
  assert.equal(said("réponse immédiate HTTP 502 après 3s"), "Réessaie.");
  assert.equal(said("résultat (échec — Ce cours est trop court.) après 2s", { error: "Ce cours est trop court." }), "Ce cours est trop court.");
});

test("a caught error is never put on a student's page as it is", () => {
  const root = new URL("../../", import.meta.url).pathname;
  const sources = (folder: string): string[] =>
    readdirSync(join(root, folder), { withFileTypes: true }).flatMap((entry) => {
      const path = join(folder, entry.name);
      if (/(?:^|\/)(?:admin|groups)$/.test(path)) return [];
      return entry.isDirectory() ? sources(path) : /\.tsx?$/.test(entry.name) ? [path] : [];
    });
  const shown = /\bset\w*(?:Error|Failure|Notice)\([^;]*?\b(?:err|error|e|caught|cause|\w+Error)\.message\b[^;]*;/g;
  const trace = /\$\{outcome\.diagnostic\}/;
  const offenders = ["app/dashboard", "components", "hooks"].flatMap(sources).flatMap((path) => {
    const text = readFileSync(join(root, path), "utf8");
    const raw = (text.match(shown) ?? []).filter((statement) => !/shownError|translateAuthError|\.message === /.test(statement));
    return [...raw, ...(trace.test(text) ? ["the trace of a request"] : [])].map((found) => `${path}: ${found.replace(/\s+/g, " ").slice(0, 140)}`);
  });
  assert.deepEqual(offenders, []);
});
