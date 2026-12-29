/**
 * Vocabulary of the activity journal (public.activity_events.kind), shared by
 * the API routes that log it (lib/activity-log.ts) and the /admin console that
 * reads it. Plain data, safe in any bundle.
 */
export type ActivityGroup = "ia" | "copilot" | "exam" | "course" | "billing" | "account" | "admin";

export interface ActivityInfo {
  label: string;
  /** Feed sentence after the student's name: « Amine K. a lancé un Résumé ». */
  verb: string;
  group: ActivityGroup;
}

const KINDS: Record<string, ActivityInfo> = {
  studio_resume: { label: "Résumé", verb: "a lancé un Résumé", group: "ia" },
  studio_qcm: { label: "QCM", verb: "a lancé un QCM", group: "ia" },
  studio_cas_clinique: { label: "Cas clinique", verb: "a lancé un Cas clinique", group: "ia" },
  explication: { label: "Explication", verb: "a lancé une Explication", group: "ia" },
  mindmap: { label: "Carte mentale", verb: "a lancé une Carte mentale", group: "ia" },
  infographic: { label: "Infographie", verb: "a lancé une Infographie", group: "ia" },
  podcast: { label: "Podcast", verb: "a lancé un Podcast", group: "ia" },
  slides: { label: "Slides", verb: "a lancé des Slides", group: "ia" },
  matrix: { label: "Matrice", verb: "a lancé une Matrice", group: "ia" },
  case_simulator: { label: "Patient virtuel", verb: "a démarré un Patient virtuel", group: "ia" },
  clinical_connections: { label: "Connexions cliniques", verb: "a lancé des Connexions cliniques", group: "ia" },
  global_summary: { label: "Synthèse du module", verb: "a lancé une Synthèse de module", group: "ia" },
  observation: { label: "Observation médicale", verb: "a lancé une Observation médicale", group: "ia" },
  tableau: { label: "Mode Tableau", verb: "a utilisé le Mode Tableau", group: "ia" },
  exam: { label: "Examen blanc", verb: "a lancé un Examen blanc", group: "exam" },
  copilot_workspace: { label: "Copilot (cours)", verb: "a posé une question au Copilot", group: "copilot" },
  copilot_dashboard: { label: "Copilot", verb: "a posé une question au Copilot", group: "copilot" },
  admin_extend: { label: "Abonnement prolongé", verb: "a reçu une prolongation d'abonnement", group: "admin" },
  admin_revoke: { label: "Abonnement révoqué", verb: "a vu son abonnement révoqué", group: "admin" },
  admin_set_year: { label: "Année d'étude modifiée", verb: "a changé d'année d'étude (admin)", group: "admin" },
  admin_suspend: { label: "Compte suspendu", verb: "a été suspendu", group: "admin" },
  admin_unsuspend: { label: "Compte réactivé", verb: "a été réactivé", group: "admin" },
  baridimob_submit: { label: "Reçu BaridiMob envoyé", verb: "a envoyé un reçu de paiement BaridiMob", group: "billing" },
  baridimob_activated: { label: "Paiement BaridiMob validé", verb: "a vu son paiement BaridiMob validé", group: "billing" },
  baridimob_rejected: { label: "Reçu BaridiMob refusé", verb: "a vu son reçu BaridiMob refusé", group: "admin" },
  support_feedback: { label: "Avis envoyé", verb: "a donné son avis", group: "admin" },
  support_issue: { label: "Problème signalé", verb: "a signalé un problème", group: "admin" },
};

/** Studio tool names as stored in user_lab_history.tool_type. */
const LAB_TOOLS: Record<string, string> = {
  resume: "Résumé",
  qcm: "QCM",
  cas_clinique: "Cas clinique",
  explication: "Explication",
  mindmap: "Carte mentale",
  infographic: "Infographie",
  audio: "Podcast",
  podcast: "Podcast",
  matrix: "Matrice",
  flashcards: "Flashcards",
  tableau_live: "Mode Tableau",
};

function humanize(kind: string): string {
  const text = kind.replace(/[_-]+/g, " ").trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "Activité";
}

export function activityInfo(kind: string): ActivityInfo {
  const known = KINDS[kind];
  if (known) return known;
  const label = humanize(kind.replace(/^studio_/, ""));
  return { label, verb: `a lancé « ${label} »`, group: kind.startsWith("admin_") ? "admin" : "ia" };
}

export function labToolLabel(tool: string | null | undefined): string {
  if (!tool) return "Outil";
  return LAB_TOOLS[tool] ?? KINDS[tool]?.label ?? humanize(tool);
}
