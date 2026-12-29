import type { TableauSpeechLang } from "@/lib/ai/tableau/types";
import type { Language } from "@/providers/LanguageProvider";

/**
 * Translations for the Mode Tableau board itself (components/tableau/
 * TableauOverlay.tsx and its engine). They load with the board's own chunk;
 * the Copilot entries' strings are in lib/translations/tableau.ts. Same shape
 * as the other files in lib/translations/; `{name}` placeholders are filled
 * by tTableauBoard's third argument.
 */
export const TABLEAU_BOARD_TRANSLATIONS = {
  // Overlay shell
  dialogLabel: { fr: "Mode Tableau : leçon animée", en: "Whiteboard mode: animated lesson" },
  boardLabel: { fr: "Tableau blanc", en: "Whiteboard" },
  close: { fr: "Fermer le tableau (Échap)", en: "Close the board (Esc)" },
  closeAria: { fr: "Fermer", en: "Close" },
  replayFromStart: { fr: "Rejouer depuis le début", en: "Replay from the start" },
  replay: { fr: "Rejouer", en: "Replay" },
  follow: { fr: "Suivre la leçon", en: "Follow the lesson" },
  enlarge: { fr: "Agrandir l'image", en: "Enlarge the picture" },
  atlasCredit: { fr: "Atlas MedArt", en: "MedArt Atlas" },

  // Start card
  startChip: { fr: "MedArt AI · Tuteur live", en: "MedArt AI · Live tutor" },
  startMeta: { fr: "Leçon continue · ≈ {n} min · voix + sous-titres", en: "One continuous lesson · ≈ {n} min · voice + captions" },
  startButton: { fr: "Lancer l'explication", en: "Start the lesson" },
  startPreparing: { fr: "Préparation de la leçon…", en: "Preparing the lesson…" },
  hintSpace: { fr: "Espace", en: "Space" },
  hintPause: { fr: "pause", en: "pause" },
  hintAsk: { fr: "poser une question", en: "ask a question" },
  hintDark: { fr: "tableau blanc / sombre", en: "white / dark board" },

  // Voice pill (pillLabel)
  pillListening: { fr: "Je t’écoute…", en: "Listening…" },
  pillThinking: { fr: "Réflexion…", en: "Thinking…" },
  pillPaused: { fr: "En pause", en: "Paused" },
  pillAnswering: { fr: "Répond à ta question", en: "Answering your question" },
  pillReady: { fr: "Prêt", en: "Ready" },
  pillEnded: { fr: "Leçon terminée", en: "Lesson complete" },
  pillTeaching: { fr: "Explique", en: "Explaining" },
  voiceOffTitle: { fr: "Couper la voix (V)", en: "Mute the voice (V)" },
  voiceOnTitle: { fr: "Activer la voix (V)", en: "Turn the voice on (V)" },
  voiceAria: { fr: "Voix", en: "Voice" },
  playTitle: { fr: "Lecture (Espace)", en: "Play (Space)" },
  pauseTitle: { fr: "Pause (Espace)", en: "Pause (Space)" },
  pauseAria: { fr: "Pause", en: "Pause" },
  micTitle: { fr: "Poser une question à MedArt (M)", en: "Ask MedArt a question (M)" },
  micStopTitle: { fr: "Terminer ma question (M)", en: "Finish my question (M)" },
  micAria: { fr: "Poser une question", en: "Ask a question" },
  themeLightTitle: { fr: "Tableau Blanc (D)", en: "White board (D)" },
  themeDarkTitle: { fr: "Tableau Sombre (D)", en: "Dark board (D)" },
  themeAria: { fr: "Thème", en: "Theme" },
  themeWhite: { fr: "Tableau Blanc", en: "White board" },
  themeBlack: { fr: "Tableau Sombre", en: "Dark board" },

  // The pen and its pill
  penWrite: { fr: "✏️ MedArt Copilot écrit…", en: "✏️ MedArt Copilot is writing…" },
  penDraw: { fr: "🖌️ MedArt Copilot dessine…", en: "🖌️ MedArt Copilot is drawing…" },
  penExplain: { fr: "💬 MedArt Copilot explique…", en: "💬 MedArt Copilot is explaining…" },

  // Annotation tools
  toolsLabel: { fr: "Outils d'annotation", en: "Annotation tools" },
  drawLabel: { fr: "Dessiner", en: "Draw" },
  drawTitle: { fr: "Annoter le tableau au doigt ou à la souris", en: "Annotate the board with a finger or the mouse" },
  eraseLabel: { fr: "Effacer", en: "Erase" },
  eraseTitle: { fr: "Effacer mes annotations", en: "Erase my annotations" },

  // Sound: a lesson is never silent without a word, and a way out (engine/runner.ts, SoundNotice)
  noSound: { fr: "Pas de son ?", en: "No sound?" },
  noSoundTitle: { fr: "Tu n'entends rien ? Essaie la voix de secours", en: "Can't hear anything? Try the backup voice" },
  otherVoice: { fr: "Autre voix", en: "Other voice" },
  otherVoiceTitle: { fr: "Revenir à la voix de l'appareil", en: "Back to the device's own voice" },
  soundAsk: { fr: "Tu entends la voix ?", en: "Can you hear the voice?" },
  soundYes: { fr: "Oui", en: "Yes" },
  soundNo: { fr: "Pas de son", en: "No sound" },
  soundBlocked: { fr: "Ton navigateur bloque le son.", en: "Your browser is blocking the sound." },
  soundOn: { fr: "Activer le son", en: "Turn on the sound" },
  soundLoading: { fr: "La voix arrive…", en: "The voice is on its way…" },
  soundFailed: { fr: "La voix n'a pas pu être chargée : vérifie ta connexion.", en: "The voice couldn't be loaded: check your connection." },
  soundAway: { fr: "Leçon en pause", en: "Lesson paused" },
  soundResume: { fr: "Reprendre", en: "Resume" },
  copyLink: { fr: "Copier le lien", en: "Copy link" },
  backupTakesOver: { fr: "La voix de ton appareil ne répond pas : la voix de secours prend le relais.", en: "Your device's voice isn't responding: the backup voice takes over." },
  backupOn: { fr: "Voix de secours activée. Toujours rien ? Monte le volume et coupe le mode silencieux.", en: "Backup voice on. Still nothing? Turn the volume up and silent mode off." },
  deviceOn: { fr: "Voix de l'appareil activée", en: "Device voice on" },

  // Captions
  capReady: { fr: "Prêt quand tu l’es : lance l’explication ▶", en: "Ready when you are: start the lesson ▶" },
  capPreparing: { fr: "MedArt prépare ta leçon…", en: "MedArt is preparing your lesson…" },
  capFinished: { fr: "✓ Leçon terminée. Rejoue-la… ou pose une question au micro.", en: "✓ Lesson complete. Replay it… or ask a question with the mic." },
  you: { fr: "Toi", en: "You" },
  thinking: { fr: "je regarde ça…", en: "let me look at that…" },
  resume: { fr: "On reprend là où on en était 👍", en: "Let's pick up where we left off 👍" },
  another: { fr: "Une autre question ? Le micro est là 🎙️", en: "Another question? The mic is right here 🎙️" },

  // The tutor's field (typed questions, answers to the board's question)
  typePlaceholder: { fr: "Pose une question au tuteur…", en: "Ask the tutor a question…" },
  answerPlaceholder: { fr: "Ta réponse à la question du tableau…", en: "Your answer to the board's question…" },
  answerWrap: { fr: "Réponse à « {q} » : {a}", en: "Answer to “{q}”: {a}" },
  typeSend: { fr: "Envoyer", en: "Send" },
  typeCancel: { fr: "Annuler", en: "Cancel" },

  // Endbar
  ended: { fr: "✓ Leçon terminée", en: "✓ Lesson complete" },
  backToChat: { fr: "Retour au chat", en: "Back to chat" },

  // Toasts and errors
  unavailable: { fr: "Le Mode Tableau sera bientôt disponible.", en: "Whiteboard mode is coming soon." },
  voiceOn: { fr: "Voix activée", en: "Voice on" },
  voiceOff: { fr: "Voix coupée · sous-titres seuls", en: "Voice off · captions only" },
  micUnavailable: { fr: "Micro indisponible : écris ta question", en: "Mic unavailable: type your question" },
  micEmpty: { fr: "Je n'ai rien entendu : réessaie ou écris ta question", en: "I didn't hear anything: try again or type your question" },
  questionFailed: { fr: "Je n'ai pas pu répondre à ta question. Elle n'a pas été décomptée : repose-la dans un instant.", en: "I couldn't answer your question. It was not counted: ask again in a moment." },
  questionsDone: { fr: "Tu as posé les 5 questions de cette leçon.", en: "You've asked this lesson's 5 questions." },
  questionsWaitLesson: { fr: "Attends que la leçon soit prête pour poser une question.", en: "Wait for the lesson to be ready before asking a question." },
  streamCut: { fr: "La leçon s'est arrêtée plus tôt que prévu : voici ce qui a été préparé.", en: "The lesson stopped early: here is what was prepared." },
  retry: { fr: "Réessayer", en: "Try again" },
} satisfies Record<string, Record<Language, string>>;

export type TableauBoardKey = keyof typeof TABLEAU_BOARD_TRANSLATIONS;

/** The words the board writes itself, in the language the lesson is taught in. */
export const TABLEAU_BOARD_LABELS: Record<TableauSpeechLang, { rule: string; question: string; answer: string; exam: string; alert: string; mnemo: string; asked: string; colon: string }> = {
  fr: { rule: "À retenir", question: "Question", answer: "Répondre →", exam: "Piège d'examen", alert: "Signe d'alarme", mnemo: "Moyen mnémotechnique", asked: "Q : ", colon: " :" },
  en: { rule: "Key point", question: "Question", answer: "Answer →", exam: "Exam trap", alert: "Red flag", mnemo: "Memory aid", asked: "Q: ", colon: ":" },
  ar: { rule: "للتذكر", question: "سؤال", answer: "أجب ←", exam: "فخ الامتحان", alert: "علامة خطر", mnemo: "طريقة للحفظ", asked: "س: ", colon: " :" },
};

export function tTableauBoard(key: TableauBoardKey, language: Language, vars?: Record<string, string | number>): string {
  const entry = TABLEAU_BOARD_TRANSLATIONS[key];
  const text = entry[language] ?? entry.fr;
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
}
