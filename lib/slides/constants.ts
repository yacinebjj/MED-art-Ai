/**
 * Studio « Slides » — what the server and the browser share: the sheet's
 * grid and colours, the 16:9 stage, the disciplines of the Algerian
 * programme and the accent each of them gives a deck. No server import and
 * no Zod here: safe in client code.
 */

/** The languages a deck is written in, as the student asks. */
export const DECK_LANGUAGES = ["fr", "en"] as const;
export type DeckLanguage = (typeof DECK_LANGUAGES)[number];
/** Those a stored deck may have. Arabic: decks made before, still read, never written again. */
export const SLIDES_LANGUAGES = [...DECK_LANGUAGES, "ar"] as const;
export type SlidesLanguage = (typeof SLIDES_LANGUAGES)[number];
/** Under which of the two choices a deck is found: an Arabic one keeps the place it always had, the French one. */
export const choiceOf = (language: SlidesLanguage): DeckLanguage => (language === "en" ? "en" : "fr");

// ─── the single illustration sheet ─────────────────────────────────────────

/** The one flat background of the sheet and of every slide. */
export const SLIDE_BG = "#162838";
/** The sheet's separators. */
export const GRID_LINE = "#344656";
/** The one line drawing of the sheet (cell 12). */
export const LINE_ART = "#7FE3F4";
/** The widest difference between two #RRGGBB colours, on one channel (0-255). */
export const channelGap = (a: string, b: string): number => Math.max(...[1, 3, 5].map((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16))));

export const GRID_COLS = 4;
export const GRID_ROWS = 3;
export const ASSET_COUNT = GRID_COLS * GRID_ROWS;

/** How a cell is drawn. Cell 12 is the only line drawing of the sheet. */
export const ASSET_RENDERS = ["painted", "glass3d", "studio3d", "imaging", "lineart"] as const;
export type AssetRender = (typeof ASSET_RENDERS)[number];

// ─── the deck ──────────────────────────────────────────────────────────────

/** The slide's own coordinates: every template, every pen stroke lives in them, whatever the screen. */
export const STAGE_WIDTH = 1280;
export const STAGE_HEIGHT = 720;

export const MIN_SLIDES = 12;
export const MAX_SLIDES = 22;
/** Distinct templates / slides, at least. */
export const MIN_DISTINCT_RATIO = 0.65;

export const FILIERES = ["medecine", "dentaire", "pharmacie"] as const;
export type Filiere = (typeof FILIERES)[number];

export const CURSUS_STAGES = ["preclinique", "clinique"] as const;
export type CursusStage = (typeof CURSUS_STAGES)[number];

export const MEDIA_POSITIONS = ["left", "right", "top", "bottom", "center"] as const;
export type MediaPosition = (typeof MEDIA_POSITIONS)[number];

export const SURFACE_STYLES = ["glow_frame", "left_accent", "minimalist", "split_pane"] as const;
export type SurfaceStyle = (typeof SURFACE_STYLES)[number];

/** Accents, all read on SLIDE_BG. `rgb` is the same colour for translucent fills. */
export const ACCENT_PALETTES = {
  cyan: { accent: "#6FDCF0", soft: "#C9F4FB", rgb: "111 220 240" },
  sky: { accent: "#7DC8FF", soft: "#CFEAFF", rgb: "125 200 255" },
  indigo: { accent: "#A9B8FF", soft: "#DEE4FF", rgb: "169 184 255" },
  violet: { accent: "#C7B3FF", soft: "#E8DFFF", rgb: "199 179 255" },
  rose: { accent: "#FF9DB8", soft: "#FFD9E4", rgb: "255 157 184" },
  coral: { accent: "#FF9484", soft: "#FFD6CF", rgb: "255 148 132" },
  orange: { accent: "#FFB26B", soft: "#FFE1C2", rgb: "255 178 107" },
  amber: { accent: "#F9CF5C", soft: "#FDEBB8", rgb: "249 207 92" },
  lime: { accent: "#C3E86A", soft: "#E7F6C1", rgb: "195 232 106" },
  mint: { accent: "#7FE8B4", soft: "#CCF7E0", rgb: "127 232 180" },
  teal: { accent: "#5FE0CF", soft: "#C2F5EE", rgb: "95 224 207" },
} as const;
export type AccentPalette = keyof typeof ACCENT_PALETTES;
export const ACCENT_PALETTE_IDS = Object.keys(ACCENT_PALETTES) as [AccentPalette, ...AccentPalette[]];

interface DisciplineInfo {
  filiere: Filiere | "commun";
  palette: AccentPalette;
  label: Record<SlidesLanguage, string>;
}

const discipline = (filiere: DisciplineInfo["filiere"], palette: AccentPalette, fr: string, en: string, ar: string): DisciplineInfo => ({ filiere, palette, label: { fr, en, ar } });

/** The programme's disciplines: preclinical, clinical, dental, pharmacy. The accent follows the discipline, never the model. */
export const DISCIPLINES = {
  // Preclinical (common trunk)
  anatomie: discipline("commun", "cyan", "Anatomie", "Anatomy", "التشريح"),
  histologie: discipline("commun", "rose", "Histologie", "Histology", "علم الأنسجة"),
  embryologie: discipline("commun", "orange", "Embryologie", "Embryology", "علم الأجنة"),
  biochimie: discipline("commun", "mint", "Biochimie", "Biochemistry", "الكيمياء الحيوية"),
  biophysique: discipline("commun", "indigo", "Biophysique", "Biophysics", "الفيزياء الحيوية"),
  physiologie: discipline("commun", "teal", "Physiologie", "Physiology", "الفيزيولوجيا"),
  genetique: discipline("commun", "violet", "Génétique", "Genetics", "علم الوراثة"),
  microbiologie: discipline("commun", "lime", "Microbiologie", "Microbiology", "علم الأحياء الدقيقة"),
  immunologie: discipline("commun", "indigo", "Immunologie", "Immunology", "علم المناعة"),
  anatomopathologie: discipline("commun", "rose", "Anatomie pathologique", "Pathology", "التشريح المرضي"),
  pharmacologie: discipline("commun", "mint", "Pharmacologie générale", "General pharmacology", "علم الأدوية العام"),
  // Clinical
  cardiologie: discipline("medecine", "coral", "Cardiologie", "Cardiology", "أمراض القلب"),
  pneumologie: discipline("medecine", "sky", "Pneumologie", "Pulmonology", "أمراض الرئة"),
  infectiologie: discipline("medecine", "lime", "Infectiologie", "Infectious diseases", "الأمراض المعدية"),
  neurologie: discipline("medecine", "violet", "Neurologie", "Neurology", "أمراض الأعصاب"),
  psychiatrie: discipline("medecine", "indigo", "Psychiatrie", "Psychiatry", "الطب النفسي"),
  radiologie: discipline("medecine", "cyan", "Radiologie", "Radiology", "الأشعة"),
  hematologie: discipline("medecine", "rose", "Hématologie", "Hematology", "أمراض الدم"),
  oncologie: discipline("medecine", "violet", "Oncologie", "Oncology", "علم الأورام"),
  gastroenterologie: discipline("medecine", "amber", "Gastro-entérologie", "Gastroenterology", "أمراض الجهاز الهضمي"),
  endocrinologie: discipline("medecine", "orange", "Endocrinologie", "Endocrinology", "أمراض الغدد الصماء"),
  nephrologie: discipline("medecine", "teal", "Néphrologie & urologie", "Nephrology & urology", "أمراض الكلى والمسالك"),
  rhumatologie: discipline("medecine", "sky", "Rhumatologie & orthopédie", "Rheumatology & orthopaedics", "أمراض المفاصل والعظام"),
  dermatologie: discipline("medecine", "rose", "Dermatologie", "Dermatology", "الأمراض الجلدية"),
  ophtalmologie: discipline("medecine", "cyan", "Ophtalmologie", "Ophthalmology", "طب العيون"),
  orl: discipline("medecine", "teal", "ORL", "ENT", "أنف أذن حنجرة"),
  pediatrie: discipline("medecine", "amber", "Pédiatrie", "Paediatrics", "طب الأطفال"),
  gynecologie: discipline("medecine", "rose", "Gynécologie-obstétrique", "Obstetrics & gynaecology", "أمراض النساء والتوليد"),
  chirurgie: discipline("medecine", "teal", "Chirurgie", "Surgery", "الجراحة"),
  urgences: discipline("medecine", "coral", "Urgences & réanimation", "Emergency & critical care", "الاستعجالات والإنعاش"),
  medecine_interne: discipline("medecine", "sky", "Médecine interne", "Internal medicine", "الطب الباطني"),
  sante_publique: discipline("medecine", "mint", "Santé publique & épidémiologie", "Public health & epidemiology", "الصحة العمومية"),
  medecine_legale: discipline("medecine", "indigo", "Médecine légale & du travail", "Forensic & occupational medicine", "الطب الشرعي والعمل"),
  // Dental
  anatomie_dentaire: discipline("dentaire", "cyan", "Anatomie dentaire & maxillo-faciale", "Dental & maxillofacial anatomy", "تشريح الأسنان والفكين"),
  odontologie_conservatrice: discipline("dentaire", "teal", "Odontologie conservatrice", "Conservative dentistry", "طب الأسنان التحفظي"),
  endodontie: discipline("dentaire", "amber", "Endodontie", "Endodontics", "علاج لب الأسنان"),
  parodontologie: discipline("dentaire", "rose", "Parodontologie", "Periodontology", "أمراض اللثة"),
  prothese: discipline("dentaire", "sky", "Prothèse dentaire", "Prosthodontics", "تعويضات الأسنان"),
  odf: discipline("dentaire", "violet", "ODF (orthodontie)", "Orthodontics", "تقويم الأسنان"),
  pathologie_buccale: discipline("dentaire", "coral", "Pathologie & chirurgie buccales", "Oral pathology & surgery", "أمراض وجراحة الفم"),
  // Pharmacy
  pharmacologie_adme: discipline("pharmacie", "mint", "Pharmacologie & ADME", "Pharmacology & ADME", "علم الأدوية والحركية الدوائية"),
  chimie_therapeutique: discipline("pharmacie", "teal", "Chimie thérapeutique", "Medicinal chemistry", "الكيمياء العلاجية"),
  galenique: discipline("pharmacie", "amber", "Pharmacie galénique", "Pharmaceutics", "الصيدلة الجالينوسية"),
  toxicologie: discipline("pharmacie", "orange", "Toxicologie", "Toxicology", "علم السموم"),
  pharmacognosie: discipline("pharmacie", "lime", "Pharmacognosie", "Pharmacognosy", "علم العقاقير"),
  biologie_clinique: discipline("pharmacie", "rose", "Biologie clinique", "Clinical laboratory science", "البيولوجيا السريرية"),
  // Anything else of the programme
  autre: discipline("commun", "cyan", "Sciences de la santé", "Health sciences", "علوم الصحة"),
} as const satisfies Record<string, DisciplineInfo>;

export type DisciplineId = keyof typeof DISCIPLINES;
export const DISCIPLINE_IDS = Object.keys(DISCIPLINES) as [DisciplineId, ...DisciplineId[]];

export const FILIERE_LABELS: Record<Filiere, Record<SlidesLanguage, string>> = {
  medecine: { fr: "Médecine", en: "Medicine", ar: "الطب" },
  dentaire: { fr: "Médecine dentaire", en: "Dental medicine", ar: "طب الأسنان" },
  pharmacie: { fr: "Pharmacie", en: "Pharmacy", ar: "الصيدلة" },
};

export const directionOf = (language: SlidesLanguage): "ltr" | "rtl" => (language === "ar" ? "rtl" : "ltr");
