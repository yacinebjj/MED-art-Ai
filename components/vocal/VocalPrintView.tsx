"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, Printer } from "lucide-react";
import { VocalMarkdown } from "@/components/vocal/VocalMarkdown";
import { VOCAL_KINDS, type VocalJob } from "@/lib/vocal/shared";

/**
 * Seamless diagonal watermark. The 600×600 tile holds a text lattice rotated
 * -45° whose cells are 300√2 × 100√2: rotated, they become (300,-300) and
 * (100,100), which repeat exactly every 600 px, so the lines run on unbroken
 * from tile to tile. Painted as the page's own background (print-color-adjust:
 * exact): always behind the text, on every printed page.
 */
const WATERMARK = (() => {
  const line = "MedArt AI · MedArt AI · MedArt AI · medartai.com ·";
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><defs>` +
    `<pattern id="m" width="424.2641" height="141.4214" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">` +
    `<text x="6" y="76" font-family="Arial, Helvetica, sans-serif" font-size="15.5" font-weight="700" fill="#0f172a" fill-opacity="0.08">${line}</text>` +
    `</pattern></defs><rect width="600" height="600" fill="url(#m)"/></svg>`;
  return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
})();

const PRINT_CSS = `
@page { size: A4 portrait; margin: 14mm 14mm 16mm; @bottom-center { content: "MedArt AI · medartai.com — Page " counter(page) " / " counter(pages); font: 8pt Arial, sans-serif; color: #94a3b8; } }
#vocal-print-root { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
#vocal-print-root .vocal-md { font-size: 11pt !important; line-height: 1.5 !important; }
#vocal-print-root .vocal-md :is(p, li, td, th, blockquote) { line-height: 1.5 !important; }
#vocal-print-root .vocal-md h1 { font-size: 18pt !important; line-height: 1.3 !important; margin: 0 0 8pt !important; }
#vocal-print-root .vocal-md h2 { font-size: 14.5pt !important; line-height: 1.35 !important; margin: 16pt 0 6pt !important; padding-bottom: 3pt !important; }
#vocal-print-root .vocal-md h3 { font-size: 12pt !important; line-height: 1.4 !important; margin: 11pt 0 4pt !important; }
#vocal-print-root .vocal-md p { margin: 4pt 0 !important; }
#vocal-print-root .vocal-md :is(ul, ol) { margin: 3pt 0 !important; }
#vocal-print-root .vocal-md li + li { margin-top: 2pt !important; }
#vocal-print-root .vocal-md table { font-size: 9.5pt !important; }
#vocal-print-root .vocal-md :is(th, td) { padding: 4pt 6pt !important; }
#vocal-print-root .vocal-md blockquote { margin: 8pt 0 !important; padding: 4pt 10pt !important; }
@media print {
  /* The app hides its pages on print (app/globals.css). This one exists to be printed. */
  html body { display: block !important; }
  html body::after { content: none !important; }
  html, body { background: #fff !important; width: auto !important; }
  body *:not(:has(#vocal-print-root)):not(#vocal-print-root):not(#vocal-print-root *) { display: none !important; }
  .vocal-print-toolbar { display: none !important; }
  #vocal-print-root { width: auto !important; max-width: none !important; margin: 0 !important; padding: 0 !important; box-shadow: none !important; }
  #vocal-print-root :is(h1, h2, h3, h4) { break-after: avoid; page-break-after: avoid; break-inside: avoid; }
  #vocal-print-root :is(table, blockquote, tr) { break-inside: avoid; page-break-inside: avoid; }
}`;

/** /dashboard/vocal-print/[id] — A4 preview of the explanation; "?auto=1" opens the print dialog (Enregistrer en PDF). */
export function VocalPrintView({ id }: { id: string }) {
  const [job, setJob] = useState<VocalJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const printedRef = useRef(false);

  // Phones lay the page out at their own width (≈390 px) and print scales that up: lay it out at true A4 width instead.
  useEffect(() => {
    const meta = document.querySelector('meta[name="viewport"]');
    const previous = meta?.getAttribute("content") ?? null;
    meta?.setAttribute("content", "width=794");
    return () => {
      if (meta && previous) meta.setAttribute("content", previous);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    fetch(`/api/vocal/jobs?id=${encodeURIComponent(id)}`, { cache: "no-store" })
      .then((response) => response.json())
      .then((data: { success?: boolean; job?: VocalJob; error?: string }) => {
        if (!alive) return;
        if (data.success && data.job?.resultMd) setJob(data.job);
        else setError(data.error || "Document introuvable.");
      })
      .catch(() => {
        if (alive) setError("Connexion impossible — réessaie.");
      });
    return () => {
      alive = false;
    };
  }, [id]);

  useEffect(() => {
    if (!job) return;
    document.title = `MedArt AI — ${job.title || "Explication du vocal"}`;
    if (printedRef.current || !new URLSearchParams(window.location.search).has("auto")) return;
    const timer = window.setTimeout(() => {
      printedRef.current = true;
      window.print();
    }, 700);
    return () => window.clearTimeout(timer);
  }, [job]);

  const kind = job ? VOCAL_KINDS.find((item) => item.id === job.kind)?.fr ?? "" : "";
  const date = job ? new Date(job.completedAt || job.createdAt).toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" }) : "";

  return (
    <div className="min-h-screen bg-slate-100 py-6 print:bg-white print:py-0">
      {/* Raw CSS (a constant): as a text child, the server escaped its quotes (&quot;) and hydration failed. */}
      <style dangerouslySetInnerHTML={{ __html: PRINT_CSS }} />
      <div className="vocal-print-toolbar mx-auto mb-4 flex max-w-[210mm] flex-wrap items-center justify-between gap-3 px-4">
        <Link href="/dashboard/vocal" className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-900">
          <ArrowLeft className="h-4 w-4" /> Retour
        </Link>
        <div className="flex items-center gap-3">
          <p className="hidden text-xs text-slate-500 sm:block">Choisis « Enregistrer en PDF » comme imprimante.</p>
          <button
            type="button"
            onClick={() => window.print()}
            disabled={!job}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-bold text-white shadow-lg transition hover:bg-slate-800 disabled:opacity-50"
          >
            <Printer className="h-4 w-4" /> Télécharger le PDF
          </button>
        </div>
      </div>
      <main
        id="vocal-print-root"
        className="relative mx-auto w-full max-w-[210mm] bg-white px-[14mm] py-[12mm] text-slate-900 shadow-xl print:max-w-none print:px-0 print:py-0 print:shadow-none"
        style={{ backgroundImage: WATERMARK, backgroundRepeat: "repeat", backgroundSize: "600px 600px" }}
      >
        {job ? (
          <>
            <header dir="ltr" className="mb-6 flex items-end justify-between gap-4 border-b-2 border-violet-600 pb-3">
              <div>
                <p className="text-lg font-black tracking-tight text-slate-900">
                  MedArt <span className="text-violet-600">AI</span>
                </p>
                <p className="text-[11px] text-slate-500">
                  Explication du vocal · {kind} · {date}
                </p>
              </div>
              <p className="text-[11px] font-semibold text-slate-500">medartai.com</p>
            </header>
            <VocalMarkdown markdown={job.resultMd ?? ""} print />
            <footer dir="ltr" className="mt-10 border-t border-slate-200 pt-3 text-center text-[10px] text-slate-400">
              Document généré par MedArt AI · medartai.com — usage personnel
            </footer>
          </>
        ) : error ? (
          <p className="py-20 text-center text-sm font-semibold text-rose-600">{error}</p>
        ) : (
          <div className="flex justify-center py-24">
            <Loader2 className="h-6 w-6 animate-spin text-violet-600" />
          </div>
        )}
      </main>
    </div>
  );
}
