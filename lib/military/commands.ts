import { PRESIDENT, UNITS, alertLevel, plural, type Dispatch, type MilitaryOverview, type UnitCode, type UnitRole } from "@/lib/military/units";

/**
 * The President's commands (/admin?tab=military): which words call which unit,
 * and the exact text of its answer. Plain code, no AI and nothing guessed:
 * every figure is read from the registry for that very answer, and what could
 * not be read is said to be unverified.
 */
export type Command = "salute" | "status" | "alerts" | "help" | UnitCode;

/** English, French, Arabic. Case, accents and the Arabic article do not count (see words). */
const VOCABULARY: Record<Command, string> = {
  salute: "salute, roll call, hello, morning, evening, bonjour, bonsoir, salut, تحية, السلام عليكم, مرحبا",
  status: "status, sitrep, report, situation, rapport, état, statut, الحالة, تقرير",
  "OFC-QUARTERMASTER": "quota, quotas, budget, ceiling, cost, costs, consumption, plafond, consommation, quartermaster, كوتا",
  "OFC-PAYMASTER": "pay, payment, payments, paiement, paiements, chargily, baridimob, paymaster, الدفع",
  "SLD-SUPPLY": "supply, api, key, keys, credit, credits, clé, clés, مفاتيح",
  "SLD-COPILOT": "copilot",
  "SLD-STUDIO": "studio, exam, exams, examen, examens",
  "SLD-TABLEAU": "tableau, live",
  "SLD-INTAKE": "intake, upload, uploads, scan, scans, voice, vocal, vocaux",
  "SLD-SCREEN": "screen, screens, page, pages, browser, error, errors, écran, écrans, erreur, erreurs, أخطاء",
  alerts: "alert, alerts, incident, incidents, critical, alerte, alertes, أعطال",
  help: "help, command, commands, aide, commande, commandes, أوامر",
};

/** Words that change nothing around a command. Any other word makes the message an order. */
const SMALL_WORDS =
  "a, an, the, of, for, on, me, my, all, good, please, now, today, daily, show, give, check, what, is, are, sir, mode, hq, 01, ofc, sld, unit, units, post, posts, soldiers, officers, " +
  "le, la, les, l, de, du, des, d, un, une, mon, ma, mes, moi, tous, toutes, donne, montre, quel, quelle, est, jour, soldats, unités, svp, stp, من, في, كل, اليوم";

function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f\u0640\u064b-\u065f\u0670]/g, "") // accents, Arabic vowel signs and hamzas
    .replace(/\u0629/g, "\u0647") // ة written ه
    .replace(/\u0649/g, "\u064a") // ى written ي
    .replace(/roll[\s-]+call/g, "rollcall")
    .split(/[^a-z0-9\u0621-\u064a]+/)
    .filter(Boolean)
    .map((word) => word.replace(/^\u0627\u0644(?=.{3})/, "")); // the article ال
}

const COMMANDS = new Map((Object.keys(VOCABULARY) as Command[]).flatMap((command) => words(VOCABULARY[command]).map((word) => [word, command] as const)));
const SMALL = new Set(words(SMALL_WORDS));

/** The command a message carries, or null: the message is then an order, recorded as such. */
export function commandOf(message: string): Command | null {
  const named = new Set<Command>();
  for (const word of words(message)) {
    const command = COMMANDS.get(word);
    if (command) named.add(command);
    else if (!SMALL.has(word)) return null;
  }
  // « Payments status » asks the payments post; two posts at once is no known command.
  const units = Array.from(named).filter((command) => command in UNITS);
  if (units.length > 0) return units.length === 1 ? units[0] : null;
  return (["help", "alerts", "status", "salute"] as const).find((command) => named.has(command)) ?? null;
}

export interface Answer {
  unit_role: UnitRole;
  unit_code: string;
  corps: string;
  title: string;
  body_en: string;
}

export interface Facts {
  /** public.ai_military_overview(), read for this answer. */
  overview: MilitaryOverview;
  /** Open incidents, critical first, then the latest. */
  open: Dispatch[];
  ceiling: number;
  commit: string | null;
}

const HQ = { unit_role: "command", unit_code: "HQ-01", corps: "HIGH COMMAND" } as const;
const ZONE = "Africa/Algiers";
/** Alerts written out in one answer: the longest possible one stays under the 6000 characters of the registry. */
const MAX_LISTED = 8;
const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: ZONE });
const TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: ZONE });
const moment = (iso: string) => `${DAY.format(new Date(iso))}, ${TIME.format(new Date(iso))}`;

const attention = (subject: string) => [`[MILITARY SALUTE — ${subject}]`, `${PRESIDENT}, Sir.`];
const verified = (facts: Facts) => `Verified ${moment(facts.overview.generated_at)} ${ZONE}.`;
const alertCount = (counts: { open_critical: number; open_warning: number }) => `Open alerts: ${counts.open_critical} critical, ${counts.open_warning} warning.`;
const production = (facts: Facts) => (facts.commit ? `Production commit: ${facts.commit.slice(0, 7)}.` : "Production commit: not exposed by the host.");
const closing = (open: number) => (open > 0 ? "No autonomous action taken. Respectfully awaiting command, Sir." : "Standing by for orders, Sir.");

function globalStatus({ overview }: Facts): string[] {
  const blind = overview.posts.filter((post) => post.state === "UNVERIFIED").map((post) => post.unit_code);
  return [`Global status: ${alertLevel(overview)}.`, ...(blind.length ? [`Could not be verified: ${blind.join(", ")}.`] : [])];
}

function listed(open: Dispatch[], total: number): string[] {
  const lines = open.slice(0, MAX_LISTED).map((d, index) => {
    const coordinates = [
      d.route,
      d.error_code,
      plural(d.occurrence_count, "occurrence", "occurrences"),
      d.affected_users_count == null ? null : `${plural(d.affected_users_count, "student", "students")} affected`,
      `last seen ${moment(d.last_seen_at)}`,
    ];
    return `${index + 1}. ${d.severity.toUpperCase()}, ${d.unit_code}: ${d.title}. ${coordinates.filter(Boolean).join(", ")}. ${d.status.toUpperCase()}.`;
  });
  if (total > lines.length) lines.push(`${total - lines.length} more in the feed (Incidents, status Open).`);
  return lines;
}

function rollCall(facts: Facts): string[] {
  const { posts, counts, usage } = facts.overview;
  const open = counts.open_critical + counts.open_warning;
  return [
    ...attention("ON-DEMAND ROLL CALL"),
    `Roll call of ${plural(posts.length, "unit", "units")}.`,
    ...posts.map((p) => {
      const alerts = p.open_critical + p.open_warning;
      return `- ${p.unit_code}: ${p.state}${alerts > 0 ? `, ${plural(alerts, "open alert", "open alerts")}` : ""}. ${p.activity == null ? "Activity could not be verified" : `${p.activity_label}: ${p.activity}`}.`;
    }),
    ...globalStatus(facts),
    alertCount(counts),
    usage ? `AI consumption: ${usage.today} of ${facts.ceiling} today (UTC day), ${usage.yesterday} yesterday.` : "AI consumption: could not be verified.",
    production(facts),
    verified(facts),
    closing(open),
  ];
}

function postReport(unit: UnitCode, facts: Facts): string[] {
  const { role, corps, post } = UNITS[unit];
  const seen = facts.overview.posts.find((p) => p.unit_code === unit);
  const { usage } = facts.overview;
  const open = seen ? seen.open_critical + seen.open_warning : 0;
  const activity =
    unit === "OFC-QUARTERMASTER"
      ? usage
        ? [`AI consumption today (UTC day): ${usage.today} of ${facts.ceiling}. Remaining: ${Math.max(0, facts.ceiling - usage.today)}.`, `Yesterday: ${usage.yesterday}.`]
        : ["AI consumption: could not be verified."]
      : [seen?.activity == null ? "Activity: could not be verified." : `${seen.activity_label}: ${seen.activity}.`];
  return [
    ...attention("POST REPORT"),
    `Unit ${unit} (${role.toUpperCase()} / ${corps}) reporting.`,
    `Post: ${post}.`,
    ...activity,
    `Post status: ${seen?.state ?? "UNVERIFIED"}.`,
    ...(seen ? [alertCount(seen)] : []),
    ...listed(facts.open.filter((d) => d.unit_code === unit), open),
    verified(facts),
    closing(open),
  ];
}

export function answer(command: Command, facts: Facts): Answer {
  const { counts } = facts.overview;
  const open = counts.open_critical + counts.open_warning;
  switch (command) {
    case "salute":
      return { ...HQ, title: "On-demand roll call", body_en: rollCall(facts).join("\n") };
    case "status":
      return { ...HQ, title: "Situation report", body_en: [...attention("SITREP"), ...globalStatus(facts), alertCount(counts), production(facts), verified(facts), closing(open)].join("\n") };
    case "alerts":
      return {
        ...HQ,
        title: "Open alerts",
        body_en: [
          ...attention("ALERT SUMMARY"),
          open === 0 ? "0 open anomalies." : `${plural(open, "open anomaly", "open anomalies")}: ${counts.open_critical} critical, ${counts.open_warning} warning.`,
          ...listed(facts.open, open),
          verified(facts),
          closing(open),
        ].join("\n"),
      };
    case "help":
      return {
        ...HQ,
        title: "Commands available",
        body_en: [
          ...attention("COMMANDS AVAILABLE"),
          "- Salute: roll call of all units",
          "- Status: compact situation report",
          "- Quota: AI consumption against the daily ceiling",
          "- Payments, Supply, Copilot, Studio, Tableau, Intake, Screens: report of that post",
          "- Alerts: open anomalies",
          "- Help: this list",
          "French and Arabic are understood. Any other message is recorded as your order.",
          `Issued ${moment(facts.overview.generated_at)} ${ZONE}.`,
          "Standing by for orders, Sir.",
        ].join("\n"),
      };
    default: {
      const { role, corps } = UNITS[command];
      return { unit_role: role, unit_code: command, corps, title: `Report of ${command}`, body_en: postReport(command, facts).join("\n") };
    }
  }
}

/** The answer to a free order: recorded, and nothing more. No unit carries it out. */
export function acknowledgement(recordedAt: string): Answer {
  return {
    ...HQ,
    title: "Order acknowledged",
    body_en: [
      "[ORDER ACKNOWLEDGED]",
      `[MILITARY SALUTE] ${PRESIDENT}, Sir.`,
      `Your order is recorded in the log, ${moment(recordedAt)} ${ZONE}.`,
      "Units observe and report only: none of them will change the code or the data.",
      "To hand it over, tick Add to briefing on your order, then Copy Briefing for Gemini / Claude.",
      "Standing by, Sir.",
    ].join("\n"),
  };
}
