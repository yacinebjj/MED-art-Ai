"use client";

import { forwardRef, useImperativeHandle, useRef, type ChangeEvent, type CSSProperties, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Camera, Check, ChevronLeft, ChevronRight, FileText, Headphones, ImageIcon } from "@/components/assistant/CopilotIcons";
import { COPILOT_AUDIO_ACCEPT } from "@/lib/copilot-attachments";
import type { CopilotPickKind } from "@/hooks/useCopilotAttachments";
import { haptic } from "@/lib/haptics";
import { MAX_UPLOAD_FILE_MB } from "@/lib/upload-limits";

/**
 * The Copilots' « + » (both of them, one and the same): the photo gallery and
 * the camera first, one tap away, then a line for everything else — its icon,
 * its name, what it is for. It sits in the phone's bottom sheet and in the
 * computer's popover (components/assistant/CopilotSheet.tsx); its look is in
 * app/copilot-calm.css, « Menus and sheets ». The file pickers are hidden
 * inputs opened in the tap itself (CopilotFilePickers), as mobile browsers
 * require.
 */

const COPY = {
  fr: {
    photos: ["Photos", "Depuis ta galerie"],
    photosHere: ["Photos", "Une ou plusieurs images de ton ordinateur"],
    camera: ["Caméra", "Prendre une photo"],
    files: ["Fichiers", `Un PDF, jusqu’à ${MAX_UPLOAD_FILE_MB} Mo`],
    audio: ["Audio", "Note vocale ou extrait de cours"],
    privacy: ["Lus par Google (Gemini). Jamais de donnée de patient.", "Confidentialité"],
    back: "Retour",
  },
  en: {
    photos: ["Photos", "From your gallery"],
    photosHere: ["Photos", "One or more images from your computer"],
    camera: ["Camera", "Take a photo"],
    files: ["Files", `A PDF, up to ${MAX_UPLOAD_FILE_MB} MB`],
    audio: ["Audio", "Voice note or lecture clip"],
    privacy: ["Read by Google (Gemini). Never any patient data.", "Privacy"],
    back: "Back",
  },
};

export interface CopilotFilePickersHandle {
  open: (kind: CopilotPickKind) => void;
}

/** The four hidden file inputs behind the menu; `open` must run inside the tap. */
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

/** Phones and tablets get the camera; a computer's file dialog would only open the same folder again. */
function hasCamera(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
}

/** Its turn to come in, one after the other. */
const turn = (index: number) => ({ "--i": index }) as CSSProperties;

export interface CopilotMenuRow {
  id: string;
  icon: LucideIcon;
  label: string;
  hint?: string;
  /** What is left today, or why it can't be used: beside its name. */
  badge?: string | null;
  onSelect: () => void;
  disabled?: boolean;
  /** Armed (Mode Tableau) or chosen (an answer mode): a check at the end. */
  active?: boolean;
  /** Opens its own page inside the menu: a chevron at the end. */
  opensPage?: boolean;
}

function Row({ row, index }: { row: CopilotMenuRow; index: number }) {
  const { icon: Icon, label, hint, badge, onSelect, disabled, active, opensPage } = row;
  return (
    <button
      type="button"
      className="calm-menu-row"
      style={turn(index)}
      onClick={() => {
        haptic();
        onSelect();
      }}
      disabled={disabled}
      aria-pressed={active}
    >
      <span className="calm-menu-plate">
        <Icon />
      </span>
      <span className="calm-menu-words">
        <span>
          <b>{label}</b>
          {badge && <em>{badge}</em>}
        </span>
        {hint && <small>{hint}</small>}
      </span>
      {active ? <Check className="calm-menu-check" /> : opensPage ? <ChevronRight className="calm-menu-more" /> : null}
    </button>
  );
}

/** The menu's lines, a hairline between two groups. */
export function CopilotMenuRows({ groups, from = 0 }: { groups: CopilotMenuRow[][]; from?: number }) {
  let index = from;
  return (
    <>
      {groups
        .filter((rows) => rows.length > 0)
        .map((rows) => (
          <div key={rows[0].id} className="calm-menu-rows">
            {rows.map((row) => (
              <Row key={row.id} row={row} index={index++} />
            ))}
          </div>
        ))}
    </>
  );
}

/** The menu's first page: photos and camera, files and audio, then what the host adds. */
export function CopilotMenu({ language, onPick, groups }: { language: "fr" | "en"; onPick?: (kind: CopilotPickKind) => void; groups: CopilotMenuRow[][] }) {
  const copy = COPY[language];
  const camera = hasCamera();
  const tile = (kind: "photos" | "camera", Icon: LucideIcon, [label, hint]: string[], index: number) => (
    <button
      type="button"
      className="calm-quick"
      style={turn(index)}
      onClick={() => {
        haptic();
        onPick?.(kind);
      }}
    >
      <span className="calm-menu-plate" data-bright="">
        <Icon />
      </span>
      <span className="calm-menu-words">
        <span>
          <b>{label}</b>
        </span>
        <small>{hint}</small>
      </span>
    </button>
  );
  const own: CopilotMenuRow[] = onPick
    ? [
        { id: "files", icon: FileText, label: copy.files[0], hint: copy.files[1], onSelect: () => onPick("files") },
        { id: "audio", icon: Headphones, label: copy.audio[0], hint: copy.audio[1], onSelect: () => onPick("audio") },
      ]
    : [];
  return (
    <div className="calm-menu">
      {onPick && (
        <div className="calm-quicks" data-wide={camera ? undefined : ""}>
          {tile("photos", ImageIcon, camera ? copy.photos : copy.photosHere, 0)}
          {camera && tile("camera", Camera, copy.camera, 1)}
        </div>
      )}
      <CopilotMenuRows groups={[[...own, ...(groups[0] ?? [])], ...groups.slice(1)]} from={2} />
      {onPick && (
        <p className="calm-menu-note">
          {copy.privacy[0]}{" "}
          <a href="/confidentialite" target="_blank" rel="noreferrer">
            {copy.privacy[1]}
          </a>
        </p>
      )}
    </div>
  );
}

/** A page of its own inside the menu (the Workspace's answer modes, its sources). */
export function CopilotMenuPage({ language, title, aside, onBack, children }: { language: "fr" | "en"; title: string; aside?: string; onBack: () => void; children: ReactNode }) {
  return (
    <div className="calm-menu" data-page="">
      <div className="calm-menu-title">
        <button type="button" className="calm-ib" onClick={onBack} aria-label={COPY[language].back}>
          <ChevronLeft />
        </button>
        <h2>{title}</h2>
        {aside && <span>{aside}</span>}
      </div>
      {children}
    </div>
  );
}

export interface CopilotMenuChoice {
  id: number;
  label: string;
  checked: boolean;
}

/** A list to choose from: several (squares) or one (a check). */
export function CopilotMenuChoices({ label, choices, several, onChoose }: { label: string; choices: CopilotMenuChoice[]; several: boolean; onChoose: (id: number) => void }) {
  return (
    <div role={several ? "group" : "radiogroup"} aria-label={label} className="calm-menu-rows">
      {choices.map((choice) => (
        <button
          key={choice.id}
          type="button"
          role={several ? "checkbox" : "radio"}
          aria-checked={choice.checked}
          className="calm-menu-choice"
          onClick={() => {
            haptic();
            onChoose(choice.id);
          }}
        >
          <i data-box={several ? "" : undefined}>{choice.checked && <Check />}</i>
          <span dir="auto">{choice.label}</span>
        </button>
      ))}
    </div>
  );
}
