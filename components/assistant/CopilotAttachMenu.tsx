"use client";

import { forwardRef, useImperativeHandle, useRef, type ChangeEvent } from "react";
import type { LucideIcon } from "lucide-react";
import { Camera, Check, ChevronRight, FileText, Headphones, ImageIcon } from "@/components/assistant/CopilotIcons";
import { COPILOT_AUDIO_ACCEPT } from "@/lib/copilot-attachments";
import type { CopilotPickKind } from "@/hooks/useCopilotAttachments";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";

/**
 * The Copilots' "+" (both hosts), Gemini's format: no title and no ✕ — a
 * strip of compact quick-action tiles (Photos · Caméra · Fichiers · Audio,
 * a translucent icon over one word), then borderless full-width rows (Mode
 * Tableau with its count, the Workspace's own tools). The same body sits in
 * the phone's bottom sheet (CopilotSheet `bare`) and the desktop popover
 * (COPILOT_POPOVER_CLASSES). The file pickers are hidden inputs opened in
 * the tap itself (CopilotFilePickers), as mobile browsers require.
 */

/** The desktop popover above the "+": opaque, borderless, quick. */
export const COPILOT_POPOVER_CLASSES =
  "absolute bottom-full left-0 z-50 mb-3 w-[22.5rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-[26px] bg-white p-2.5 text-popover-foreground shadow-[0_28px_70px_-24px_rgba(15,23,42,0.45),0_2px_6px_rgba(15,23,42,0.05)] ring-1 ring-black/[0.035] dark:bg-[#1c1e22] dark:shadow-[0_30px_80px_-24px_rgba(0,0,0,0.9)] dark:ring-white/[0.06]";

const TILE_COPY: Record<CopilotPickKind, { fr: string; en: string; icon: LucideIcon }> = {
  photos: { fr: "Photos", en: "Photos", icon: ImageIcon },
  camera: { fr: "Caméra", en: "Camera", icon: Camera },
  files: { fr: "Fichiers", en: "Files", icon: FileText },
  audio: { fr: "Audio", en: "Audio", icon: Headphones },
};

export interface CopilotFilePickersHandle {
  open: (kind: CopilotPickKind) => void;
}

/** The four hidden file inputs behind the tiles; `open` must run inside the tap. */
export const CopilotFilePickers = forwardRef<CopilotFilePickersHandle, { onFiles: (files: File[], kind: CopilotPickKind) => void }>(function CopilotFilePickers(
  { onFiles },
  ref
) {
  const inputs = useRef<Partial<Record<CopilotPickKind, HTMLInputElement | null>>>({});
  useImperativeHandle(ref, () => ({ open: (kind) => inputs.current[kind]?.click() }), []);
  const handle = (kind: CopilotPickKind) => (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = ""; // the same file chosen again still fires
    if (files.length > 0) onFiles(files, kind);
  };
  return (
    <>
      <input ref={(el) => void (inputs.current.photos = el)} type="file" accept="image/*" multiple className="hidden" tabIndex={-1} onChange={handle("photos")} />
      <input ref={(el) => void (inputs.current.camera = el)} type="file" accept="image/*" capture="environment" className="hidden" tabIndex={-1} onChange={handle("camera")} />
      <input ref={(el) => void (inputs.current.files = el)} type="file" accept="application/pdf,.pdf" className="hidden" tabIndex={-1} onChange={handle("files")} />
      <input ref={(el) => void (inputs.current.audio = el)} type="file" accept={COPILOT_AUDIO_ACCEPT} className="hidden" tabIndex={-1} onChange={handle("audio")} />
    </>
  );
});

/** Phones and tablets get the camera tile; a desktop's file dialog would only open the gallery again. */
function hasCamera(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
}

/** The strip of quick-action tiles. */
export function CopilotAttachTiles({
  onPick,
  language,
  disabled = false,
  disabledHint,
}: {
  onPick: (kind: CopilotPickKind) => void;
  language: "fr" | "en";
  disabled?: boolean;
  disabledHint?: string;
}) {
  const kinds: CopilotPickKind[] = hasCamera() ? ["photos", "camera", "files", "audio"] : ["photos", "files", "audio"];
  return (
    <div>
      <div className={cn("grid gap-2", kinds.length === 4 ? "grid-cols-4" : "grid-cols-3")}>
        {kinds.map((kind) => {
          const tile = TILE_COPY[kind];
          const Icon = tile.icon;
          return (
            <button
              key={kind}
              type="button"
              disabled={disabled}
              onClick={() => {
                haptic();
                onPick(kind);
              }}
              className="group flex h-[86px] flex-col items-center justify-center gap-2 rounded-[20px] bg-black/[0.035] text-slate-800 outline-none transition-[transform,background-color] duration-100 hover:bg-black/[0.055] focus-visible:ring-2 focus-visible:ring-sky-500/40 active:scale-[0.96] active:bg-black/[0.07] disabled:pointer-events-none disabled:opacity-40 dark:bg-white/[0.055] dark:text-white/90 dark:hover:bg-white/[0.08] dark:active:bg-white/[0.11]"
            >
              <Icon strokeWidth={1.7} className="h-[26px] w-[26px]" />
              <span className="text-[12.5px] font-medium leading-none tracking-[-0.005em] text-slate-700 dark:text-white/75">{tile[language]}</span>
            </button>
          );
        })}
      </div>
      {disabled && disabledHint && <p className="px-1 pt-2 text-center text-[12px] leading-snug text-muted-foreground">{disabledHint}</p>}
    </div>
  );
}

export interface CopilotMenuRow {
  id: string;
  icon: LucideIcon;
  label: string;
  hint?: string;
  onSelect: () => void;
  disabled?: boolean;
  /** Armed (Mode Tableau) or chosen: a check at the end. */
  active?: boolean;
  /** Opens its own page inside the menu: a chevron at the end. */
  opensPage?: boolean;
}

/** The borderless full-width rows under the tiles. */
export function CopilotMenuRows({ rows }: { rows: CopilotMenuRow[] }) {
  if (rows.length === 0) return null;
  return (
    <div className="mt-2 flex flex-col">
      {rows.map(({ id, icon: Icon, label, hint, onSelect, disabled, active, opensPage }) => (
        <button
          key={id}
          type="button"
          onClick={onSelect}
          disabled={disabled}
          aria-pressed={active === undefined ? undefined : active}
          className={cn(
            "flex min-h-[56px] w-full items-center gap-3.5 rounded-[16px] px-3 text-left outline-none transition-colors duration-100 hover:bg-black/[0.04] focus-visible:bg-black/[0.05] active:bg-black/[0.07] disabled:pointer-events-none disabled:opacity-45 dark:hover:bg-white/[0.06] dark:focus-visible:bg-white/[0.07] dark:active:bg-white/[0.1]",
            active && "bg-sky-500/[0.07] dark:bg-sky-400/[0.09]"
          )}
        >
          <Icon strokeWidth={1.75} className={cn("h-[22px] w-[22px]", active ? "text-sky-600 dark:text-sky-300" : "text-slate-700 dark:text-white/80")} />
          <span className="min-w-0 flex-1 py-2">
            <span className="block truncate text-[15px] font-medium leading-tight text-foreground">{label}</span>
            {hint && <span className="mt-0.5 block truncate text-[12.5px] leading-tight text-muted-foreground">{hint}</span>}
          </span>
          {active ? (
            <Check strokeWidth={2.4} className="h-[18px] w-[18px] text-sky-600 dark:text-sky-300" />
          ) : opensPage ? (
            <ChevronRight strokeWidth={2} className="h-4 w-4 text-muted-foreground" />
          ) : null}
        </button>
      ))}
    </div>
  );
}
