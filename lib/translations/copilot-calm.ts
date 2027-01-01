import type { ReplyLanguage } from "@/lib/reply-language";

/**
 * The few words MedArt writes around a reply, in the language the question was
 * asked in. Arabic is a neutral one, read the same in Algiers and in Cairo.
 */
interface CalmWords {
  readingQuestion: string;
  readingPhoto: (count: number) => string;
  readingFile: (name: string) => string;
  readingCourse: string;
  recalling: (count: number) => string;
  preparing: string;
  slow: string;
  recovering: string;
  how: string;
  factLanguage: string;
  languageName: string;
  factHistory: string;
  factCourse: string;
  factFile: string;
  factPhotos: string;
  factFirstWord: string;
  factPictures: string;
  picturesChecked: string;
  noCourse: string;
  fromDocument: string;
  fromCourse: string;
  withoutCourse: string;
  seconds: (value: number) => string;
  review: string;
  reviewQcm: string;
  reviewCards: string;
  askQcm: (title: string) => string;
  askCards: (title: string) => string;
  keep: string;
  kept: string;
  trapsTitle: string;
  trapKept: string;
  trapKeptWhere: string;
  hideValues: string;
  showValues: string;
  showOne: string;
  hideCards: string;
  tryValues: string;
  closeCalc: string;
  qtMeasured: string;
  heartRate: string;
  bazettHigh: string;
  bazettLong: string;
  bazettBetween: string;
  bazettNormal: string;
  bazettShort: string;
  brief: string;
  briefOn: string;
  briefOff: string;
  showAnswer: string;
  rightAnswer: (letter: string) => string;
  score: (right: number, total: number) => string;
  wholeCorrection: string;
  closeCorrection: string;
  goFurther: string;
  retry: string;
  paperNight: string;
  paperPaper: string;
  paperInvert: string;
  paperOriginal: string;
  pictures: string;
  enlarge: (title: string) => string;
  previousPictures: string;
  nextPictures: string;
  openLicences: string;
  publicDomain: string;
  citation: (index: number, title: string) => string;
  citePending: string;
  citeChecking: string;
  citeExact: string;
  citeExplication: string;
  citePartial: string;
  citeMissing: string;
  citeOpen: string;
}

const decimal = (value: number, comma: string) => (value < 10 ? value.toFixed(1).replace(".", comma) : String(Math.round(value)));

export const CALM_WORDS: Record<ReplyLanguage, CalmWords> = {
  fr: {
    readingQuestion: "Je lis ta question",
    readingPhoto: (count) => (count > 1 ? `Je lis tes ${count} photos` : "Je lis ta photo"),
    readingFile: (name) => `Je lis «\u202f${name}\u202f»`,
    readingCourse: "Je parcours ton cours",
    recalling: (count) => (count > 1 ? `Je relis nos ${count} derniers messages` : "Je relis notre dernier message"),
    preparing: "Je prépare la réponse",
    slow: "C’est plus long que d’habitude, je continue",
    recovering: "La connexion a coupé, je récupère la suite",
    how: "Comment c’est préparé",
    factLanguage: "Langue de la réponse",
    languageName: "Français",
    factHistory: "Messages relus",
    factCourse: "Cours consulté",
    factFile: "Document lu",
    factPhotos: "Photos lues",
    factFirstWord: "Premier mot après",
    factPictures: "Images",
    picturesChecked: "Source vérifiée avant affichage",
    noCourse: "Aucun cours n’est ouvert ici : la réponse vient des connaissances de l’IA. Vérifie toujours une dose ou un seuil dans ton cours.",
    fromDocument: "La réponse s’appuie sur ce que tu as joint. Vérifie toujours une dose ou un seuil dans ton cours.",
    fromCourse: "La réponse part des passages de ton cours les plus proches de ta question, complétés par les connaissances de l’IA. Touche un numéro pour retrouver le passage cité.",
    withoutCourse: "Réponse donnée sans ton cours : je n’ai pas pu le lire cette fois. Vérifie-la dans ton cours, ou repose ta question dans un instant.",
    seconds: (value) => `${decimal(value, ",")}\u00a0s`,
    review: "Réviser",
    reviewQcm: "5 QCM",
    reviewCards: "Flashcards",
    askQcm: (title) => `5 QCM sur : ${title}`,
    askCards: (title) => `Flashcards sur : ${title}`,
    keep: "Garder",
    kept: "Gardé",
    trapsTitle: "Mes pièges",
    trapKept: "Piège gardé",
    trapKeptWhere: "Dans tes notes, sous «\u202fMes pièges\u202f».",
    hideValues: "Masquer les valeurs",
    showValues: "Tout montrer",
    showOne: "Montrer cette valeur",
    hideCards: "Tout masquer",
    tryValues: "Essayer avec tes valeurs",
    closeCalc: "Fermer le calcul",
    qtMeasured: "QT mesuré",
    heartRate: "Fréquence cardiaque",
    bazettHigh: "Au-delà de 500 ms : risque de torsade de pointes.",
    bazettLong: "Allongé.",
    bazettBetween: "Allongé chez l’homme, normal chez la femme.",
    bazettNormal: "Dans les valeurs normales.",
    bazettShort: "Court : à vérifier.",
    brief: "Relire en 30 s",
    briefOn: "L’essentiel en 30 s",
    briefOff: "Tout afficher",
    showAnswer: "Voir la réponse",
    rightAnswer: (letter) => `Réponse : ${letter}`,
    score: (right, total) => `${right} sur ${total}`,
    wholeCorrection: "Voir toute la correction",
    closeCorrection: "Masquer la correction",
    goFurther: "Pour aller plus loin",
    retry: "Réessayer",
    paperNight: "Nuit",
    paperPaper: "Papier",
    paperInvert: "Inversé",
    paperOriginal: "Original",
    pictures: "Images",
    enlarge: (title) => `Agrandir : ${title}`,
    previousPictures: "Images précédentes",
    nextPictures: "Images suivantes",
    openLicences: "licences ouvertes",
    publicDomain: "Domaine public",
    citation: (index, title) => `Citation ${index} : ${title}`,
    citePending: "Vérification dès la fin de la réponse…",
    citeChecking: "Vérification dans ton cours…",
    citeExact: "Retrouvée mot pour mot dans ton cours",
    citeExplication: "Retrouvée dans l’Explication MedArt",
    citePartial: "Correspondance partielle dans ton cours",
    citeMissing: "Introuvable dans tes sources chargées : vérifie-la",
    citeOpen: "Touche le numéro pour ouvrir le cours",
  },
  en: {
    readingQuestion: "Reading your question",
    readingPhoto: (count) => (count > 1 ? `Reading your ${count} photos` : "Reading your photo"),
    readingFile: (name) => `Reading “${name}”`,
    readingCourse: "Going through your course",
    recalling: (count) => (count > 1 ? `Going back over our last ${count} messages` : "Going back over our last message"),
    preparing: "Preparing the answer",
    slow: "Taking longer than usual, still working",
    recovering: "The connection dropped, collecting the rest",
    how: "How this was prepared",
    factLanguage: "Answer language",
    languageName: "English",
    factHistory: "Messages reread",
    factCourse: "Course searched",
    factFile: "Document read",
    factPhotos: "Photos read",
    factFirstWord: "First word after",
    factPictures: "Pictures",
    picturesChecked: "Source checked before display",
    noCourse: "No course is open here: the answer comes from the AI’s own knowledge. Always check a dose or a threshold in your course.",
    fromDocument: "The answer relies on what you attached. Always check a dose or a threshold in your course.",
    fromCourse: "The answer starts from the passages of your course closest to your question, completed by the AI’s own knowledge. Tap a number to find the quoted passage.",
    withoutCourse: "Answered without your course: I couldn’t read it this time. Check it against your course, or ask again in a moment.",
    seconds: (value) => `${decimal(value, ".")}\u00a0s`,
    review: "Review",
    reviewQcm: "5 MCQs",
    reviewCards: "Flashcards",
    askQcm: (title) => `5 MCQs on: ${title}`,
    askCards: (title) => `Flashcards on: ${title}`,
    keep: "Keep",
    kept: "Kept",
    trapsTitle: "My traps",
    trapKept: "Trap kept",
    trapKeptWhere: "In your notes, under “My traps”.",
    hideValues: "Hide the values",
    showValues: "Show all",
    showOne: "Show this value",
    hideCards: "Hide all",
    tryValues: "Try your own values",
    closeCalc: "Close",
    qtMeasured: "Measured QT",
    heartRate: "Heart rate",
    bazettHigh: "Above 500 ms: risk of torsades de pointes.",
    bazettLong: "Prolonged.",
    bazettBetween: "Prolonged in men, normal in women.",
    bazettNormal: "Within the normal range.",
    bazettShort: "Short: to be checked.",
    brief: "30-second review",
    briefOn: "The essentials in 30 s",
    briefOff: "Show everything",
    showAnswer: "Show the answer",
    rightAnswer: (letter) => `Answer: ${letter}`,
    score: (right, total) => `${right} out of ${total}`,
    wholeCorrection: "Show the full correction",
    closeCorrection: "Hide the correction",
    goFurther: "Going further",
    retry: "Try again",
    paperNight: "Night",
    paperPaper: "Paper",
    paperInvert: "Inverted",
    paperOriginal: "Original",
    pictures: "Images",
    enlarge: (title) => `Enlarge: ${title}`,
    previousPictures: "Previous images",
    nextPictures: "Next images",
    openLicences: "open licences",
    publicDomain: "Public domain",
    citation: (index, title) => `Citation ${index}: ${title}`,
    citePending: "Checked as soon as the answer is complete…",
    citeChecking: "Checking your course…",
    citeExact: "Found word for word in your course",
    citeExplication: "Found in the MedArt Explanation",
    citePartial: "Partly found in your course",
    citeMissing: "Not found in the sources loaded here: check it",
    citeOpen: "Tap the number to open the course",
  },
  ar: {
    readingQuestion: "أقرأ سؤالك",
    readingPhoto: (count) => (count > 1 ? "أقرأ صورك" : "أقرأ صورتك"),
    readingFile: (name) => `أقرأ «${name}»`,
    readingCourse: "أتصفّح درسك",
    recalling: (count) => (count === 1 ? "أراجع آخر رسالة بيننا" : count === 2 ? "أراجع آخر رسالتين بيننا" : `أراجع آخر ${count} ${count <= 10 ? "رسائل" : "رسالة"} بيننا`),
    preparing: "أحضّر الإجابة",
    slow: "تحتاج وقتًا أطول من المعتاد، ما زلت أعمل",
    recovering: "انقطع الاتصال، أسترجع بقية الإجابة",
    how: "كيف حُضّرت الإجابة",
    factLanguage: "لغة الإجابة",
    languageName: "العربية / الدارجة",
    factHistory: "الرسائل التي راجعتها",
    factCourse: "الدرس",
    factFile: "الوثيقة",
    factPhotos: "الصور",
    factFirstWord: "أول كلمة بعد",
    factPictures: "الصور المعروضة",
    picturesChecked: "تم التحقق من المصدر قبل العرض",
    noCourse: "لا يوجد درس مفتوح هنا: الإجابة من معارف الذكاء الاصطناعي. راجع دائمًا الجرعات والعتبات في درسك.",
    fromDocument: "الإجابة مبنية على ما أرفقته. راجع دائمًا الجرعات والعتبات في درسك.",
    fromCourse: "تنطلق الإجابة من أقرب مقاطع درسك إلى سؤالك، وتُكمَّل بمعارف الذكاء الاصطناعي. اضغط على الرقم للعودة إلى المقطع.",
    withoutCourse: "إجابة دون الرجوع إلى درسك: لم أتمكن من قراءته هذه المرة. تحقّق منها في درسك، أو أعد طرح سؤالك بعد لحظات.",
    seconds: (value) => `${decimal(value, ",")} ثا`,
    review: "راجِع",
    reviewQcm: "5 أسئلة QCM",
    reviewCards: "بطاقات",
    askQcm: (title) => `5 QCM على: ${title}`,
    askCards: (title) => `Flashcards على: ${title}`,
    keep: "احتفظ",
    kept: "محفوظ",
    trapsTitle: "Mes pièges",
    trapKept: "تم حفظ الفخ",
    trapKeptWhere: "ستجده في ملاحظاتك.",
    hideValues: "إخفاء القيم",
    showValues: "إظهار الكل",
    showOne: "إظهار هذه القيمة",
    hideCards: "إخفاء الكل",
    tryValues: "جرّب بقيمك",
    closeCalc: "إغلاق الحساب",
    qtMeasured: "QT المقاس",
    heartRate: "نبض القلب",
    bazettHigh: "أكثر من 500 ms: خطر torsade de pointes.",
    bazettLong: "طويل.",
    bazettBetween: "طويل عند الرجل، عادي عند المرأة.",
    bazettNormal: "ضمن القيم العادية.",
    bazettShort: "قصير: يجب التحقق.",
    brief: "مراجعة في 30 ثانية",
    briefOn: "الأهم في 30 ثانية",
    briefOff: "إظهار الكل",
    showAnswer: "إظهار الجواب",
    rightAnswer: (letter) => `الجواب: ${letter}`,
    score: (right, total) => `${right} من ${total}`,
    wholeCorrection: "إظهار التصحيح كاملًا",
    closeCorrection: "إخفاء التصحيح",
    goFurther: "للتعمّق أكثر",
    retry: "أعد المحاولة",
    paperNight: "ليلي",
    paperPaper: "ورق",
    paperInvert: "معكوس",
    paperOriginal: "الأصل",
    pictures: "صور",
    enlarge: (title) => `تكبير: ${title}`,
    previousPictures: "الصور السابقة",
    nextPictures: "الصور التالية",
    openLicences: "رخص مفتوحة",
    publicDomain: "ملك عام",
    citation: (index, title) => `اقتباس ${index}: ${title}`,
    citePending: "يتم التحقق عند نهاية الإجابة…",
    citeChecking: "جارٍ التحقق في درسك…",
    citeExact: "موجود حرفيًا في درسك",
    citeExplication: "موجود في شرح MedArt",
    citePartial: "تطابق جزئي مع درسك",
    citeMissing: "غير موجود في مصادرك المفتوحة: تحقّق منه",
    citeOpen: "اضغط على الرقم لفتح الدرس",
  },
};

/** An empty bar, in the conversation's language: the longest that holds on one line is shown (useFittingText). */
export const COMPOSER_PLACEHOLDERS: Record<ReplyLanguage, readonly [string, string]> = {
  fr: ["Demande au Copilot…", "Ta question…"],
  en: ["Ask the Copilot…", "Your question…"],
  ar: ["اكتب سؤالك هنا…", "سؤالك…"],
};
