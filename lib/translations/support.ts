import type { Language } from "@/providers/LanguageProvider";
import type { SupportAbout, SupportCategory, SupportRefusal, SupportStatus, SupportTopic } from "@/lib/support";

/**
 * Words of « Support & Avis » (components/support). Placeholders in braces
 * ({n}, {ref}…) are filled by the caller. The admin console, French only, takes
 * the names of the categories, topics and states from here too.
 */
export const SUPPORT_TRANSLATIONS = {
  entry: { fr: "Support & Avis", en: "Support & Feedback" },
  subtitle: { fr: "Écris à l'équipe", en: "Write to the team" },
  tabFeedback: { fr: "Avis & Suggestions", en: "Feedback & Ideas" },
  tabIssue: { fr: "Signaler un problème", en: "Report a problem" },
  close: { fr: "Fermer", en: "Close" },
  back: { fr: "Retour", en: "Back" },
  optional: { fr: "facultatif", en: "optional" },

  // ---- Avis & Suggestions
  ratingQuestion: { fr: "MedArt AI, tu en penses quoi ?", en: "What do you think of MedArt AI?" },
  ratingHint: { fr: "Choisis une note", en: "Pick a rating" },
  ratingOf: { fr: "{n} sur 5", en: "{n} out of 5" },
  rating_1: { fr: "Décevant", en: "Disappointing" },
  rating_2: { fr: "À améliorer", en: "Needs work" },
  rating_3: { fr: "Correct", en: "It's okay" },
  rating_4: { fr: "Très bien", en: "Really good" },
  rating_5: { fr: "J'adore !", en: "I love it!" },
  topicsQuestion: { fr: "Ça concerne quoi ?", en: "What is it about?" },
  topic_copilot: { fr: "Copilot", en: "Copilot" },
  topic_explication: { fr: "Explications", en: "Explanations" },
  topic_resume: { fr: "Résumés", en: "Summaries" },
  topic_qcm: { fr: "QCM", en: "MCQs" },
  topic_cases: { fr: "Cas cliniques", en: "Clinical cases" },
  topic_tableau: { fr: "Mode Tableau", en: "Whiteboard mode" },
  topic_slides: { fr: "Slides", en: "Slides" },
  topic_flashcards: { fr: "Flashcards", en: "Flashcards" },
  topic_exams: { fr: "Examens blancs", en: "Mock exams" },
  topic_design: { fr: "Design", en: "Design" },
  topic_speed: { fr: "Rapidité", en: "Speed" },
  topic_price: { fr: "Tarifs", en: "Pricing" },
  feedbackLabel: { fr: "Dis-nous tout", en: "Tell us everything" },
  feedbackPlaceholder: { fr: "Ce qui te plaît, ce qui te gêne, ce que tu aimerais qu'on ajoute…", en: "What you like, what bothers you, what you would like us to add…" },
  feedbackPlaceholder_low: { fr: "Qu'est-ce qui t'a déçu ? Dis-le franchement : on lit tout, et on corrige.", en: "What let you down? Be frank: we read everything, and we fix it." },
  feedbackPlaceholder_mid: { fr: "Qu'est-ce qu'il manque pour que ce soit vraiment bien ?", en: "What is missing for it to be really good?" },
  feedbackPlaceholder_high: { fr: "Qu'est-ce qui t'aide le plus ? Et qu'est-ce que tu aimerais qu'on ajoute ?", en: "What helps you most? And what would you like us to add?" },
  starter_like: { fr: "Ce qui me plaît", en: "What I like" },
  starter_dislike: { fr: "Ce qui me gêne", en: "What bothers me" },
  starter_wish: { fr: "J'aimerais qu'on ajoute", en: "I'd like you to add" },
  sendFeedback: { fr: "Envoyer mon avis", en: "Send my feedback" },

  // ---- Signaler un problème
  categoryQuestion: { fr: "Où est le problème ?", en: "Where is the problem?" },
  categoryChange: { fr: "Changer", en: "Change" },
  category_medical: { fr: "Erreur médicale", en: "Medical error" },
  category_bug: { fr: "Bug technique", en: "Technical bug" },
  category_generation: { fr: "Génération IA / Cours", en: "AI generation / Course" },
  category_audio: { fr: "Audio / Mode Tableau", en: "Audio / Whiteboard mode" },
  category_account: { fr: "Compte / Accès", en: "Account / Access" },
  category_billing: { fr: "Paiement", en: "Payment" },
  category_other: { fr: "Autre", en: "Other" },
  issueLabel: { fr: "Raconte-nous ce qui se passe", en: "Tell us what happens" },
  issueLabel_medical: { fr: "Qu'est-ce qui te semble faux ?", en: "What looks wrong to you?" },
  issuePlaceholder: { fr: "Qu'est-ce que tu faisais, et qu'est-ce qui s'est passé ?", en: "What were you doing, and what happened?" },
  issuePlaceholder_medical: { fr: "Et si tu la connais : la bonne réponse, avec ta source (cours, livre, enseignant).", en: "And if you know it: the right answer, with your source (course, book, teacher)." },
  issuePlaceholder_generation: { fr: "Quel cours, quel outil (résumé, QCM, explication…), et qu'est-ce qui ne va pas dans le résultat ?", en: "Which course, which tool (summary, MCQs, explanation…), and what is wrong with the result?" },
  issuePlaceholder_audio: { fr: "Pas de son, voix coupée, mauvaise langue… À quel moment ?", en: "No sound, voice cut off, wrong language… When does it happen?" },
  issuePlaceholder_account: { fr: "Connexion, appareils, e-mail, profil… Qu'est-ce qui te bloque ?", en: "Sign-in, devices, e-mail, profile… What is blocking you?" },
  issuePlaceholder_billing: { fr: "Carte, BaridiMob ou code d'activation ? Donne-nous la date et le montant.", en: "Card, BaridiMob or activation code? Give us the date and the amount." },
  tip_medical: { fr: "Dans un cours, sélectionne la phrase fausse puis touche « Signaler une erreur » : elle se joint toute seule.", en: "In a course, select the wrong sentence then tap “Report an error”: it is attached by itself." },
  tip_audio: { fr: "Dans le Mode Tableau, le bouton « Pas de son ? » lance la voix de secours.", en: "In Whiteboard mode, the “No sound?” button starts the backup voice." },
  tip_billing: { fr: "N'écris jamais ton code secret ni ton numéro de carte, même ici.", en: "Never write your PIN or your card number, not even here." },
  sendIssue: { fr: "Envoyer le signalement", en: "Send the report" },

  // ---- Erreur médicale : ce que le signalement montre
  starter_wrong: { fr: "Réponse fausse", en: "Wrong answer" },
  starter_dose: { fr: "Dose ou chiffre faux", en: "Wrong dose or figure" },
  starter_outdated: { fr: "Plus à jour", en: "Out of date" },
  starter_contradicts: { fr: "Mon cours dit autre chose", en: "My course says otherwise" },
  about_passage: { fr: "Passage signalé", en: "Passage reported" },
  about_question: { fr: "Question signalée", en: "Question reported" },
  about_answer: { fr: "Réponse du Copilot signalée", en: "Copilot answer reported" },
  about_case: { fr: "Cas clinique signalé", en: "Clinical case reported" },
  aboutPlace: { fr: "Leçon signalée", en: "Lesson reported" },
  aboutRemove: { fr: "Retirer du signalement", en: "Take out of the report" },

  // ---- Capture d'écran
  shotAdd: { fr: "Ajouter une capture d'écran", en: "Add a screenshot" },
  shotHint: { fr: "Facultatif, mais ça aide beaucoup", en: "Optional, but it helps a lot" },
  shotHintDesktop: { fr: "Facultatif : choisis, colle ou dépose une image", en: "Optional: pick, paste or drop an image" },
  shotPreparing: { fr: "Préparation de l'image…", en: "Preparing the image…" },
  shotReady: { fr: "Capture jointe", en: "Screenshot attached" },
  shotChange: { fr: "Choisir une autre image", en: "Pick another image" },
  shotRemove: { fr: "Retirer la capture", en: "Remove the screenshot" },
  shotDrop: { fr: "Dépose ta capture ici", en: "Drop your screenshot here" },

  // ---- Contexte technique
  contextLine: { fr: "Page et appareil joints à ton message", en: "Page and device attached to your message" },
  contextShow: { fr: "Voir", en: "See" },
  contextHide: { fr: "Masquer", en: "Hide" },
  contextPromise: { fr: "Jamais ton mot de passe, ni le contenu de tes cours.", en: "Never your password, nor what is in your courses." },
  /** When a passage is attached: it is shown above, and nothing else of the course leaves. */
  contextPromiseAbout: { fr: "Jamais ton mot de passe, ni le reste de tes cours.", en: "Never your password, nor the rest of your courses." },
  context_page: { fr: "Page", en: "Page" },
  context_place: { fr: "Cours", en: "Course" },
  context_trail: { fr: "Pages d'avant", en: "Pages before" },
  context_device: { fr: "Appareil", en: "Device" },
  context_screen: { fr: "Écran", en: "Screen" },
  context_time: { fr: "Heure", en: "Time" },
  context_error: { fr: "Erreur relevée", en: "Error noted" },
  context_failures: { fr: "Appels en échec", en: "Failed calls" },
  context_reference: { fr: "Référence", en: "Reference" },
  deviceBrowser: { fr: "modèle et navigateur", en: "model and browser" },
  deviceApp: { fr: "modèle, application installée", en: "model, installed app" },
  screenLight: { fr: "mode clair", en: "light mode" },
  screenDark: { fr: "mode sombre", en: "dark mode" },

  // ---- Envoi
  sending: { fr: "Envoi…", en: "Sending…" },
  missingChars: { fr: "Encore {n}", en: "{n} to go" },
  refused_rating: { fr: "Choisis d'abord une note.", en: "Pick a rating first." },
  refused_category: { fr: "Choisis d'abord où est le problème.", en: "First pick where the problem is." },
  refused_message_short: { fr: "Écris-nous au moins 10 caractères.", en: "Write at least 10 characters." },
  refused_message_long: { fr: "Ton message dépasse 2 000 caractères.", en: "Your message is over 2,000 characters." },
  refused_image_format: { fr: "Ce fichier ne s'ouvre pas comme une image. Essaie en PNG ou en JPEG.", en: "This file does not open as an image. Try a PNG or a JPEG." },
  refused_image_size: { fr: "Cette image est trop lourde. Essaie une simple capture d'écran.", en: "This image is too large. Try a plain screenshot." },
  refused_limited: { fr: "Tu nous as déjà beaucoup écrit. Réessaie dans {time} : ton texte est gardé.", en: "You have written to us a lot already. Try again in {time}: your text is kept." },
  refused_auth: { fr: "Ta session a expiré. Reconnecte-toi : ton texte est gardé.", en: "Your session has expired. Sign in again: your text is kept." },
  refused_missing: { fr: "Le support ouvre dans un instant. Ton texte est gardé.", en: "Support opens shortly. Your text is kept." },
  refused_offline: { fr: "Tu es hors connexion. Ton texte est gardé : réessaie quand le réseau revient.", en: "You are offline. Your text is kept: try again when the network is back." },
  refused_network: { fr: "Le réseau n'a pas répondu. Ton texte est gardé : réessaie.", en: "The network did not answer. Your text is kept: try again." },
  refused_server: { fr: "L'envoi n'a pas marché. Ton texte est gardé : réessaie.", en: "Sending did not work. Your text is kept: try again." },
  minutes: { fr: "{n} min", en: "{n} min" },
  hours: { fr: "{n} h", en: "{n} h" },

  // ---- Envoyé
  sentFeedback: { fr: "Merci pour ton avis !", en: "Thank you for your feedback!" },
  sentFeedbackBody: { fr: "Il est bien arrivé. C'est avec tes idées que MedArt AI avance.", en: "It has arrived. Your ideas are what moves MedArt AI forward." },
  sentIssue: { fr: "C'est bien reçu !", en: "We've got it!" },
  sentIssueBody: { fr: "Ton signalement est chez l'équipe. Suis son avancement et lis la réponse dans « Mes messages ».", en: "Your report is with the team. Follow it and read the answer in “My messages”." },
  sentNoShot: { fr: "Ton message est arrivé, mais pas la capture d'écran.", en: "Your message arrived, but not the screenshot." },
  sentReference: { fr: "Référence", en: "Reference" },
  sentFollow: { fr: "Suivre mon message", en: "Follow my message" },

  // ---- Mes messages
  mine: { fr: "Mes messages", en: "My messages" },
  /** On the button of the header, next to the title of the window. */
  mineButton: { fr: "Mes messages", en: "Messages" },
  mineSubtitle: { fr: "Leur suivi et les réponses de l'équipe", en: "Their progress and the team's answers" },
  mineNew: { fr: "Du nouveau", en: "New" },
  mineEmpty: { fr: "Rien d'envoyé pour l'instant", en: "Nothing sent yet" },
  mineEmptyBody: { fr: "Tes avis et tes signalements apparaîtront ici, avec les réponses de l'équipe.", en: "Your feedback and reports will show up here, with the team's answers." },
  mineFailed: { fr: "Tes messages n'ont pas pu être chargés.", en: "Your messages could not be loaded." },
  retry: { fr: "Réessayer", en: "Try again" },
  write: { fr: "Écrire à l'équipe", en: "Write to the team" },
  kindFeedback: { fr: "Avis", en: "Feedback" },
  status_new: { fr: "Nouveau", en: "New" },
  status_in_progress: { fr: "En cours", en: "In progress" },
  status_resolved: { fr: "Résolu", en: "Resolved" },
  replyTitle: { fr: "Réponse de l'équipe", en: "Answer from the team" },
  justNow: { fr: "à l'instant", en: "just now" },
  more: { fr: "Lire la suite", en: "Read more" },
  less: { fr: "Réduire", en: "Show less" },
} satisfies Record<string, Record<Language, string>>;

export type SupportKey = keyof typeof SUPPORT_TRANSLATIONS;

export function tSupport(key: SupportKey, language: Language): string {
  return SUPPORT_TRANSLATIONS[key][language];
}

export const statusName = (status: SupportStatus, language: Language): string => tSupport(`status_${status}`, language);
export const categoryName = (category: SupportCategory, language: Language): string => tSupport(`category_${category}`, language);
export const topicName = (topic: SupportTopic, language: Language): string => tSupport(`topic_${topic}`, language);
export const aboutName = (kind: SupportAbout["kind"], language: Language): string => tSupport(`about_${kind}`, language);

/** Why a message did not leave; `retryAfter` in seconds. "offline" and "network" never reached the server. */
export function refusalText(reason: SupportRefusal | "offline" | "network", language: Language, retryAfter = 60): string {
  if (reason === "limited") {
    const minutes = Math.max(1, Math.ceil(retryAfter / 60));
    const time = minutes < 60 ? tSupport("minutes", language).replace("{n}", String(minutes)) : tSupport("hours", language).replace("{n}", String(Math.ceil(minutes / 60)));
    return tSupport("refused_limited", language).replace("{time}", time);
  }
  const key = `refused_${reason}`;
  return tSupport(key in SUPPORT_TRANSLATIONS ? (key as SupportKey) : "refused_server", language);
}
