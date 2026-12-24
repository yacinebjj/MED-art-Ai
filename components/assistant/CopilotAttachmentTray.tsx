"use client";

import { memo } from "react";
import { Headphones, Loader2, Plus, X } from "@/components/assistant/CopilotIcons";
import { COPILOT_MAX_IMAGES } from "@/lib/copilot-attachments";
import type { CopilotTrayItem } from "@/hooks/useCopilotAttachments";
import { cn } from "@/lib/utils";

const COPY = {
  fr: { remove: "Retirer", addPhotos: "Ajouter des photos", pdfReady: "PDF", pdfLoading: "Import…", audioReady: "Audio", audioLoading: "Préparation…", photo: "Photo", staged: "Fichiers joints au message" },
  en: { remove: "Remove", addPhotos: "Add photos", pdfReady: "PDF", pdfLoading: "Uploading…", audioReady: "Audio", audioLoading: "Preparing…", photo: "Photo", staged: "Files attached to the message" },
} as const;

/** The small round ✕ on a staged file. */
function RemoveButton({ label, onClick, className }: { label: string; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cn(
        "touch-target absolute flex h-[22px] w-[22px] items-center justify-center rounded-full bg-black/55 text-white ring-1 ring-white/25 transition-transform duration-100 active:scale-90",
        className
      )}
    >
      <X strokeWidth={2.6} className="h-3 w-3" />
    </button>
  );
}

/**
 * The files staged in the composer (both Copilots), above the text field:
 * up to five photo thumbnails, each with its ✕ (a soft shimmer while it is
 * being prepared), a "+" tile to add more photos, then a PDF as a red badge
 * and its name, or an audio clip — Gemini-style, in one quiet row that
 * scrolls sideways when it is full.
 */
export const CopilotAttachmentTray = memo(function CopilotAttachmentTray({
  items,
  onRemove,
  onAddPhotos,
  language,
}: {
  items: CopilotTrayItem[];
  onRemove: (id: string) => void;
  /** Shown as a "+" tile after the photos while there is room for more. */
  onAddPhotos?: () => void;
  language: "fr" | "en";
}) {
  if (items.length === 0) return null;
  const copy = COPY[language];
  const images = items.filter((item) => item.kind === "image");
  const files = items.filter((item) => item.kind !== "image");
  const roomForMore = Boolean(onAddPhotos) && images.length > 0 && images.length < COPILOT_MAX_IMAGES;

  return (
    <div role="list" aria-label={copy.staged} data-rides="" className="copilot-tray flex items-center gap-2 overflow-x-auto px-4 pb-0.5 pt-3.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {images.map((item, index) => (
        <div key={item.id} role="listitem" className="copilot-tray-item relative h-[60px] w-[60px] shrink-0 overflow-hidden rounded-[16px] bg-black/[0.05] dark:bg-white/[0.07]">
          {item.kind === "image" && item.thumbUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- a local data: URL preview
            <img src={item.thumbUrl} alt={`${copy.photo} ${index + 1}`} draggable={false} className="h-full w-full object-cover" />
          ) : (
            <span className="copilot-shimmer flex h-full w-full items-center justify-center text-slate-500 dark:text-white/60">
              <Loader2 className="h-5 w-5 animate-spin" />
            </span>
          )}
          <RemoveButton label={`${copy.remove} — ${item.fileName}`} onClick={() => onRemove(item.id)} className="right-1 top-1" />
        </div>
      ))}
      {roomForMore && (
        <button
          type="button"
          onClick={onAddPhotos}
          aria-label={copy.addPhotos}
          className="flex h-[60px] w-[44px] shrink-0 items-center justify-center rounded-[16px] bg-black/[0.035] text-slate-600 transition-[transform,background-color] duration-100 hover:bg-black/[0.06] active:scale-95 dark:bg-white/[0.05] dark:text-white/70 dark:hover:bg-white/[0.08]"
        >
          <Plus strokeWidth={2} className="h-5 w-5" />
        </button>
      )}
      {files.map((item) => {
        const preparing = item.status === "preparing";
        const isPdf = item.kind === "pdf";
        return (
          <div
            key={item.id}
            role="listitem"
            className="copilot-tray-item relative flex h-[60px] min-w-0 max-w-[15.5rem] shrink-0 items-center gap-2.5 rounded-[16px] bg-black/[0.04] py-2 pl-2 pr-10 dark:bg-white/[0.06]"
          >
            <span
              aria-hidden="true"
              className={cn(
                "flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.28)]",
                isPdf ? "bg-gradient-to-b from-rose-500 to-red-600" : "bg-gradient-to-b from-violet-500 to-indigo-600"
              )}
            >
              {preparing ? (
                <Loader2 className="h-[18px] w-[18px] animate-spin" />
              ) : isPdf ? (
                <span className="text-[10.5px] font-bold tracking-[0.04em]">PDF</span>
              ) : (
                <Headphones className="h-5 w-5" strokeWidth={1.9} />
              )}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-medium leading-tight text-foreground">{item.fileName}</span>
              <span className="mt-0.5 block text-[11.5px] leading-tight text-muted-foreground">
                {isPdf ? (preparing ? copy.pdfLoading : copy.pdfReady) : preparing ? copy.audioLoading : copy.audioReady}
              </span>
            </span>
            <RemoveButton label={`${copy.remove} — ${item.fileName}`} onClick={() => onRemove(item.id)} className="right-2 top-1/2 -translate-y-1/2 bg-black/[0.08] text-slate-700 ring-0 dark:bg-white/[0.12] dark:text-white/85" />
          </div>
        );
      })}
    </div>
  );
});

/** The files a message left with, above its bubble — the same in both Copilots. */
export const CopilotSentFiles = memo(function CopilotSentFiles({
  images,
  file,
}: {
  images: { src: string; fileName?: string }[];
  file?: { kind: "pdf" | "audio"; name: string };
}) {
  return (
    <>
      {images.length > 0 && (
        <div className={cn("grid max-w-full gap-1.5", images.length === 1 ? "grid-cols-1" : images.length === 2 || images.length === 4 ? "grid-cols-2" : "grid-cols-3")}>
          {images.map((image, index) => (
            // eslint-disable-next-line @next/next/no-img-element -- a data: URL kept in this tab; next/image cannot optimise it
            <img
              key={index}
              src={image.src}
              alt={image.fileName ?? `Image ${index + 1}`}
              draggable={false}
              decoding="async"
              className={cn(
                "select-none rounded-[18px] bg-black/[0.04] object-cover ring-1 ring-black/[0.05] [-webkit-touch-callout:none] dark:bg-white/[0.06] dark:ring-white/[0.08]",
                images.length === 1 ? "max-h-64 w-auto max-w-full" : "h-[5.5rem] w-[5.5rem] sm:h-28 sm:w-28"
              )}
            />
          ))}
        </div>
      )}
      {file && (
        <div className="flex max-w-full items-center gap-2.5 rounded-[18px] bg-black/[0.04] py-2 pl-2 pr-3.5 dark:bg-white/[0.07]">
          <span
            aria-hidden="true"
            className={cn(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.28)]",
              file.kind === "pdf" ? "bg-gradient-to-b from-rose-500 to-red-600" : "bg-gradient-to-b from-violet-500 to-indigo-600"
            )}
          >
            {file.kind === "pdf" ? <span className="text-[10px] font-bold tracking-[0.04em]">PDF</span> : <Headphones className="h-[18px] w-[18px]" strokeWidth={1.9} />}
          </span>
          <span className="min-w-0 max-w-[14rem] truncate text-[13.5px] font-medium text-foreground">{file.name}</span>
        </div>
      )}
    </>
  );
});
