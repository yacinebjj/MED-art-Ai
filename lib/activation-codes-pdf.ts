import type { jsPDF } from "jspdf";
import { formatDZD } from "@/lib/pricing";
import {
  ACTIVATION_PLAN_IDS,
  ACTIVATION_PLAN_LABELS,
  SINGLE_PLAN_IDS,
  activationLink,
  activationPlanMonths,
  activationPlanPrice,
  packPlace,
  packSize,
  type ActivationBatchView,
  type ActivationCodeStatus,
  type ActivationCodeView,
  type ActivationPlanId,
} from "@/lib/activation-codes";

/**
 * The partner's sheet of a batch (admin desk): a real A4 PDF drawn in the
 * browser from the codes the database returns. A cover (summary, how it
 * works, security, handover signatures), then one numbered section per plan
 * (1–30), the codes in a bold monospace face and a handwritten follow-up
 * column for the merchant. Nothing is stored: the file only exists on the
 * admin's machine. Also the CSV export of the same batch, and its tickets to
 * cut out: one per code still on sale, with a QR that opens the subscription
 * page with the code already typed.
 */

type RGB = readonly [number, number, number];

const INK: RGB = [15, 23, 42];
const MUTED: RGB = [100, 116, 139];
const RULE: RGB = [203, 213, 225];
const ZEBRA: RGB = [246, 248, 251];
const WHITE: RGB = [255, 255, 255];
const EMERALD: RGB = [5, 150, 105];
const ROSE: RGB = [225, 29, 72];
const PLAN_COLOR: Record<ActivationPlanId, RGB> = {
  individual_monthly: [8, 145, 178],
  individual_quad: [124, 58, 237],
  individual_annual: [217, 119, 6],
  group_monthly: [37, 99, 235],
  group_quad: [79, 70, 229],
  group_annual: [30, 64, 175],
  promo_monthly: [13, 148, 136],
  promo_quad: [4, 120, 87],
  promo_annual: [22, 101, 52],
};
const PLAN_TINT: Record<ActivationPlanId, RGB> = {
  individual_monthly: [236, 254, 255],
  individual_quad: [245, 243, 255],
  individual_annual: [255, 251, 235],
  group_monthly: [239, 246, 255],
  group_quad: [238, 242, 255],
  group_annual: [239, 246, 255],
  promo_monthly: [240, 253, 250],
  promo_quad: [236, 253, 245],
  promo_annual: [240, 253, 244],
};

/** The address printed on the tickets and in their QR: the public site, wherever the admin opened the desk from. */
const SITE = "https://www.medartai.com";

const PAGE_W = 210;
const M = 12;
const W = PAGE_W - 2 * M;
const ROWS_PER_PAGE = 30;
const ROW_H = 7.3;
const COLS = [
  { title: "N°", w: 10 },
  { title: "Code d'activation", w: 56 },
  { title: "Formule · Prix", w: 32 },
  { title: "Vendu le", w: 24 },
  { title: "Nom de l'étudiant", w: 44 },
  { title: "Visa", w: 20 },
] as const;

interface Section {
  plan: ActivationPlanId;
  codes: ActivationCodeView[];
}

function sectionsOf(codes: ActivationCodeView[]): Section[] {
  return ACTIVATION_PLAN_IDS.map((plan) => ({ plan, codes: codes.filter((code) => code.plan === plan).sort((a, b) => a.seq - b.seq) })).filter((section) => section.codes.length > 0);
}

/** The PDF's built-in fonts only know Latin-1: typographic signs mapped, any other character replaced. */
function latin1(text: string): string {
  return text
    .replace(/[    ]/g, " ")
    .replace(/[‐-―−]/g, "-")
    .replace(/[‘’‚′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/…/g, "...")
    .replace(/[^\x20-\x7E -ÿ]/g, "?");
}

function money(amount: number): string {
  return latin1(formatDZD(amount));
}

function day(iso: string | null): string {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString("fr-FR") : "-";
}

function fill(doc: jsPDF, c: RGB) {
  doc.setFillColor(c[0], c[1], c[2]);
}
function stroke(doc: jsPDF, c: RGB) {
  doc.setDrawColor(c[0], c[1], c[2]);
}
function ink(doc: jsPDF, c: RGB) {
  doc.setTextColor(c[0], c[1], c[2]);
}
function font(doc: jsPDF, style: "normal" | "bold", size: number, family: "helvetica" | "courier" = "helvetica") {
  doc.setFont(family, style);
  doc.setFontSize(size);
}

/** One line at most `max` mm wide (ellipsis), in the current font. */
function fit(doc: jsPDF, text: string, max: number): string {
  let out = latin1(text);
  if (doc.getTextWidth(out) <= max) return out;
  while (out.length > 1 && doc.getTextWidth(`${out}...`) > max) out = out.slice(0, -1);
  return `${out.trimEnd()}...`;
}

function wrap(doc: jsPDF, text: string, max: number): string[] {
  return doc.splitTextToSize(latin1(text), max) as string[];
}

function brand(doc: jsPDF, right: string) {
  font(doc, "bold", 15);
  ink(doc, INK);
  doc.text("MedArt", M, 16);
  ink(doc, PLAN_COLOR.individual_monthly);
  doc.text("AI", M + doc.getTextWidth("MedArt "), 16);
  font(doc, "normal", 8.5);
  ink(doc, MUTED);
  doc.text(fit(doc, right, W - 45), PAGE_W - M, 16, { align: "right" });
  const segment = W / SINGLE_PLAN_IDS.length;
  SINGLE_PLAN_IDS.forEach((plan, i) => {
    fill(doc, PLAN_COLOR[plan]);
    doc.rect(M + i * segment, 19.5, segment, 0.9, "F");
  });
}

function cover(doc: jsPDF, batch: ActivationBatchView, sections: Section[], site: string, printedAt: Date) {
  brand(doc, "Fiche partenaire - codes d'activation");
  font(doc, "bold", 8.5);
  ink(doc, PLAN_COLOR.individual_quad);
  doc.text("LOT DE CODES D'ACTIVATION", M, 33);
  font(doc, "bold", 24);
  ink(doc, INK);
  doc.text(fit(doc, batch.name, W), M, 44);
  font(doc, "normal", 12);
  ink(doc, MUTED);
  doc.text(fit(doc, `Partenaire : ${batch.partner}`, W), M, 52);

  const total = sections.reduce((n, section) => n + section.codes.length, 0);
  const value = sections.reduce((n, section) => n + section.codes.length * activationPlanPrice(section.plan), 0);
  const cards: [string, string][] = [
    ["Créé le", day(batch.createdAt)],
    ["Imprimé le", `${printedAt.toLocaleDateString("fr-FR")} ${printedAt.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`],
    ["Codes", String(total)],
    ["Valeur de vente", money(value)],
  ];
  const gap = 4;
  const cardW = (W - gap * 3) / 4;
  cards.forEach(([label, text], i) => {
    const x = M + i * (cardW + gap);
    fill(doc, ZEBRA);
    stroke(doc, RULE);
    doc.setLineWidth(0.2);
    doc.roundedRect(x, 59, cardW, 17, 2, 2, "FD");
    font(doc, "bold", 7);
    ink(doc, MUTED);
    doc.text(latin1(label.toUpperCase()), x + 4, 65);
    font(doc, "bold", 11.5);
    ink(doc, INK);
    doc.text(fit(doc, text, cardW - 8), x + 4, 72);
  });

  let y = 89;
  font(doc, "bold", 12);
  ink(doc, INK);
  doc.text("Récapitulatif", M, y);
  y += 3.5;
  const widths = [20, 54, 24, 32, 20, 36];
  const right = (i: number) => i >= 3;
  const cellX = (i: number) => M + widths.slice(0, i).reduce((a, b) => a + b, 0);
  const cell = (text: string, i: number, at: number) => doc.text(text, right(i) ? cellX(i) + (widths[i] ?? 0) - 3 : cellX(i) + 3, at, right(i) ? { align: "right" } : undefined);
  fill(doc, INK);
  doc.rect(M, y, W, 8, "F");
  font(doc, "bold", 8);
  ink(doc, WHITE);
  ["Section", "Formule", "Durée", "Prix unitaire", "Codes", "Valeur"].forEach((head, i) => cell(latin1(head), i, y + 5.3));
  y += 8;
  const rowH = sections.length > 3 ? 6.5 : 9;
  sections.forEach((section, index) => {
    if (index % 2 === 1) {
      fill(doc, ZEBRA);
      doc.rect(M, y, W, rowH, "F");
    }
    const price = activationPlanPrice(section.plan);
    [String(index + 1), ACTIVATION_PLAN_LABELS[section.plan].fr, `${activationPlanMonths(section.plan)} mois`, money(price), String(section.codes.length), money(price * section.codes.length)].forEach((text, i) => {
      font(doc, i === 1 || i === 0 ? "bold" : "normal", 9.5);
      ink(doc, i === 0 ? PLAN_COLOR[section.plan] : INK);
      cell(latin1(text), i, y + rowH / 2 + 1.5);
    });
    y += rowH;
  });
  stroke(doc, INK);
  doc.setLineWidth(0.4);
  doc.line(M, y, M + W, y);
  font(doc, "bold", 10);
  ink(doc, INK);
  cell("Total", 0, y + 6);
  cell(String(total), 4, y + 6);
  cell(money(value), 5, y + 6);
  y += 17;

  font(doc, "bold", 12);
  doc.text("Mode d'emploi", M, y);
  y += 7.5;
  const choices = SINGLE_PLAN_IDS.map((plan) => ACTIVATION_PLAN_LABELS[plan].fr.replace(/^Individuel /, "").toLowerCase());
  const steps = [
    `L'étudiant paie en espèces le prix de la formule qu'il choisit : ${choices.slice(0, -1).join(", ")} ou ${choices[choices.length - 1] ?? ""}.`,
    "Remettez-lui le premier code libre de la section correspondante, puis notez la date et son nom dans la colonne de suivi.",
    `Il saisit le code sur ${site}, menu Abonnement : son abonnement s'active immédiatement (prolongé s'il en avait déjà un).`,
  ];
  if (sections.some((section) => packSize(section.plan) > 1)) {
    steps.push("Pack de groupe : il se vend entier et se paie en une fois (5 ou 10 tickets). Chaque ami active son ticket sur son propre compte ; un même compte ne peut pas en utiliser deux.");
  }
  steps.forEach((step, i) => {
    fill(doc, PLAN_COLOR[SINGLE_PLAN_IDS[i % SINGLE_PLAN_IDS.length] ?? "individual_monthly"]);
    doc.circle(M + 3.5, y - 1.3, 3.4, "F");
    font(doc, "bold", 9);
    ink(doc, WHITE);
    doc.text(String(i + 1), M + 3.5, y - 1.3, { align: "center", baseline: "middle" });
    font(doc, "normal", 10);
    ink(doc, INK);
    const lines = wrap(doc, step, W - 12);
    doc.text(lines, M + 11, y);
    y += Math.max(9, lines.length * 4.6 + 4.4);
  });

  y += 1;
  font(doc, "normal", 9);
  const notes = [
    "Chaque code ne fonctionne qu'une seule fois et se lie au compte de l'étudiant qui l'active.",
    "Conservez cette fiche en lieu sûr : ne la photographiez pas et ne la laissez pas sans surveillance.",
    "Code perdu, volé ou litige : prévenez MedArt AI, le code ou le lot entier peut être désactivé à distance.",
  ].map((note) => wrap(doc, `-  ${note}`, W - 10));
  const boxH = 10 + notes.reduce((n, lines) => n + lines.length * 4.3, 0);
  fill(doc, [255, 241, 242]);
  stroke(doc, [254, 205, 211]);
  doc.setLineWidth(0.3);
  doc.roundedRect(M, y, W, boxH, 2.5, 2.5, "FD");
  font(doc, "bold", 8.5);
  ink(doc, ROSE);
  doc.text("SÉCURITÉ", M + 5, y + 6);
  font(doc, "normal", 9);
  ink(doc, INK);
  let noteY = y + 11.5;
  notes.forEach((lines) => {
    doc.text(lines, M + 5, noteY);
    noteY += lines.length * 4.3;
  });
  y += boxH + 8;

  // No room left under the sections of a large batch: the signatures take the next page.
  if (y > 240) {
    doc.addPage();
    brand(doc, `${batch.partner} - ${batch.name}`);
    y = 30;
  }
  const half = (W - 6) / 2;
  const top = Math.min(y, 236);
  [
    { title: "Remis par MedArt AI", fields: ["Nom", "Date", "Signature"] },
    { title: `Reçu par ${batch.partner}`, fields: ["Nom", "Date", "Signature et cachet"] },
  ].forEach((box, i) => {
    const x = M + i * (half + 6);
    stroke(doc, RULE);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, top, half, 36, 2.5, 2.5, "S");
    font(doc, "bold", 9);
    ink(doc, INK);
    doc.text(fit(doc, box.title, half - 8), x + 4, top + 6.5);
    box.fields.forEach((label, j) => {
      const fy = top + 15 + j * 8;
      font(doc, "normal", 8);
      ink(doc, MUTED);
      doc.text(latin1(label), x + 4, fy);
      stroke(doc, RULE);
      doc.setLineDashPattern([0.8, 0.8], 0);
      doc.line(x + 6 + doc.getTextWidth(latin1(label)), fy + 0.6, x + half - 4, fy + 0.6);
      doc.setLineDashPattern([], 0);
    });
  });
}

function statusMark(status: ActivationCodeStatus, redeemedAt: string | null): string | null {
  if (status === "redeemed") return `ACTIVÉ LE ${day(redeemedAt)}`;
  if (status === "revoked") return "RÉVOQUÉ";
  return null;
}

function sectionPage(doc: jsPDF, batch: ActivationBatchView, section: Section, index: number, count: number, start: number) {
  const { plan } = section;
  const color = PLAN_COLOR[plan];
  const price = activationPlanPrice(plan);
  const size = packSize(plan);
  const rows = section.codes.slice(start, start + ROWS_PER_PAGE);
  brand(doc, `${batch.partner} - ${batch.name}`);

  fill(doc, PLAN_TINT[plan]);
  doc.roundedRect(M, 25, W, 18, 2.5, 2.5, "F");
  fill(doc, color);
  doc.roundedRect(M + 3, 28, 1.6, 12, 0.8, 0.8, "F");
  font(doc, "bold", 8);
  ink(doc, color);
  doc.text(`SECTION ${index + 1} / ${count}${start > 0 ? "  (SUITE)" : ""}`, M + 8, 31);
  font(doc, "bold", 16);
  ink(doc, INK);
  doc.text(latin1(ACTIVATION_PLAN_LABELS[plan].fr), M + 8, 39);
  font(doc, "normal", 7.5);
  ink(doc, MUTED);
  doc.text(latin1(`${size > 1 ? `PRIX DU PACK DE ${size}` : "PRIX DE VENTE"} · ${activationPlanMonths(plan)} MOIS D'ACCÈS · CODES ${start + 1} À ${start + rows.length}`), PAGE_W - M - 5, 31, { align: "right" });
  font(doc, "bold", 16);
  ink(doc, color);
  doc.text(size > 1 ? `${size} x ${money(price)} = ${money(price * size)}` : money(price), PAGE_W - M - 5, 39, { align: "right" });

  const followX = M + COLS[0].w + COLS[1].w + COLS[2].w;
  font(doc, "bold", 6.5);
  ink(doc, MUTED);
  doc.text("SUIVI MANUSCRIT DU COMMERÇANT", followX + 1.5, 47.6);
  const headY = 49;
  fill(doc, INK);
  doc.rect(M, headY, W, 7, "F");
  font(doc, "bold", 7.5);
  ink(doc, WHITE);
  let x = M;
  COLS.forEach((col) => {
    doc.text(latin1(col.title), x + 2, headY + 4.6);
    x += col.w;
  });

  const top = headY + 7;
  rows.forEach((code, i) => {
    const y = top + i * ROW_H;
    const mid = y + ROW_H / 2;
    if (i % 2 === 1) {
      fill(doc, ZEBRA);
      doc.rect(M, y, W, ROW_H, "F");
    }
    font(doc, "bold", 9);
    ink(doc, color);
    doc.text(String(code.seq), M + COLS[0].w / 2, mid, { align: "center", baseline: "middle" });
    font(doc, "bold", 12.5, "courier");
    ink(doc, code.status === "available" ? INK : MUTED);
    const codeX = M + COLS[0].w + 2.5;
    doc.text(code.code, codeX, mid, { baseline: "middle" });
    if (code.status === "revoked") {
      stroke(doc, ROSE);
      doc.setLineWidth(0.35);
      doc.line(codeX, mid, codeX + doc.getTextWidth(code.code), mid);
    }
    const planX = M + COLS[0].w + COLS[1].w + 2;
    const mark = statusMark(code.status, code.redeemedAt);
    font(doc, mark ? "bold" : "normal", mark ? 7 : 7.5);
    ink(doc, mark ? (code.status === "redeemed" ? EMERALD : ROSE) : MUTED);
    const { pack, place } = packPlace(plan, code.seq);
    doc.text(latin1(mark ?? (size > 1 ? `Pack ${pack} · ticket ${place}/${size}` : `${ACTIVATION_PLAN_LABELS[plan].short} · ${money(price)}`)), planX, mid, { baseline: "middle" });
  });

  const bottom = top + rows.length * ROW_H;
  stroke(doc, RULE);
  doc.setLineWidth(0.15);
  for (let i = 0; i <= rows.length; i += 1) doc.line(M, top + i * ROW_H, M + W, top + i * ROW_H);
  if (size > 1) {
    // Where one pack ends and the next begins.
    stroke(doc, color);
    doc.setLineWidth(0.5);
    for (let i = size; i < rows.length; i += size) doc.line(M, top + i * ROW_H, M + W, top + i * ROW_H);
    stroke(doc, RULE);
    doc.setLineWidth(0.15);
  }
  x = M;
  COLS.forEach((col) => {
    doc.line(x, top, x, bottom);
    x += col.w;
  });
  doc.line(M + W, top, M + W, bottom);
}

function footer(doc: jsPDF, page: number, pages: number, batch: ActivationBatchView, site: string) {
  stroke(doc, RULE);
  doc.setLineWidth(0.2);
  doc.line(M, 278, M + W, 278);
  font(doc, "normal", 7);
  ink(doc, MUTED);
  const help = `Étudiant : sur ${site}, menu Abonnement, saisissez le code dans « Tu as un code d'activation ? » : l'abonnement démarre aussitôt. Commerçant : un code par paiement encaissé, noté au moment de la vente. Usage unique ; code perdu ou volé : prévenez MedArt AI, il sera désactivé.`;
  doc.text(wrap(doc, help, W).slice(0, 3), M, 281.6);
  font(doc, "bold", 7);
  ink(doc, INK);
  doc.text(fit(doc, `Document confidentiel - ${batch.name} - ${batch.partner}`, W - 30), M, 292);
  doc.text(`Page ${page} / ${pages}`, PAGE_W - M, 292, { align: "right" });
}

export async function buildBatchPdf(batch: ActivationBatchView, codes: ActivationCodeView[], site: string): Promise<jsPDF> {
  const { jsPDF: JsPdf } = await import("jspdf");
  const doc = new JsPdf({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
  const sections = sectionsOf(codes);
  const host = latin1(site || "MedArt AI");
  doc.setProperties({ title: latin1(`MedArt AI - ${batch.name} - ${batch.partner}`), subject: "Codes d'activation", author: "MedArt AI", creator: "MedArt AI" });
  cover(doc, batch, sections, host, new Date());
  sections.forEach((section, index) => {
    for (let start = 0; start < section.codes.length; start += ROWS_PER_PAGE) {
      doc.addPage();
      sectionPage(doc, batch, section, index, sections.length, start);
    }
  });
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    footer(doc, page, pages, batch, host);
  }
  return doc;
}

function fileBase(batch: ActivationBatchView): string {
  const slug = `${batch.partner}-${batch.name}`
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70);
  return `MedArt-codes-${slug || "lot"}`;
}

export async function downloadBatchPdf(batch: ActivationBatchView, codes: ActivationCodeView[], site: string): Promise<void> {
  (await buildBatchPdf(batch, codes, site)).save(`${fileBase(batch)}.pdf`);
}

/** Opens the sheet with the print dialog, in `target` (opened on the click, so no pop-up blocker) or a new tab. */
export async function printBatchPdf(batch: ActivationBatchView, codes: ActivationCodeView[], site: string, target: Window | null): Promise<void> {
  const doc = await buildBatchPdf(batch, codes, site);
  doc.autoPrint();
  const url = URL.createObjectURL(doc.output("blob"));
  if (target && !target.closed) target.location.href = url;
  else window.open(url, "_blank");
  window.setTimeout(() => URL.revokeObjectURL(url), 120_000);
}

// ── Tickets to cut out ──────────────────────────────────────────────────────

/** 10 a page (2 × 5): a pack of 5 is one column, a pack of 10 the whole page. */
const TICKET_W = 93;
const TICKET_H = 53;
const TICKET_ROWS = 5;
const TICKETS_PER_PAGE = 2 * TICKET_ROWS;
const QR_SIDE = 31;

/** The modules of a QR code, row by row (true = dark). Level M: still read with 15 % of it stained or torn. */
export async function qrMatrix(text: string): Promise<boolean[][]> {
  const { default: qrcode } = await import("qrcode-generator");
  const qr = qrcode(0, "M");
  qr.addData(text, "Byte");
  qr.make();
  const size = qr.getModuleCount();
  return Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, col) => qr.isDark(row, col)));
}

/** Drawn as black bars, with the 4 empty modules a reader needs all around. */
function drawQr(doc: jsPDF, matrix: boolean[][], x: number, y: number, side: number) {
  const unit = side / (matrix.length + 8);
  fill(doc, WHITE);
  doc.rect(x, y, side, side, "F");
  fill(doc, [0, 0, 0]);
  matrix.forEach((row, r) => {
    for (let from = 0; from < row.length; from += 1) {
      if (!row[from]) continue;
      let to = from;
      while (row[to + 1]) to += 1;
      // A hair taller than its row, so that no white line shows between two of them.
      doc.rect(x + (from + 4) * unit, y + (r + 4) * unit, (to - from + 1) * unit, unit * 1.04, "F");
      from = to;
    }
  });
}

function drawTicket(doc: jsPDF, code: ActivationCodeView, matrix: boolean[][], x: number, y: number) {
  const { plan } = code;
  const color = PLAN_COLOR[plan];
  const size = packSize(plan);
  const left = x + 5;
  const room = TICKET_W - QR_SIDE - 11;
  fill(doc, color);
  doc.rect(x, y, 1.8, TICKET_H, "F");

  font(doc, "bold", 11);
  ink(doc, INK);
  doc.text("MedArt", left, y + 8);
  ink(doc, PLAN_COLOR.individual_monthly);
  doc.text("AI", left + doc.getTextWidth("MedArt "), y + 8);
  font(doc, "bold", 9.5);
  ink(doc, INK);
  doc.text(fit(doc, ACTIVATION_PLAN_LABELS[plan].fr, room), left, y + 15.5);
  font(doc, "bold", 15);
  ink(doc, color);
  doc.text(money(activationPlanPrice(plan)), left, y + 22.5);
  font(doc, "normal", 7);
  ink(doc, MUTED);
  const { pack, place } = packPlace(plan, code.seq);
  doc.text(fit(doc, size > 1 ? `par personne · pack ${pack}, ticket ${place}/${size}` : `${activationPlanMonths(plan)} mois d'accès · ticket n° ${code.seq}`, room), left, y + 27);

  doc.text(["1. Scanne avec ton téléphone", "2. Connecte-toi ou crée ton compte", "3. Touche « Activer »"].map(latin1), left, y + 33, { lineHeightFactor: 1.35 });

  drawQr(doc, matrix, x + TICKET_W - QR_SIDE - 3, y + 4, QR_SIDE);

  fill(doc, PLAN_TINT[plan]);
  doc.roundedRect(left, y + TICKET_H - 11, TICKET_W - 9, 8, 1.5, 1.5, "F");
  font(doc, "bold", 13, "courier");
  ink(doc, INK);
  doc.text(code.code, left + 2.5, y + TICKET_H - 7, { baseline: "middle" });
  font(doc, "normal", 6);
  ink(doc, MUTED);
  doc.text("Usage unique", x + TICKET_W - 6, y + TICKET_H - 7, { align: "right", baseline: "middle" });
}

/** The tickets of a batch, one per code still on sale, 10 a page, each plan on its own pages. Null: no code left to sell. */
export async function buildTicketsPdf(batch: ActivationBatchView, codes: ActivationCodeView[]): Promise<jsPDF | null> {
  const sections = sectionsOf(codes.filter((code) => code.status === "available"));
  if (sections.length === 0) return null;
  const { jsPDF: JsPdf } = await import("jspdf");
  const doc = new JsPdf({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
  doc.setProperties({ title: latin1(`MedArt AI - tickets - ${batch.name} - ${batch.partner}`), subject: "Tickets d'activation", author: "MedArt AI", creator: "MedArt AI" });
  const originY = (297 - TICKET_ROWS * TICKET_H) / 2;
  let blank = true;
  for (const section of sections) {
    // A ticket keeps its place, so that the tickets of a pack stay side by side when some are already sold.
    const pages = new Map<number, ActivationCodeView[]>();
    for (const code of section.codes) {
      const page = Math.floor((code.seq - 1) / TICKETS_PER_PAGE);
      pages.set(page, [...(pages.get(page) ?? []), code]);
    }
    for (const tickets of pages.values()) {
      if (!blank) doc.addPage();
      blank = false;
      for (const code of tickets) {
        const spot = (code.seq - 1) % TICKETS_PER_PAGE;
        const x = M + Math.floor(spot / TICKET_ROWS) * TICKET_W;
        const y = originY + (spot % TICKET_ROWS) * TICKET_H;
        drawTicket(doc, code, await qrMatrix(activationLink(SITE, code.code)), x, y);
      }
      stroke(doc, MUTED);
      doc.setLineWidth(0.15);
      doc.setLineDashPattern([1.2, 1.2], 0);
      for (let row = 0; row <= TICKET_ROWS; row += 1) doc.line(M - 4, originY + row * TICKET_H, M + W + 4, originY + row * TICKET_H);
      for (let col = 0; col <= 2; col += 1) doc.line(M + col * TICKET_W, originY - 4, M + col * TICKET_W, originY + TICKET_ROWS * TICKET_H + 4);
      doc.setLineDashPattern([], 0);
      font(doc, "normal", 7);
      ink(doc, MUTED);
      doc.text(fit(doc, `${ACTIVATION_PLAN_LABELS[section.plan].fr} - ${batch.name} - ${batch.partner}`, W), M, 9);
    }
  }
  return doc;
}

/** False: every code of the batch is already sold or disabled, there is nothing to print. */
export async function downloadTicketsPdf(batch: ActivationBatchView, codes: ActivationCodeView[]): Promise<boolean> {
  const doc = await buildTicketsPdf(batch, codes);
  doc?.save(`${fileBase(batch)}-tickets.pdf`);
  return doc !== null;
}

const STATUS_FR: Record<ActivationCodeStatus, string> = { available: "Disponible", redeemed: "Activé", revoked: "Révoqué" };

/** A spreadsheet cell: separators quoted, and never a formula (a student's name could start with "="). */
function csvCell(value: string): string {
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function local(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString("fr-FR") : "";
}

export function batchCsv(batch: ActivationBatchView, codes: ActivationCodeView[]): string {
  const lines: string[][] = [
    ["Lot", "Partenaire", "Section", "N°", "Code", "Formule", "Durée (mois)", "Prix (DA)", "Statut", "Activé le", "Étudiant", "E-mail", "ID utilisateur", "Adresse IP", "Navigateur", "Fin avant activation", "Fin après activation", "Révoqué le", "Révoqué par", "Motif"],
  ];
  sectionsOf(codes).forEach((section, index) => {
    section.codes.forEach((code) => {
      lines.push([
        batch.name,
        batch.partner,
        String(index + 1),
        String(code.seq),
        code.code,
        ACTIVATION_PLAN_LABELS[code.plan].fr,
        String(activationPlanMonths(code.plan)),
        String(activationPlanPrice(code.plan)),
        STATUS_FR[code.status],
        local(code.redeemedAt),
        code.redeemedName ?? "",
        code.redeemedEmail ?? "",
        code.redeemedBy ?? "",
        code.redeemedIp ?? "",
        code.redeemedUserAgent ?? "",
        local(code.previousPeriodEnd),
        local(code.newPeriodEnd),
        local(code.revokedAt),
        code.revokedBy ?? "",
        code.revokeReason ?? "",
      ]);
    });
  });
  return `﻿${lines.map((line) => line.map(csvCell).join(";")).join("\r\n")}\r\n`;
}

export function downloadBatchCsv(batch: ActivationBatchView, codes: ActivationCodeView[]): void {
  const url = URL.createObjectURL(new Blob([batchCsv(batch, codes)], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${fileBase(batch)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
