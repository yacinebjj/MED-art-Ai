import { MAX_DEVICES } from "@/lib/devices";
import { LEGAL_DATE, PUBLISHER } from "@/lib/legal";
import { POOL_DEADLINE_DAYS, REFUND_DELAY_LABEL, TRIAL_OFFER } from "@/lib/pricing";
import type { Language } from "@/providers/LanguageProvider";

/**
 * The texts of the legal pages. ⚠️ A DRAFT TO REVIEW before going live: each
 * sentence says what the app does today (who receives what, what is kept). When
 * the app changes, the sentence changes with it, and LEGAL_VERSION too.
 */

/** A paragraph, a list, or a line only the publisher can write (lib/legal.ts). */
export type LegalBlock = string | readonly string[] | { missing: string; value: string };
export interface LegalText {
  title: string;
  intro: string;
  sections: { title: string; blocks: LegalBlock[] }[];
}
export type LegalSlug = "conditions" | "confidentialite" | "mentions-legales" | "contact";

const only = (label: string, value: string): LegalBlock => ({ missing: label, value: value && `${label} : ${value}` });
const onlyEn = (label: string, value: string): LegalBlock => ({ missing: label, value: value && `${label}: ${value}` });

export const LEGAL_TEXTS: Record<LegalSlug, Record<Language, LegalText>> = {
  conditions: {
    fr: {
      title: "Conditions d'utilisation",
      intro: "Ces règles s'appliquent dès que tu crées un compte sur MedArt AI.",
      sections: [
        {
          title: "Ce que fait MedArt AI",
          blocks: [
            "MedArt AI aide les étudiants en médecine, pharmacie et chirurgie dentaire à réviser. À partir des cours que tu envoies, des intelligences artificielles préparent des explications, des résumés, des QCM, des flashcards, des cas cliniques et d'autres supports d'étude.",
          ],
        },
        {
          title: "Un outil d'étude, jamais un avis médical",
          blocks: [
            "Les réponses sont écrites par une IA : elles peuvent contenir des erreurs ou oublier quelque chose. Vérifie-les avec ton cours, tes enseignants et les références officielles, surtout les doses, les seuils et les conduites à tenir.",
            "Ne t'en sers jamais pour soigner quelqu'un, poser un diagnostic ou choisir un traitement.",
            "Tu as trouvé une erreur médicale ? Signale-la depuis l'application : Support & Avis.",
          ],
        },
        {
          title: "Ton compte",
          blocks: [
            `Ton compte est personnel. Il s'ouvre sur ${MAX_DEVICES} appareils au plus. Ne le partage pas et ne le revends pas.`,
            "Donne une adresse e-mail que tu consultes : elle sert à retrouver ton accès et à t'écrire.",
          ],
        },
        {
          title: "L'essai",
          blocks: [`${TRIAL_OFFER.fr}. Une seule fois par étudiant, sans carte bancaire.`],
        },
        {
          title: "Les abonnements",
          blocks: [
            "Les formules, leurs prix en dinars et leurs limites par mois (cours, examens, résumés de module) sont affichés sur la page Tarifs. Des plafonds de sécurité s'ajoutent contre les usages automatisés.",
            "Un abonnement se paie en une fois pour toute sa durée. Il ne se renouvelle pas tout seul : aucun prélèvement n'est fait sans toi. À la fin, tes cours et tes notes restent consultables.",
          ],
        },
        {
          title: "Payer",
          blocks: [
            [
              "Carte Edahabia ou CIB, par Chargily Pay : MedArt AI ne voit jamais ton numéro de carte.",
              "Virement BaridiMob : l'équipe vérifie ton reçu, puis active ton abonnement.",
              "Code d'activation : chaque code sert une seule fois.",
            ],
          ],
        },
        {
          title: "Groupes et remboursements",
          blocks: [
            `Une formule de groupe commence quand toutes ses places sont payées. Si le groupe n'est pas complet en ${POOL_DEADLINE_DAYS} jours, une demande de remboursement est créée pour chaque place payée. L'équipe fait ensuite le virement à la main, en général sous ${REFUND_DELAY_LABEL}.`,
            "Un paiement qui n'a pas activé ton abonnement ? Écris-nous dans Support & Avis avec ta preuve de paiement : nous vérifions et nous te répondons.",
            { missing: "remboursement d'un abonnement individuel", value: PUBLISHER.refund.fr },
          ],
        },
        {
          title: "Tes cours et tes contenus",
          blocks: [
            "Tu gardes tous tes droits sur ce que tu envoies. Tu nous autorises seulement à l'enregistrer et à le faire traiter pour te rendre le service.",
            [
              "N'envoie que des documents que tu as le droit d'utiliser.",
              "N'envoie jamais de données de patients : ni nom, ni photo, ni numéro de dossier, ni rien qui permette de reconnaître quelqu'un.",
            ],
            "Ce que l'IA écrit à partir d'un cours peut servir à un autre étudiant qui envoie le même cours, sans ton nom ni ton fichier (voir Confidentialité). Ce que tu génères est pour ton usage personnel : ne le revends pas.",
          ],
        },
        {
          title: "Ce qui n'est pas permis",
          blocks: [
            [
              "Partager ou revendre un compte ou un code déjà activé.",
              "Contourner les limites ou les protections du site.",
              "Copier le site ou ses contenus en masse, avec un robot par exemple.",
              "Envoyer un contenu illégal ou blessant.",
            ],
            "En cas d'abus, l'accès peut être suspendu.",
          ],
        },
        {
          title: "Pannes et changements",
          blocks: [
            "Nous faisons tout pour que le service reste ouvert, sans pouvoir le garantir à chaque instant : il dépend d'Internet et d'autres fournisseurs. Une génération qui échoue ne t'est pas décomptée.",
            "Si ces conditions changent, la nouvelle version est publiée ici avec sa date, et annoncée dans l'application quand le changement est important.",
          ],
        },
        {
          title: "Partir",
          blocks: ["Tu peux supprimer ton compte quand tu veux : Paramètres, puis Appareils. Un abonnement en cours est alors perdu, sans remboursement."],
        },
        {
          title: "En cas de désaccord",
          blocks: ["Écris-nous d'abord : presque tout se règle ainsi. Le droit algérien s'applique."],
        },
      ],
    },
    en: {
      title: "Terms of use",
      intro: "These rules apply as soon as you create a MedArt AI account.",
      sections: [
        {
          title: "What MedArt AI does",
          blocks: [
            "MedArt AI helps medicine, pharmacy and dentistry students revise. From the courses you upload, artificial intelligence prepares explanations, summaries, MCQs, flashcards, clinical cases and other study material.",
          ],
        },
        {
          title: "A study tool, never medical advice",
          blocks: [
            "Answers are written by an AI: they can contain mistakes or leave something out. Check them against your course, your teachers and official references, above all doses, thresholds and management.",
            "Never use them to treat someone, make a diagnosis or choose a treatment.",
            "Found a medical mistake? Report it from the app: Support & Feedback.",
          ],
        },
        {
          title: "Your account",
          blocks: [
            `Your account is personal. It opens on ${MAX_DEVICES} devices at most. Don't share it or resell it.`,
            "Give an e-mail address you read: it is used to recover your access and to write to you.",
          ],
        },
        {
          title: "The trial",
          blocks: [`${TRIAL_OFFER.en}. Once per student, no card needed.`],
        },
        {
          title: "Subscriptions",
          blocks: [
            "Plans, their prices in dinars and their monthly limits (courses, exams, module summaries) are shown on the Pricing page. Safety ceilings also apply against automated use.",
            "A subscription is paid once for its whole duration. It doesn't renew by itself: nothing is charged without you. When it ends, your courses and notes can still be read.",
          ],
        },
        {
          title: "Paying",
          blocks: [
            [
              "Edahabia or CIB card, through Chargily Pay: MedArt AI never sees your card number.",
              "BaridiMob transfer: the team checks your receipt, then activates your subscription.",
              "Activation code: each code works once.",
            ],
          ],
        },
        {
          title: "Groups and refunds",
          blocks: [
            `A group plan starts when all its seats are paid. If the group isn't full within ${POOL_DEADLINE_DAYS} days, a refund request is created for each paid seat. The team then sends the transfer by hand, usually within 5 working days.`,
            "A payment that did not activate your subscription? Write to us in Support & Feedback with your proof of payment: we check it and answer you.",
            { missing: "refund of an individual plan", value: PUBLISHER.refund.en },
          ],
        },
        {
          title: "Your courses and content",
          blocks: [
            "You keep all your rights over what you upload. You only allow us to store it and have it processed to provide the service.",
            [
              "Only upload documents you are allowed to use.",
              "Never upload patient data: no name, no photo, no file number, nothing that could identify someone.",
            ],
            "What the AI writes from a course can be given to another student who uploads the same course, without your name or your file (see Privacy). What you generate is for your own use: don't resell it.",
          ],
        },
        {
          title: "What isn't allowed",
          blocks: [
            [
              "Sharing or reselling an account or a code that was already activated.",
              "Getting around the site's limits or protections.",
              "Copying the site or its content in bulk, with a robot for example.",
              "Uploading illegal or hurtful content.",
            ],
            "In case of abuse, access can be suspended.",
          ],
        },
        {
          title: "Outages and changes",
          blocks: [
            "We do everything to keep the service open, without being able to guarantee it at every moment: it depends on the Internet and on other providers. A generation that fails isn't counted.",
            "If these terms change, the new version is published here with its date, and announced in the app when the change matters.",
          ],
        },
        {
          title: "Leaving",
          blocks: ["You can delete your account whenever you want: Settings, then Devices. A current subscription is then lost, without refund."],
        },
        {
          title: "If we disagree",
          blocks: ["Write to us first: almost everything is settled that way. Algerian law applies."],
        },
      ],
    },
  },

  confidentialite: {
    fr: {
      title: "Politique de confidentialité",
      intro: "Ce que MedArt AI garde sur toi, pourquoi, qui d'autre le traite, et comment tout supprimer. Nous ne vendons pas tes données et nous n'affichons aucune publicité.",
      sections: [
        {
          title: "Ce que nous gardons",
          blocks: [
            [
              "Ton compte : adresse e-mail, nom, université, spécialité et année, photo de profil si tu en ajoutes une.",
              "Tes cours et tes fichiers, et ce que l'IA en a tiré.",
              "Ce que tu écris : notes, surlignages, flashcards, réponses aux QCM, examens, observations, plans d'étude et conversations avec le Copilot.",
              "Vocal : le texte de l'explication. Le son est effacé dès qu'il a été écouté par l'IA.",
              "Tes paiements : formule, montant et date. Pour BaridiMob : le reçu, ton nom, ton prénom et la référence. Pour un remboursement : le RIP que tu donnes et le nom de son titulaire.",
              "Ton activité : les outils que tu utilises et quand, et la liste de tes appareils. Pour un code d'activation : aussi l'adresse IP et le navigateur.",
              "Tes messages à Support & Avis, leurs captures d'écran et, quand tu signales une erreur médicale, le passage concerné. Et les e-mails que tu nous écris.",
              "Les pannes : quand une page échoue, ton appareil nous dit laquelle, le type d'erreur et le navigateur. Jamais ton cours, ni ce que tu écris, ni ton nom.",
            ],
          ],
        },
        {
          title: "Pourquoi",
          blocks: ["Pour te rendre le service, protéger ton compte et les paiements, compter les limites de ta formule, te répondre et réparer les pannes."],
        },
        {
          title: "Qui peut voir tes contenus",
          blocks: [
            "Dans l'application, tes fichiers, tes notes et tes conversations ne sont visibles que par toi. L'équipe technique peut y accéder si c'est nécessaire pour réparer une panne ou répondre à ta demande.",
            "Ce que l'IA écrit à partir d'un cours est gardé en mémoire. Si un autre étudiant envoie le même cours, ou un cours presque identique, il peut recevoir les mêmes supports. Il ne voit ni ton nom ni ton fichier.",
          ],
        },
        {
          title: "Les services qui traitent tes données avec nous",
          blocks: [
            [
              "Supabase : les comptes, la base de données et les fichiers.",
              "Vercel : l'hébergement du site.",
              "OpenRouter et les fabricants de modèles d'IA qu'il relaie : le texte de tes cours, tes documents scannés et tes questions, pour préparer tes supports.",
              "Google (Gemini) : tes questions au Copilot et les fichiers que tu y joins, ta dictée, tes enregistrements Vocal, les cours expliqués au Tableau et tes reçus BaridiMob, dont il lit le montant et la référence.",
              "Chargily Pay : tes paiements par carte.",
              "Resend : les e-mails que nous t'envoyons.",
              `Google (Gmail) : les e-mails que tu écris à ${PUBLISHER.email}.`,
              "Microsoft (Office en ligne) : quand tu affiches un fichier Word ou Excel d'origine.",
              "Google ou Apple : si tu te connectes avec leur bouton. Google Drive : si tu importes un fichier de ton Drive.",
              "Le fabricant de ton navigateur (Google, Apple, Mozilla…) : les notifications, si tu les actives.",
              "Wikimedia Commons, Open-i et Wellcome Collection : les mots-clés des images médicales recherchées.",
            ],
            "La plupart de ces services sont hors d'Algérie.",
          ],
        },
        {
          title: "Google et sa formule gratuite",
          blocks: [
            "Le Copilot, la dictée et Vocal passent d'abord par la formule gratuite de Google. D'après les conditions de Google, ce qui passe par cette formule peut servir à améliorer ses produits et être relu par des personnes, après avoir été séparé de notre compte.",
            "N'y mets donc jamais de donnée de patient, de mot de passe ni d'information intime.",
          ],
        },
        {
          title: "Combien de temps",
          blocks: [
            "Tant que ton compte existe. Quand tu le supprimes (Paramètres, puis Appareils), tes cours, tes notes, tes fichiers, tes conversations et ton profil sont effacés. Restent seulement :",
            [
              "tes paiements validés et leurs reçus, pour la comptabilité ;",
              "l'empreinte et la référence des reçus non validés, sans ton nom ni l'image, pour qu'un même virement ne serve pas deux fois ;",
              "le fait qu'un code d'activation a servi et sa date, sans ton nom, ton e-mail ni ton adresse IP ;",
              "les supports gardés en mémoire pour les cours identiques, qui ne portent pas ton nom ;",
              "les e-mails que tu nous as écrits : demande-nous de les effacer.",
            ],
            "Des sauvegardes techniques peuvent garder une copie quelque temps encore.",
          ],
        },
        {
          title: "Tes droits",
          blocks: [
            "Tu peux demander une copie de tes données, les faire corriger ou les faire supprimer : écris-nous depuis Support & Avis, ou à l'adresse de la page Contact.",
            "En Algérie, la loi 18-07 protège tes données personnelles ; l'ANPDP est l'autorité qui la fait respecter.",
          ],
        },
        {
          title: "Cookies et mémoire du navigateur",
          blocks: ["Uniquement ce qui fait marcher l'application : te garder connecté(e), reconnaître ton appareil, retenir ta langue, ton affichage et tes brouillons, garder les dernières leçons ouvertes pour les relire sans réseau (elles sont effacées de l'appareil quand tu te déconnectes). Aucun cookie publicitaire, aucun outil de mesure d'audience extérieur."],
        },
        {
          title: "Sécurité",
          blocks: ["Les échanges sont chiffrés et tes fichiers s'ouvrent par des liens personnels qui expirent. Aucun système n'est parfait : si un incident touche tes données, nous te prévenons."],
        },
        {
          title: "Changements",
          blocks: ["Si cette page change, la nouvelle version est publiée ici avec sa date, et annoncée dans l'application quand le changement est important."],
        },
      ],
    },
    en: {
      title: "Privacy policy",
      intro: "What MedArt AI keeps about you, why, who else processes it, and how to delete everything. We don't sell your data and we show no advertising.",
      sections: [
        {
          title: "What we keep",
          blocks: [
            [
              "Your account: e-mail address, name, university, specialty and year, profile photo if you add one.",
              "Your courses and files, and what the AI drew from them.",
              "What you write: notes, highlights, flashcards, MCQ answers, exams, observations, study plans and conversations with the Copilot.",
              "Recordings: the text of the explanation. The sound is deleted as soon as the AI has listened to it.",
              "Your payments: plan, amount and date. For BaridiMob: the receipt, your first and last name and the reference. For a refund: the RIP you give and its holder's name.",
              "Your activity: which tools you use and when, and the list of your devices. For an activation code: the IP address and browser too.",
              "Your messages to Support & Feedback, their screenshots and, when you report a medical error, the passage concerned. And the e-mails you write to us.",
              "Failures: when a page breaks, your device tells us which one, the kind of error and the browser. Never your course, what you write or your name.",
            ],
          ],
        },
        {
          title: "Why",
          blocks: ["To provide the service, protect your account and payments, count your plan's limits, answer you and fix outages."],
        },
        {
          title: "Who can see your content",
          blocks: [
            "In the app, your files, notes and conversations are visible to you only. The technical team can access them when it is needed to fix an outage or answer your request.",
            "What the AI writes from a course is kept in memory. If another student uploads the same course, or an almost identical one, they can receive the same material. They see neither your name nor your file.",
          ],
        },
        {
          title: "The services that process your data with us",
          blocks: [
            [
              "Supabase: accounts, database and files.",
              "Vercel: hosting of the site.",
              "OpenRouter and the makers of the AI models it relays: the text of your courses, your scanned documents and your questions, to prepare your material.",
              "Google (Gemini): your Copilot questions and the files you attach, your dictation, your recordings, the courses explained on the whiteboard and your BaridiMob receipts, from which it reads the amount and the reference.",
              "Chargily Pay: your card payments.",
              "Resend: the e-mails we send you.",
              `Google (Gmail): the e-mails you write to ${PUBLISHER.email}.`,
              "Microsoft (Office online): when you open an original Word or Excel file.",
              "Google or Apple: if you sign in with their button. Google Drive: if you import a file from your Drive.",
              "The maker of your browser (Google, Apple, Mozilla…): notifications, if you turn them on.",
              "Wikimedia Commons, Open-i and Wellcome Collection: the keywords of the medical images searched for.",
            ],
            "Most of these services are outside Algeria.",
          ],
        },
        {
          title: "Google and its free tier",
          blocks: [
            "The Copilot, dictation and recordings first go through Google's free tier. Under Google's terms, what goes through that tier can be used to improve its products and be read by people, after being separated from our account.",
            "So never put patient data, a password or intimate information there.",
          ],
        },
        {
          title: "For how long",
          blocks: [
            "As long as your account exists. When you delete it (Settings, then Devices), your courses, notes, files, conversations and profile are erased. Only these remain:",
            [
              "your validated payments and their receipts, for accounting;",
              "the fingerprint and reference of receipts that weren't validated, without your name or the picture, so that one transfer can't be used twice;",
              "the fact that an activation code was used and when, without your name, e-mail or IP address;",
              "the material kept in memory for identical courses, which doesn't carry your name;",
              "the e-mails you wrote to us: ask us to delete them.",
            ],
            "Technical backups can keep a copy for some time.",
          ],
        },
        {
          title: "Your rights",
          blocks: [
            "You can ask for a copy of your data, have it corrected or deleted: write to us from Support & Feedback, or at the address on the Contact page.",
            "In Algeria, law 18-07 protects your personal data; the ANPDP is the authority that enforces it.",
          ],
        },
        {
          title: "Cookies and browser storage",
          blocks: ["Only what makes the app work: keeping you signed in, recognising your device, remembering your language, display and drafts, keeping the last lessons you opened so you can read them without network (they are erased from the device when you sign out). No advertising cookie, no outside audience-measuring tool."],
        },
        {
          title: "Security",
          blocks: ["Exchanges are encrypted and your files open through personal links that expire. No system is perfect: if an incident affects your data, we tell you."],
        },
        {
          title: "Changes",
          blocks: ["If this page changes, the new version is published here with its date, and announced in the app when the change matters."],
        },
      ],
    },
  },

  "mentions-legales": {
    fr: {
      title: "Mentions légales",
      intro: "Qui publie MedArt AI, et qui l'héberge.",
      sections: [
        {
          title: "Éditeur",
          blocks: [
            only("Nom", PUBLISHER.name),
            only("Immatriculation", PUBLISHER.registration.fr),
            only("Adresse", PUBLISHER.address.fr),
            only("Responsable de la publication", PUBLISHER.director.fr),
            only("E-mail", PUBLISHER.email),
            only("Téléphone", PUBLISHER.phone),
            "MedArt AI est un outil d'étude. Ce n'est ni un établissement de soins, ni un dispositif médical, ni un site officiel d'une faculté.",
          ],
        },
        {
          title: "Hébergement",
          blocks: [
            ["Site : Vercel Inc., 440 N Barranca Avenue #4133, Covina, CA 91723, États-Unis (vercel.com).", "Comptes, base de données et fichiers : Supabase (supabase.com)."],
          ],
        },
        {
          title: "Propriété",
          blocks: ["Le nom, le logo, les textes et l'interface de MedArt AI appartiennent à leur éditeur. Les images médicales venues d'autres sites gardent la licence de leur auteur, indiquée avec l'image."],
        },
        {
          title: "Signaler un contenu",
          blocks: ["Un contenu te semble illégal ou copie ton travail ? Écris-nous (page Contact) avec l'adresse de la page et une explication : nous le vérifions."],
        },
      ],
    },
    en: {
      title: "Legal notice",
      intro: "Who publishes MedArt AI, and who hosts it.",
      sections: [
        {
          title: "Publisher",
          blocks: [
            onlyEn("Name", PUBLISHER.name),
            onlyEn("Registration", PUBLISHER.registration.en),
            onlyEn("Address", PUBLISHER.address.en),
            onlyEn("Publication manager", PUBLISHER.director.en),
            onlyEn("E-mail", PUBLISHER.email),
            onlyEn("Phone", PUBLISHER.phone),
            "MedArt AI is a study tool. It is not a care facility, a medical device or the official site of a faculty.",
          ],
        },
        {
          title: "Hosting",
          blocks: [
            ["Site: Vercel Inc., 440 N Barranca Avenue #4133, Covina, CA 91723, United States (vercel.com).", "Accounts, database and files: Supabase (supabase.com)."],
          ],
        },
        {
          title: "Ownership",
          blocks: ["The name, logo, texts and interface of MedArt AI belong to their publisher. Medical images from other sites keep their author's licence, shown with the image."],
        },
        {
          title: "Reporting content",
          blocks: ["Does some content seem illegal, or a copy of your work? Write to us (Contact page) with the address of the page and an explanation: we check it."],
        },
      ],
    },
  },

  contact: {
    fr: {
      title: "Contact",
      intro: "Une question, un problème, une demande sur tes données ?",
      sections: [
        {
          title: "Tu as un compte",
          blocks: ["Écris-nous depuis l'application : Support & Avis, dans le menu. C'est le chemin le plus rapide, tu peux joindre une capture et suivre la réponse au même endroit."],
        },
        {
          title: "Tu n'arrives pas à te connecter",
          blocks: ["Demande d'abord un nouveau mot de passe depuis la page Mot de passe oublié. Toujours bloqué(e) ? Écris-nous directement :", only("E-mail", PUBLISHER.email), only("Téléphone", PUBLISHER.phone)],
        },
      ],
    },
    en: {
      title: "Contact",
      intro: "A question, a problem, a request about your data?",
      sections: [
        {
          title: "You have an account",
          blocks: ["Write to us from the app: Support & Feedback, in the menu. It is the fastest way, you can attach a screenshot and follow the answer in the same place."],
        },
        {
          title: "You can't sign in",
          blocks: ["First ask for a new password on the Forgot password page. Still stuck? Write to us directly:", onlyEn("E-mail", PUBLISHER.email), onlyEn("Phone", PUBLISHER.phone)],
        },
      ],
    },
  },
};

/** « Version de janvier 2027 ». */
export const legalVersionLabel = (language: Language): string => (language === "fr" ? `Version de ${LEGAL_DATE.fr}` : `${LEGAL_DATE.en} version`);
