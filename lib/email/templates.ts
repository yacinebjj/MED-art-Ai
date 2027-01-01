/**
 * Transactional email templates (French, the app's language). Table-based
 * HTML with inline styles — what email clients (Gmail, Outlook, Apple Mail)
 * actually render — plus a plain-text twin. Every dynamic value is escaped.
 * Signed "MedArt AI" only, never a person.
 */

const BRAND = "MedArt AI";
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

interface EmailParts {
  subject: string;
  preheader: string;
  heading: string;
  paragraphs: string[];
  bullets?: string[];
  note?: string;
  cta: { label: string; url: string };
  closing: string;
  footnote: string;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);
}

/** "Amina Benali" → "Amina"; empty or odd values → null (the email then greets without a name). */
export function firstNameOf(fullName: unknown): string | null {
  if (typeof fullName !== "string") return null;
  const first = fullName.trim().split(/\s+/)[0] ?? "";
  return first && first.length <= 40 ? first : null;
}

function render(parts: EmailParts): RenderedEmail {
  const paragraphs = parts.paragraphs
    .map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.65;color:#334155;">${escapeHtml(p)}</p>`)
    .join("");
  const bullets = parts.bullets?.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 10px;">${parts.bullets
        .map(
          (b) =>
            `<tr><td valign="top" style="width:22px;padding:6px 0;font-size:15px;line-height:1.6;color:#0891b2;font-weight:700;">&#10003;</td><td style="padding:6px 0;font-size:15px;line-height:1.6;color:#334155;">${escapeHtml(b)}</td></tr>`
        )
        .join("")}</table>`
    : "";
  const note = parts.note
    ? `<p style="margin:0 0 14px;font-size:13px;line-height:1.6;color:#64748b;">${escapeHtml(parts.note)}</p>`
    : "";

  const html = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(parts.subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(parts.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f1f5f9;">
<tr><td align="center" style="padding:32px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:20px;overflow:hidden;font-family:${FONT};">
<tr><td style="background-color:#0e7490;background-image:linear-gradient(135deg,#0891b2,#6d28d9);padding:26px 32px;">
<span style="font-size:20px;font-weight:800;letter-spacing:0.3px;color:#ffffff;">${BRAND}</span>
</td></tr>
<tr><td style="padding:32px 32px 8px;">
<h1 style="margin:0 0 18px;font-size:22px;line-height:1.35;font-weight:800;color:#0f172a;">${escapeHtml(parts.heading)}</h1>
${paragraphs}${bullets}${note}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 26px;"><tr>
<td style="border-radius:12px;background-color:#0891b2;">
<a href="${escapeHtml(parts.cta.url)}" target="_blank" style="display:inline-block;padding:14px 26px;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:12px;">${escapeHtml(parts.cta.label)}</a>
</td></tr></table>
<p style="margin:0 0 28px;font-size:15px;line-height:1.65;color:#334155;">${escapeHtml(parts.closing)}<br><strong style="color:#0f172a;">${BRAND}</strong></p>
</td></tr>
<tr><td style="padding:18px 32px;background-color:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.6;color:#64748b;">${escapeHtml(parts.footnote)}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  const text = [
    parts.heading,
    "",
    ...parts.paragraphs.flatMap((p) => [p, ""]),
    ...(parts.bullets?.length ? [...parts.bullets.map((b) => `• ${b}`), ""] : []),
    ...(parts.note ? [parts.note, ""] : []),
    `${parts.cta.label} : ${parts.cta.url}`,
    "",
    parts.closing,
    BRAND,
    "",
    "—",
    parts.footnote,
  ].join("\n");

  return { subject: parts.subject, html, text };
}

export function welcomeEmail({ firstName, appUrl }: { firstName: string | null; appUrl: string }): RenderedEmail {
  return render({
    subject: `Bienvenue sur ${BRAND}`,
    preheader: "Ton espace de révision intelligent est prêt.",
    heading: firstName ? `Bienvenue, ${firstName} !` : `Bienvenue sur ${BRAND} !`,
    paragraphs: [
      `Ton compte est prêt. Avec ${BRAND}, tes cours deviennent un véritable espace de révision, pensé pour les études de santé.`,
    ],
    bullets: [
      "Importe tes cours (PDF) : explications, résumés et QCM sont générés pour toi.",
      "Pose tes questions au Copilot, ton assistant d'étude disponible à tout moment.",
      "Révise avec les flashcards et des sessions de concentration Pomodoro.",
      "Planifie tes révisions et suis ta progression jusqu'au jour de l'examen.",
    ],
    cta: { label: "Accéder à mon espace", url: `${appUrl}/dashboard` },
    closing: "Bonnes révisions,",
    footnote: `Tu reçois cet e-mail parce qu'un compte ${BRAND} vient d'être créé avec cette adresse.`,
  });
}

export type PaymentKind = "individual" | "group_leader" | "pool_member";

export function paymentThankYouEmail({
  firstName,
  planLabel,
  amountLabel,
  kind,
  reference,
  appUrl,
}: {
  firstName: string | null;
  planLabel: string;
  amountLabel: string;
  kind: PaymentKind;
  reference: string;
  appUrl: string;
}): RenderedEmail {
  const next =
    kind === "pool_member"
      ? {
          line: "Ta part est bien enregistrée. L'accès s'active pour tout le groupe dès que toutes les places sont réglées.",
          cta: { label: "Suivre mon groupe", url: `${appUrl}/dashboard/billing` },
        }
      : kind === "group_leader"
        ? {
            line: "Tes places sont prêtes : invite tes camarades depuis ta page Abonnement.",
            cta: { label: "Inviter mes camarades", url: `${appUrl}/dashboard/billing` },
          }
        : {
            line: "Ton abonnement est maintenant actif : toutes les fonctionnalités de ta formule sont débloquées.",
            cta: { label: "Commencer à réviser", url: `${appUrl}/dashboard` },
          };

  return render({
    subject: `Merci pour ton paiement — ${BRAND}`,
    preheader: `Paiement de ${amountLabel} reçu pour la formule ${planLabel}.`,
    heading: firstName ? `Merci, ${firstName} !` : "Merci pour ton paiement !",
    paragraphs: [`Nous avons bien reçu ton paiement de ${amountLabel} pour la formule « ${planLabel} ».`, next.line],
    note: `Référence du paiement : ${reference}`,
    cta: next.cta,
    closing: "Merci de ta confiance,",
    footnote: "Paiement traité par Chargily Pay. Aucun renouvellement automatique : tu restes libre de choisir la suite.",
  });
}

/** Sent when the team activates a plan from a BaridiMob receipt (/admin → BaridiMob). */
export function baridimobActivatedEmail({
  firstName,
  planLabel,
  amountLabel,
  periodEnd,
  features,
  appUrl,
}: {
  firstName: string | null;
  planLabel: string;
  amountLabel: string;
  periodEnd: string | null;
  features: string[];
  appUrl: string;
}): RenderedEmail {
  const end = periodEnd ? new Date(periodEnd) : null;
  const until =
    end && !Number.isNaN(end.getTime()) ? end.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Algiers" }) : null;
  return render({
    subject: `Ton abonnement ${BRAND} est activé`,
    preheader: `L'équipe ${BRAND} a validé ton paiement BaridiMob : tu as maintenant un accès complet.`,
    heading: firstName ? `C'est activé, ${firstName} !` : "Ton abonnement est activé !",
    paragraphs: [
      `L'équipe ${BRAND} a vérifié ton paiement BaridiMob de ${amountLabel} et a activé ton abonnement « ${planLabel} ».`,
      until
        ? `Tu as désormais un accès complet à ${BRAND}, jusqu'au ${until} :`
        : `Tu as désormais un accès complet à ${BRAND} :`,
    ],
    bullets: features.slice(0, 5),
    cta: { label: "Commencer à réviser", url: `${appUrl}/dashboard` },
    closing: "Bonnes révisions,",
    footnote: "Paiement par BaridiMob vérifié par l'équipe MedArt AI. Aucun renouvellement automatique : tu restes libre de choisir la suite.",
  });
}

/** Sent when the team refuses a BaridiMob receipt (/admin → BaridiMob): why, and where to send another one. */
export function baridimobRejectedEmail({
  firstName,
  planLabel,
  amountLabel,
  reason,
  resubmitUrl,
}: {
  firstName: string | null;
  planLabel: string;
  amountLabel: string;
  reason: string | null;
  resubmitUrl: string;
}): RenderedEmail {
  return render({
    subject: `Ton reçu BaridiMob n'a pas été validé — ${BRAND}`,
    preheader: reason ? `Motif : ${reason}` : "Tu peux envoyer un nouveau reçu dès maintenant.",
    heading: firstName ? `${firstName}, ton reçu n'a pas été validé` : "Ton reçu n'a pas été validé",
    paragraphs: [
      `L'équipe ${BRAND} a vérifié ton reçu BaridiMob de ${amountLabel} pour la formule « ${planLabel} ». Il n'a pas pu être validé : ton abonnement n'est pas encore activé.`,
      ...(reason ? [`Motif : ${reason}`] : []),
      "Vérifie le RIP et le montant, puis envoie un nouveau reçu depuis ta page Abonnement.",
    ],
    cta: { label: "Envoyer un nouveau reçu", url: resubmitUrl },
    closing: "À très vite,",
    footnote: `Tu reçois cet e-mail parce qu'un reçu BaridiMob a été envoyé depuis ton compte ${BRAND}.`,
  });
}

/** 7, 3 and 1 days before a subscription ends (lib/subscription-reminders.ts). */
export function subscriptionEndingEmail({
  firstName,
  planLabel,
  daysLeft,
  until,
  appUrl,
}: {
  firstName: string | null;
  planLabel: string;
  /** Whole days left, 1 meaning less than 24 hours. */
  daysLeft: number;
  /** « 4 janvier 2027 », with the time on the last day. */
  until: string;
  appUrl: string;
}): RenderedEmail {
  const left = daysLeft <= 1 ? "moins de 24 heures" : `${daysLeft} jours`;
  return render({
    subject: daysLeft <= 1 ? `Ton abonnement ${BRAND} se termine dans moins de 24 heures` : `Ton abonnement ${BRAND} se termine dans ${left}`,
    preheader: `Il se termine le ${until}. Les jours qui te restent s'ajoutent à la nouvelle période.`,
    heading: firstName ? `${firstName}, il te reste ${left}` : `Il te reste ${left}`,
    paragraphs: [
      `Ton abonnement « ${planLabel} » se termine le ${until}.`,
      "Renouvelle-le quand tu veux avant cette date : aucun jour n'est perdu, le temps qui te reste s'ajoute à la nouvelle période.",
      "Après cette date, tes cours et tes notes restent lisibles, et les outils de ta formule s'arrêtent.",
    ],
    cta: { label: "Renouveler mon abonnement", url: `${appUrl}/dashboard/billing` },
    closing: "Bonnes révisions,",
    footnote: `Aucun renouvellement automatique : rien n'est débité sans toi. Tu reçois cet e-mail parce que ton abonnement ${BRAND} arrive à sa fin.`,
  });
}

/** A payment is being sent back and the team does not know where to yet (lib/refund-details-server.ts). */
export function refundDetailsEmail({ firstName, amountLabel, appUrl }: { firstName: string | null; amountLabel: string; appUrl: string }): RenderedEmail {
  return render({
    subject: `${amountLabel} à te rembourser : donne-nous ton RIP — ${BRAND}`,
    preheader: "Une minute sur ta page Abonnement, et nous faisons le virement.",
    heading: firstName ? `${firstName}, nous te devons ${amountLabel}` : `Nous te devons ${amountLabel}`,
    paragraphs: [
      `Un de tes paiements n'a pas servi (groupe incomplet, groupe déjà plein ou paiement en double) : ${amountLabel} te sont remboursés par virement.`,
      "Dis-nous quel compte doit recevoir l'argent : ouvre ta page Abonnement et donne le RIP (20 chiffres) et le nom de son titulaire.",
      "Tu nous l'as déjà envoyé autrement ? Alors tu n'as rien à faire.",
    ],
    cta: { label: "Donner mon RIP", url: `${appUrl}/dashboard/billing` },
    closing: "À très vite,",
    footnote: `Ne donne jamais ton code ni ton mot de passe : ${BRAND} n'en a pas besoin. Tu reçois cet e-mail parce qu'un paiement fait depuis ton compte t'est remboursé.`,
  });
}
