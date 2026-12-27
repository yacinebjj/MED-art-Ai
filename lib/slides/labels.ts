import type { SlidesLanguage } from "@/lib/slides/constants";

/** The few words the templates write themselves, in the language of the deck. */
interface SlideLabels {
  keyPoint: string;
  part: string;
  objective: string;
  versus: string;
  normal: string;
  pathologic: string;
  difference: string;
  outcome: string;
  actNow: string;
  caution: string;
  interpretation: string;
  patient: string;
  clues: string;
  question: string;
  answer: string;
  showAnswer: string;
  hideAnswer: string;
  check: string;
  retry: string;
  right: string;
  wrong: string;
  effect: string;
  toDo: string;
  form: string;
  site: string;
  mnemonic: string;
}

export const SLIDE_LABELS: Record<SlidesLanguage, SlideLabels> = {
  fr: {
    keyPoint: "À retenir",
    part: "Partie",
    objective: "Objectif",
    versus: "ou",
    normal: "Normal",
    pathologic: "Pathologique",
    difference: "Ce qui les distingue",
    outcome: "Conséquence",
    actNow: "Conduite immédiate",
    caution: "Précaution",
    interpretation: "Interprétation",
    patient: "Le patient",
    clues: "Les indices",
    question: "La question",
    answer: "La réponse",
    showAnswer: "Voir la réponse",
    hideAnswer: "Masquer la réponse",
    check: "Vérifier",
    retry: "Recommencer",
    right: "Bonne réponse",
    wrong: "Pas tout à fait",
    effect: "Effet",
    toDo: "Conduite",
    form: "Forme galénique",
    site: "Zone concernée",
    mnemonic: "Mnémotechnique",
  },
  en: {
    keyPoint: "Key point",
    part: "Part",
    objective: "Objective",
    versus: "or",
    normal: "Normal",
    pathologic: "Pathological",
    difference: "What tells them apart",
    outcome: "Outcome",
    actNow: "Act at once",
    caution: "Caution",
    interpretation: "Interpretation",
    patient: "The patient",
    clues: "The clues",
    question: "The question",
    answer: "The answer",
    showAnswer: "Show the answer",
    hideAnswer: "Hide the answer",
    check: "Check",
    retry: "Try again",
    right: "Correct",
    wrong: "Not quite",
    effect: "Effect",
    toDo: "What to do",
    form: "Dosage form",
    site: "Area concerned",
    mnemonic: "Mnemonic",
  },
  ar: {
    keyPoint: "الخلاصة",
    part: "الجزء",
    objective: "الهدف",
    versus: "أو",
    normal: "طبيعي",
    pathologic: "مرضي",
    difference: "ما يميّز بينهما",
    outcome: "النتيجة",
    actNow: "التصرف الفوري",
    caution: "احتياط",
    interpretation: "التفسير",
    patient: "المريض",
    clues: "العلامات الموجِّهة",
    question: "السؤال",
    answer: "الإجابة",
    showAnswer: "إظهار الإجابة",
    hideAnswer: "إخفاء الإجابة",
    check: "تحقّق",
    retry: "إعادة المحاولة",
    right: "إجابة صحيحة",
    wrong: "ليس تمامًا",
    effect: "الأثر",
    toDo: "التصرف",
    form: "الشكل الصيدلاني",
    site: "الموضع المعني",
    mnemonic: "وسيلة للحفظ",
  },
};
