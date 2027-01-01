import { ticketReference, type SupportAdminRow, type SupportCategory, type SupportContext } from "@/lib/support";
import { aboutName, categoryName, topicName } from "@/lib/translations/support";

/**
 * What the admin console adds to a message of « Support & Avis »
 * (components/admin/SupportMessage.tsx): its context in words, answers ready to
 * be edited, and a report for whoever repairs the app, without the student's
 * name nor e-mail. Pure functions.
 */

// ─── context, in words ───────────────────────────────────────────────────────

export interface ContextFact {
  label: string;
  value: string;
  /** Something had gone wrong on the student's side just before. */
  trouble?: boolean;
  /** Worth reading with the message itself; the rest is for whoever repairs. */
  main?: boolean;
  /** A line of code rather than words. */
  long?: boolean;
}

const OPENED: Record<NonNullable<SupportContext["opened"]>, string> = { installed: "application installée", browser: "navigateur", in_app: "ouvert dans une autre application" };

const joined = (...parts: (string | false | undefined)[]): string => parts.filter(Boolean).join(" · ");
const agoWords = (seconds: number): string => (seconds < 60 ? `${seconds} s avant` : `${Math.round(seconds / 60)} min avant`);

/** The troubles first, then where the student was, then what they use. */
export function contextFacts(context: SupportContext): ContextFact[] {
  const { failures = [], trail = [] } = context;
  const facts: ContextFact[] = [
    { label: "Erreur relevée", value: context.error ?? "", trouble: true },
    { label: "Appels en échec", value: failures.map(({ path, status, ago }) => `${path} → ${status} (${agoWords(ago)})`).join("\n"), trouble: true },
    { label: "Code de l'écran d'erreur", value: context.reference ?? "", trouble: true },
    { label: "Connexion", value: context.online === false ? "hors ligne au moment d'écrire" : "", trouble: true },
    { label: "Page", value: context.page ?? "", main: true },
    { label: "Cours ouvert", value: context.place ?? "", main: true },
    { label: "Pages d'avant", value: trail.join("\n") },
    { label: "Appareil", value: joined(context.device, context.opened && OPENED[context.opened]), main: true },
    { label: "Écran", value: joined(context.viewport, context.screen !== context.viewport && context.screen && `écran ${context.screen}`, context.pixelRatio !== undefined && `×${String(context.pixelRatio).replace(".", ",")}`) },
    { label: "Affichage", value: joined(context.theme && (context.theme === "dark" ? "mode sombre" : "mode clair"), context.language && (context.language === "en" ? "en anglais" : "en français")) },
    { label: "Heure de l'étudiant", value: joined(context.localTime, context.timeZone) },
    { label: "Navigateur complet", value: context.userAgent ?? "", long: true },
  ];
  return facts.filter(({ value }) => value !== "");
}

// ─── report ──────────────────────────────────────────────────────────────────

/** E-mails, and numbers long enough to be a phone, a card or a RIP. */
export function withoutContacts(text: string): string {
  return text.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[e-mail]").replace(/\+?\d(?:[ .-]?\d){8,}/g, "[numéro]");
}

const quoted = (text: string): string[] => withoutContacts(text).split("\n").map((part) => `> ${part}`);

const DATE = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Algiers" });

/** One text to hand over (developer, assistant): everything needed to find the problem, nothing on who had it. */
export function supportReport(row: Pick<SupportAdminRow, "id" | "type" | "rating" | "category" | "message" | "createdAt" | "context" | "screenshotUrl">): string {
  const { topics = [], error, place, about: pointed } = row.context;
  const about = topics.map((topic) => topicName(topic, "fr")).join(", ");
  // The rest of the context has a shape of its own (lib/support.ts): only these two, and the passage below, are free text.
  const context = { ...row.context, error: error && withoutContacts(error), place: place && withoutContacts(place) };
  return [
    `MedArt AI · Support & Avis · message ${ticketReference(row.id)}`,
    row.type === "issue" ? `Type : problème (${categoryName(row.category ?? "other", "fr")})` : `Type : avis, ${row.rating ?? "?"}/5${about ? ` (${about})` : ""}`,
    `Reçu le : ${DATE.format(new Date(row.createdAt))}, heure d'Alger`,
    ...contextFacts(context).map(({ label, value }) => `${label} : ${value.replace(/\n/g, " ; ")}`),
    ...(row.screenshotUrl ? ["Capture d'écran : jointe au message, dans l'administration"] : []),
    ...(pointed ? ["", `${aboutName(pointed.kind, "fr")} (texte affiché à l'écran) :`, ...quoted(pointed.text)] : []),
    "",
    "Texte de l'étudiant, recopié tel quel :",
    ...quoted(row.message),
  ].join("\n");
}

// ─── ready answers ───────────────────────────────────────────────────────────

export interface ReadyAnswer {
  label: string;
  fr: string;
  en: string;
}

const THANKS: ReadyAnswer = {
  label: "Merci",
  fr: "Merci beaucoup pour ton avis ! On l'a bien lu, et il nous aide à améliorer MedArt AI.",
  en: "Thank you so much for your feedback! We have read it, and it helps us improve MedArt AI.",
};
const IDEA: ReadyAnswer = {
  label: "Idée notée",
  fr: "Merci pour ton idée ! Elle est bien notée pour la suite de MedArt AI.",
  en: "Thank you for your idea! It is on our list for what comes next in MedArt AI.",
};
const ADDED: ReadyAnswer = {
  label: "C'est ajouté",
  fr: "C'est fait : ce que tu demandais est maintenant dans MedArt AI. Recharge la page pour le voir.",
  en: "It's done: what you asked for is now in MedArt AI. Reload the page to see it.",
};
const FRANK: ReadyAnswer = {
  label: "En savoir plus",
  fr: "Merci pour ta franchise. Dis-nous ce qui t'a le plus gêné (le cours, l'outil, l'écran) dans un nouveau message : on veut le corriger.",
  en: "Thank you for being frank. Tell us what bothered you most (the course, the tool, the screen) in a new message: we want to fix it.",
};
const LOOKING: ReadyAnswer = {
  label: "On regarde",
  fr: "Merci pour ton signalement, il est bien arrivé. On regarde ce qui se passe et on te répond ici.",
  en: "Thank you for your report, we have it. We are looking into it and will answer you here.",
};
const FIXED: ReadyAnswer = {
  label: "C'est corrigé",
  fr: "C'est corrigé ! Recharge la page, et réécris-nous si ça recommence.",
  en: "It's fixed! Reload the page, and write to us again if it comes back.",
};
const DETAILS: ReadyAnswer = {
  label: "Besoin de détails",
  fr: "Merci ! Pour retrouver le problème, il nous manque un détail : quel cours avais-tu ouvert, et sur quoi as-tu appuyé juste avant ? Réponds-nous dans un nouveau message, avec une capture d'écran si tu peux.",
  en: "Thank you! To find the problem we need one more detail: which course did you have open, and what did you tap just before? Answer us in a new message, with a screenshot if you can.",
};
const CHECKING: ReadyAnswer = {
  label: "On vérifie",
  fr: "Merci ! Un signalement comme le tien protège tous les étudiants. On vérifie ce passage avec une source médicale et on te répond ici. En attendant, fie-toi à ton cours et à ton enseignant.",
  en: "Thank you! A report like yours protects every student. We are checking this passage against a medical source and will answer you here. Until then, rely on your course and your teacher.",
};
/** The two verdicts end on a colon: the team writes the medical part, and its source. */
const WRONG: ReadyAnswer = {
  label: "C'était faux",
  fr: "Tu avais raison, ce passage est faux : ne le retiens pas. Voici ce qu'il faut retenir, avec la source :",
  en: "You were right, this passage is wrong: do not learn it. Here is what to remember, with the source:",
};
const RIGHT: ReadyAnswer = {
  label: "Le passage est juste",
  fr: "Merci d'avoir vérifié ! On a contrôlé ce passage : il est juste. Voici pourquoi, avec la source :",
  en: "Thank you for checking! We have verified this passage: it is correct. Here is why, with the source:",
};
const BY_CATEGORY: Partial<Record<SupportCategory, ReadyAnswer>> = {
  audio: {
    label: "Voix de secours",
    fr: "Dans le Mode Tableau, appuie sur « Pas de son ? » : la voix de secours prend le relais. Vérifie aussi le volume et le mode silencieux de ton appareil. Si ça ne suffit pas, réécris-nous.",
    en: "In Whiteboard mode, tap “No sound?”: the backup voice takes over. Check your device's volume and silent mode too. If that is not enough, write to us again.",
  },
  account: {
    label: "Se reconnecter",
    fr: "Déconnecte-toi, puis reconnecte-toi avec la même adresse. Si ça bloque encore, dis-nous exactement ce que l'écran affiche.",
    en: "Sign out, then sign in again with the same address. If it still blocks, tell us exactly what the screen says.",
  },
  billing: {
    label: "Paiement en cours de contrôle",
    fr: "On contrôle ton paiement et on te répond ici. Si tu as payé par BaridiMob, envoie ton reçu depuis la page « Abonnement » : il arrive directement chez nous.",
    en: "We are checking your payment and will answer you here. If you paid with BaridiMob, send your receipt from the “Subscription” page: it comes straight to us.",
  },
};

/** The answers that fit a message, the most likely first. The admin edits them before sending. */
export function readyAnswers({ type, category, rating }: Pick<SupportAdminRow, "type" | "category" | "rating">): ReadyAnswer[] {
  if (type === "feedback") return (rating ?? 5) <= 2 ? [FRANK, THANKS, ADDED] : [THANKS, IDEA, ADDED];
  if (category === "medical") return [CHECKING, WRONG, RIGHT, DETAILS];
  const own = category ? BY_CATEGORY[category] : undefined;
  return own ? [LOOKING, own, FIXED, DETAILS] : [LOOKING, FIXED, DETAILS];
}
