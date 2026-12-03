/**
 * Observation médicale — getting the written observation out of the app:
 * the clipboard (formatted for Word / Google Docs, plain text elsewhere), a
 * PDF through the print dialog, and an editable Word file. The student's own
 * observation is theirs to keep: these are explicit buttons, unlike course
 * content, which stays behind the app's copy and print deterrents.
 *
 * Print runs inside an isolated, hidden iframe (the same technique as
 * lib/assistant-export.ts): the app's own stylesheet hides the whole page
 * from print, the iframe's document has only the observation and its print
 * stylesheet.
 */

import { blocksToHtml, blocksToPlain, escapeHtml, parseMarkdown } from "./markdown";

export interface ExportMeta {
  /** "Observation médicale — Cardiologie" */
  title: string;
  /** Used in the file name: "Observation-Cardiologie-2026-12-03.doc". */
  fileStem: string;
}

const DOCUMENT_CSS = `
  @page { size: A4; margin: 18mm 17mm 20mm; }
  * { box-sizing: border-box; }
  html { -webkit-text-size-adjust: 100%; }
  body { margin: 0; font-family: "Times New Roman", Times, Georgia, serif; font-size: 11.5pt; line-height: 1.5; color: #111827; }
  h1 { font-size: 18pt; text-align: center; margin: 0 0 4pt; letter-spacing: 0.02em; text-transform: uppercase; }
  p.meta { text-align: center; font-size: 10pt; color: #374151; margin: 0 0 14pt; padding-bottom: 8pt; border-bottom: 1.5pt solid #0c4a6e; }
  h2 { font-size: 12pt; text-transform: uppercase; letter-spacing: 0.06em; color: #0c4a6e; margin: 14pt 0 5pt; padding-bottom: 2pt; border-bottom: 0.75pt solid #94a3b8; page-break-after: avoid; break-after: avoid; }
  h3 { font-size: 11.5pt; font-style: italic; margin: 9pt 0 3pt; page-break-after: avoid; break-after: avoid; }
  p { margin: 0 0 5pt; text-align: justify; }
  ul, ol { margin: 0 0 6pt; padding-left: 18pt; }
  li { margin: 0 0 2pt; }
  mark { background: #fef3c7; color: #92400e; font-weight: bold; padding: 0 2pt; }
  hr { border: 0; border-top: 0.75pt solid #94a3b8; margin: 10pt 0; }
  footer { margin-top: 18pt; padding-top: 6pt; border-top: 0.5pt solid #cbd5e1; font-family: Arial, Helvetica, sans-serif; font-size: 7.5pt; color: #6b7280; text-align: center; }
`;

function documentHtml(markdown: string, meta: ExportMeta, options: { footer: boolean }): string {
  const body = blocksToHtml(parseMarkdown(markdown));
  const footer = options.footer ? "<footer>Rédigée avec MedArt AI à partir des données recueillies par l'étudiant — à relire et à valider avec l'encadrant.</footer>" : "";
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${escapeHtml(meta.title)}</title><style>${DOCUMENT_CSS}</style></head><body><main>${body}</main>${footer}</body></html>`;
}

/** Formatted for Word / Google Docs when the browser can, plain text otherwise. */
export async function copyObservation(markdown: string): Promise<void> {
  const blocks = parseMarkdown(markdown);
  const plain = blocksToPlain(blocks);
  const html = `<div style="font-family:'Times New Roman',serif;font-size:12pt">${blocksToHtml(blocks)}</div>`;
  if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([plain], { type: "text/plain" }),
        }),
      ]);
      return;
    } catch {
      // Some browsers refuse rich clipboard items: plain text below.
    }
  }
  if (!navigator.clipboard?.writeText) throw new Error("Copie indisponible sur ce navigateur.");
  await navigator.clipboard.writeText(plain);
}

export function printObservation(markdown: string, meta: ExportMeta): Promise<void> {
  const html = documentHtml(markdown, meta, { footer: true });
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none;";
    const cleanup = () => window.setTimeout(() => frame.remove(), 1000);
    frame.onload = async () => {
      const frameWindow = frame.contentWindow;
      if (!frameWindow) {
        cleanup();
        reject(new Error("Impossible de préparer le document."));
        return;
      }
      try {
        await frameWindow.document.fonts?.ready;
        frameWindow.addEventListener("afterprint", cleanup, { once: true });
        frameWindow.focus();
        frameWindow.print();
        // Some browsers never fire afterprint for a cancelled dialog.
        window.setTimeout(cleanup, 120_000);
        resolve();
      } catch (error) {
        cleanup();
        reject(error instanceof Error ? error : new Error("L'export a échoué."));
      }
    };
    frame.srcdoc = html;
    document.body.appendChild(frame);
  });
}

/** An HTML document saved as .doc: Word, LibreOffice and Google Docs open it as an editable document. */
export function downloadWord(markdown: string, meta: ExportMeta): void {
  const html = documentHtml(markdown, meta, { footer: false }).replace(
    "<html lang=\"fr\">",
    '<html lang="fr" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">'
  );
  // The BOM makes Word read the file as UTF-8 (accents intact).
  const blob = new Blob(["﻿", html], { type: "application/msword" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${meta.fileStem}.doc`;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** "Observation-Cardiologie-2026-12-03" — ASCII only, safe on every file system. */
export function fileStemFor(terrainName: string, date = new Date()): string {
  const name = terrainName
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const pad = (n: number) => String(n).padStart(2, "0");
  return `Observation-${name}-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
