import { forwardRef, type ReactNode } from "react";
import type { LucideIcon, LucideProps } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The Copilots' own icons (both hosts and every shared Copilot component):
 * a translucent two-tone set — each glyph's body is a soft wash of its own
 * colour (app/globals.css .copilot-icon-fill: 16 % light, 24 % dark) under a
 * crisp round-capped line, like frosted glass with a fine outline. Drawn on
 * lucide's 24 px grid and exported under lucide's names with its props
 * (size, strokeWidth, absoluteStrokeWidth, color, className), so a call site
 * only changes its import. Pure SVG: no client code, no runtime cost.
 */
type Glyph = { wash?: ReactNode; line: ReactNode };

function glyph(name: string, { wash, line }: Glyph): LucideIcon {
  const Icon = forwardRef<SVGSVGElement, Omit<LucideProps, "ref">>(function CopilotIcon(
    { size = 24, strokeWidth = 1.85, absoluteStrokeWidth, color = "currentColor", className, children, ...rest },
    ref
  ) {
    const width = absoluteStrokeWidth ? (Number(strokeWidth) * 24) / Number(size) : strokeWidth;
    const labelled = Boolean(rest["aria-label"] || rest["aria-labelledby"]);
    return (
      <svg
        ref={ref}
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden={labelled ? undefined : true}
        focusable="false"
        className={cn("copilot-icon shrink-0", className)}
        {...rest}
      >
        {wash ? (
          <g className="copilot-icon-fill" fill={color} stroke="none">
            {wash}
          </g>
        ) : null}
        {line}
        {children}
      </svg>
    );
  });
  Icon.displayName = name;
  return Icon;
}

// ── Pure lines (arrows, marks): crisp, no wash ───────────────────────────
export const X = glyph("X", { line: <path d="M17.5 6.5 6.5 17.5M6.5 6.5l11 11" /> });
export const Plus = glyph("Plus", { line: <path d="M12 5v14M5 12h14" /> });
export const Check = glyph("Check", { line: <path d="M20 6.5 9.25 17.25 4 12" /> });
export const ArrowUp = glyph("ArrowUp", { line: <path d="M12 19V5.5M5.5 11.5 12 5l6.5 6.5" /> });
export const ArrowDown = glyph("ArrowDown", { line: <path d="M12 5v13.5M5.5 12.5 12 19l6.5-6.5" /> });
export const ChevronLeft = glyph("ChevronLeft", { line: <path d="m14.5 18-6-6 6-6" /> });
export const ChevronRight = glyph("ChevronRight", { line: <path d="m9.5 18 6-6-6-6" /> });
export const ChevronDown = glyph("ChevronDown", { line: <path d="m6 9.5 6 6 6-6" /> });
/** ≡ as two strokes, the lower one shorter (the history drawer). */
export const Menu = glyph("Menu", { line: <path d="M4 8.5h16M4 15.5h10" /> });
export const MoreHorizontal = glyph("MoreHorizontal", {
  line: (
    <g fill="currentColor" stroke="none">
      <circle cx="5.5" cy="12" r="1.65" />
      <circle cx="12" cy="12" r="1.65" />
      <circle cx="18.5" cy="12" r="1.65" />
    </g>
  ),
});
export const RefreshCw = glyph("RefreshCw", {
  line: <path d="M3.5 12a8.5 8.5 0 0 1 14.6-5.9L20.5 8.5M20.5 3.5v5h-5M20.5 12a8.5 8.5 0 0 1-14.6 5.9L3.5 15.5M8.5 15.5h-5v5" />,
});
/** A spinner arc over a faint full track. */
export const Loader2 = glyph("Loader2", {
  line: (
    <>
      <circle cx="12" cy="12" r="8.5" opacity="0.2" />
      <path d="M20.5 12A8.5 8.5 0 0 0 12 3.5" />
    </>
  ),
});
export const AudioLines = glyph("AudioLines", { line: <path d="M2.5 10.5v3M6.5 7v10M10.5 4v16M14.5 8.5v7M18.5 6v12M22 10.5v3" /> });
export const Paperclip = glyph("Paperclip", {
  line: <path d="m21 11.2-8.8 8.8a5.6 5.6 0 0 1-7.9-7.9l8.6-8.6a3.7 3.7 0 0 1 5.3 5.3l-8.6 8.6a1.9 1.9 0 0 1-2.7-2.7l8-8" />,
});
export const Download = glyph("Download", { line: <path d="M12 3.5v11.5M7 10.5l5 5 5-5M20.5 15v3.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V15" /> });

// ── Two-tone glyphs: a translucent body under the line ───────────────────
export const Square = glyph("Square", {
  wash: <rect x="5" y="5" width="14" height="14" rx="3.5" />,
  line: <rect x="5" y="5" width="14" height="14" rx="3.5" />,
});
export const Copy = glyph("Copy", {
  wash: <rect x="8.5" y="8.5" width="12.5" height="12.5" rx="3" />,
  line: (
    <>
      <rect x="8.5" y="8.5" width="12.5" height="12.5" rx="3" />
      <path d="M15.5 8.5V6a3 3 0 0 0-3-3H6a3 3 0 0 0-3 3v6.5a3 3 0 0 0 3 3h2.5" />
    </>
  ),
});
export const Mic = glyph("Mic", {
  wash: <rect x="8.75" y="2.75" width="6.5" height="12" rx="3.25" />,
  line: (
    <>
      <rect x="8.75" y="2.75" width="6.5" height="12" rx="3.25" />
      <path d="M18.5 11a6.5 6.5 0 0 1-13 0M12 17.5v3.75" />
    </>
  ),
});
export const MicOff = glyph("MicOff", {
  wash: <rect x="8.75" y="2.75" width="6.5" height="12" rx="3.25" />,
  line: (
    <>
      <rect x="8.75" y="2.75" width="6.5" height="12" rx="3.25" />
      <path d="M18.5 11a6.5 6.5 0 0 1-13 0M12 17.5v3.75M3.5 3.5l17 17" />
    </>
  ),
});
export const Volume2 = glyph("Volume2", {
  wash: <path d="M10.4 5.1 6.3 8.5H4A1.5 1.5 0 0 0 2.5 10v4A1.5 1.5 0 0 0 4 15.5h2.3l4.1 3.4a.6.6 0 0 0 1-.46V5.56a.6.6 0 0 0-1-.46Z" />,
  line: (
    <>
      <path d="M10.4 5.1 6.3 8.5H4A1.5 1.5 0 0 0 2.5 10v4A1.5 1.5 0 0 0 4 15.5h2.3l4.1 3.4a.6.6 0 0 0 1-.46V5.56a.6.6 0 0 0-1-.46Z" />
      <path d="M15.3 8.7a4.7 4.7 0 0 1 0 6.6M18.4 5.6a9.1 9.1 0 0 1 0 12.8" />
    </>
  ),
});
export const Camera = glyph("Camera", {
  wash: <path d="M9.6 4h4.8a1.5 1.5 0 0 1 1.25.67L17 7h2.5A2.5 2.5 0 0 1 22 9.5v8a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 2 17.5v-8A2.5 2.5 0 0 1 4.5 7H7l1.35-2.33A1.5 1.5 0 0 1 9.6 4Z" />,
  line: (
    <>
      <path d="M9.6 4h4.8a1.5 1.5 0 0 1 1.25.67L17 7h2.5A2.5 2.5 0 0 1 22 9.5v8a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 2 17.5v-8A2.5 2.5 0 0 1 4.5 7H7l1.35-2.33A1.5 1.5 0 0 1 9.6 4Z" />
      <circle cx="12" cy="13.25" r="3.25" />
    </>
  ),
});
export const ImageIcon = glyph("ImageIcon", {
  wash: <rect x="3" y="3" width="18" height="18" rx="4" />,
  line: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="4" />
      <circle cx="9" cy="9" r="1.75" />
      <path d="m21 15.5-3.3-3.3a2 2 0 0 0-2.8 0L6.5 20.5" />
    </>
  ),
});
export const Images = glyph("Images", {
  wash: <rect x="6.5" y="2.5" width="15" height="15" rx="3.5" />,
  line: (
    <>
      <rect x="6.5" y="2.5" width="15" height="15" rx="3.5" />
      <circle cx="11.75" cy="7.75" r="1.6" />
      <path d="m21.5 12.75-1.6-1.6a2.3 2.3 0 0 0-3.3 0L11 16.75M17.5 21.5H5.5a3 3 0 0 1-3-3v-11" />
    </>
  ),
});
const PAGE = "M14.5 2.5H6.5a2.5 2.5 0 0 0-2.5 2.5v14a2.5 2.5 0 0 0 2.5 2.5h11a2.5 2.5 0 0 0 2.5-2.5V8Z";
const FOLD = "M14.5 2.5v3.5a2 2 0 0 0 2 2H20";
export const FileText = glyph("FileText", {
  wash: <path d={PAGE} />,
  line: (
    <>
      <path d={PAGE} />
      <path d={FOLD} />
      <path d="M8.5 9.5h2M8.5 13h7M8.5 16.5h7" />
    </>
  ),
});
export const FileUp = glyph("FileUp", {
  wash: <path d={PAGE} />,
  line: (
    <>
      <path d={PAGE} />
      <path d={FOLD} />
      <path d="M12 17.5v-6M9 14.25l3-3 3 3" />
    </>
  ),
});
export const FileDown = glyph("FileDown", {
  wash: <path d={PAGE} />,
  line: (
    <>
      <path d={PAGE} />
      <path d={FOLD} />
      <path d="M12 11.5v6M9 14.75l3 3 3-3" />
    </>
  ),
});
export const Headphones = glyph("Headphones", {
  wash: (
    <>
      <rect x="3" y="13.5" width="5" height="7.5" rx="2" />
      <rect x="16" y="13.5" width="5" height="7.5" rx="2" />
    </>
  ),
  line: <path d="M3 15.5h3a2 2 0 0 1 2 2v1.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-6a9 9 0 0 1 18 0v6a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-1.5a2 2 0 0 1 2-2h3" />,
});
export const Presentation = glyph("Presentation", {
  wash: <path d="M3.5 3.5h17v10a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z" />,
  line: <path d="M2 3.5h20M20.5 3.5v10a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-10M7.5 21l4.5-5.5 4.5 5.5" />,
});
const PEN_TIP = "M18.4 2.6a2.05 2.05 0 0 1 2.9 2.9l-9.1 9.15a2 2 0 0 1-.86.5l-2.84.83a.5.5 0 0 1-.62-.62l.83-2.84a2 2 0 0 1 .5-.86Z";
export const SquarePen = glyph("SquarePen", {
  wash: <path d={PEN_TIP} />,
  line: (
    <>
      <path d="M12 3.5H6a2.5 2.5 0 0 0-2.5 2.5v12A2.5 2.5 0 0 0 6 20.5h12a2.5 2.5 0 0 0 2.5-2.5v-6" />
      <path d={PEN_TIP} />
    </>
  ),
});
const PENCIL = "M20.9 7.1a2.95 2.95 0 0 0-4.17-4.17L4.1 15.6a2 2 0 0 0-.5.83l-1.2 3.96a.5.5 0 0 0 .62.62l3.96-1.2a2 2 0 0 0 .83-.5Z";
export const Pencil = glyph("Pencil", {
  wash: <path d={PENCIL} />,
  line: (
    <>
      <path d={PENCIL} />
      <path d="m14.5 5.5 4 4" />
    </>
  ),
});
export const Trash2 = glyph("Trash2", {
  wash: <path d="M5.5 6.5h13l-.8 12.6a2.5 2.5 0 0 1-2.5 2.4H8.8a2.5 2.5 0 0 1-2.5-2.4Z" />,
  line: (
    <>
      <path d="M3.5 6.5h17M5.5 6.5l.8 12.6a2.5 2.5 0 0 0 2.5 2.4h6.4a2.5 2.5 0 0 0 2.5-2.4l.8-12.6" />
      <path d="M9 6.5V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.5M10 11v6M14 11v6" />
    </>
  ),
});
const THUMB = "M7.5 10.5 11.6 2.9a.7.7 0 0 1 .62-.37 2.6 2.6 0 0 1 2.5 3.3L14 9.5h5.5a2.5 2.5 0 0 1 2.4 3.2l-2 7a2.5 2.5 0 0 1-2.4 1.8H7.5Z";
export const ThumbsUp = glyph("ThumbsUp", {
  wash: <path d={THUMB} />,
  line: (
    <>
      <path d={THUMB} />
      <path d="M7.5 10.5H4.5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3" />
    </>
  ),
});
export const ThumbsDown = glyph("ThumbsDown", {
  wash: <path d={THUMB} transform="rotate(180 12 12)" />,
  line: (
    <g transform="rotate(180 12 12)">
      <path d={THUMB} />
      <path d="M7.5 10.5H4.5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3" />
    </g>
  ),
});
export const Flag = glyph("Flag", {
  wash: <path d="M4.5 15s1-1 4-1 5 2 8 2 4-1 4-1V3.5s-1 1-4 1-5-2-8-2-4 1-4 1Z" />,
  line: <path d="M4.5 15s1-1 4-1 5 2 8 2 4-1 4-1V3.5s-1 1-4 1-5-2-8-2-4 1-4 1ZM4.5 21.5V15" />,
});
export const NotebookPen = glyph("NotebookPen", {
  wash: <path d="M13.5 2.5H6.5a2.5 2.5 0 0 0-2.5 2.5v14a2.5 2.5 0 0 0 2.5 2.5h11a2.5 2.5 0 0 0 2.5-2.5v-6.5" />,
  line: (
    <>
      <path d="M13.5 2.5H6.5a2.5 2.5 0 0 0-2.5 2.5v14a2.5 2.5 0 0 0 2.5 2.5h11a2.5 2.5 0 0 0 2.5-2.5v-6.5" />
      <path d="M2.5 7h3M2.5 12h3M2.5 17h3" />
      <path d="M20.9 3.1a2 2 0 0 1 0 2.8l-5.3 5.3a2 2 0 0 1-.86.5l-2.4.7a.4.4 0 0 1-.5-.5l.7-2.4a2 2 0 0 1 .5-.86l5.3-5.3a2 2 0 0 1 2.8 0Z" />
    </>
  ),
});
export const Search = glyph("Search", {
  wash: <circle cx="11" cy="11" r="7.25" />,
  line: (
    <>
      <circle cx="11" cy="11" r="7.25" />
      <path d="m20.5 20.5-4.35-4.35" />
    </>
  ),
});
export const AlertTriangle = glyph("AlertTriangle", {
  wash: <path d="M10.3 4.1a2 2 0 0 1 3.4 0l7.9 13.6a2 2 0 0 1-1.7 3H4.1a2 2 0 0 1-1.7-3Z" />,
  line: (
    <>
      <path d="M10.3 4.1a2 2 0 0 1 3.4 0l7.9 13.6a2 2 0 0 1-1.7 3H4.1a2 2 0 0 1-1.7-3Z" />
      <path d="M12 9.5v4M12 17h.01" />
    </>
  ),
});
export const Info = glyph("Info", {
  wash: <circle cx="12" cy="12" r="9.25" />,
  line: (
    <>
      <circle cx="12" cy="12" r="9.25" />
      <path d="M12 16.25v-4.5M12 8h.01" />
    </>
  ),
});
export const Layers = glyph("Layers", {
  wash: <path d="M11.2 2.7a2 2 0 0 1 1.6 0l8.3 3.8a1 1 0 0 1 0 1.8l-8.3 3.8a2 2 0 0 1-1.6 0L2.9 8.3a1 1 0 0 1 0-1.8Z" />,
  line: (
    <>
      <path d="M11.2 2.7a2 2 0 0 1 1.6 0l8.3 3.8a1 1 0 0 1 0 1.8l-8.3 3.8a2 2 0 0 1-1.6 0L2.9 8.3a1 1 0 0 1 0-1.8Z" />
      <path d="m2.5 12.5 8.7 4a2 2 0 0 0 1.6 0l8.7-4M2.5 17l8.7 4a2 2 0 0 0 1.6 0l8.7-4" />
    </>
  ),
});
const BOLT = "M4.4 13.6a.9.9 0 0 1-.7-1.5l9.6-9.9a.5.5 0 0 1 .85.47L12.3 8.8a.9.9 0 0 0 .85 1.2h6.4a.9.9 0 0 1 .7 1.5l-9.6 9.9a.5.5 0 0 1-.85-.47l1.85-6.1a.9.9 0 0 0-.85-1.2Z";
export const Zap = glyph("Zap", { wash: <path d={BOLT} />, line: <path d={BOLT} /> });
export const GraduationCap = glyph("GraduationCap", {
  wash: <path d="M21.1 10.6a.9.9 0 0 0 0-1.6l-8.3-3.8a2 2 0 0 0-1.6 0L2.9 9a.9.9 0 0 0 0 1.6l8.3 3.8a2 2 0 0 0 1.6 0Z" />,
  line: (
    <>
      <path d="M21.1 10.6a.9.9 0 0 0 0-1.6l-8.3-3.8a2 2 0 0 0-1.6 0L2.9 9a.9.9 0 0 0 0 1.6l8.3 3.8a2 2 0 0 0 1.6 0Z" />
      <path d="M21.5 9.8v5.7M6.5 12.4v3.6c0 1.7 2.5 3.25 5.5 3.25s5.5-1.55 5.5-3.25v-3.6" />
    </>
  ),
});
export const BookOpenText = glyph("BookOpenText", {
  wash: <path d="M2.5 4h5.5a4 4 0 0 1 4 4v12.5a3 3 0 0 0-3-3H2.5ZM21.5 4H16a4 4 0 0 0-4 4v12.5a3 3 0 0 1 3-3h6.5Z" />,
  line: (
    <>
      <path d="M2.5 4h5.5a4 4 0 0 1 4 4v12.5a3 3 0 0 0-3-3H2.5ZM21.5 4H16a4 4 0 0 0-4 4v12.5a3 3 0 0 1 3-3h6.5Z" />
      <path d="M6 8.5h2.5M6 12h2.5M15.5 8.5H18M15.5 12H18" />
    </>
  ),
});
export const Columns2 = glyph("Columns2", {
  wash: <rect x="3" y="3" width="18" height="18" rx="4" />,
  line: <path d="M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4ZM12 3v18" />,
});
const BUBBLE = "M21 14.5a2.5 2.5 0 0 1-2.5 2.5H7.5l-4 3.75V5.5A2.5 2.5 0 0 1 6 3h12.5A2.5 2.5 0 0 1 21 5.5Z";
export const MessageSquare = glyph("MessageSquare", { wash: <path d={BUBBLE} />, line: <path d={BUBBLE} /> });
export const MessageSquareText = glyph("MessageSquareText", {
  wash: <path d={BUBBLE} />,
  line: (
    <>
      <path d={BUBBLE} />
      <path d="M8 8.5h8M8 12h5" />
    </>
  ),
});
export const MessagesSquare = glyph("MessagesSquare", {
  wash: <path d="M14.5 9a2 2 0 0 1-2 2H6.5l-4 3.5V4.5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2Z" />,
  line: <path d="M14.5 9a2 2 0 0 1-2 2H6.5l-4 3.5V4.5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2ZM18 9h1.5a2 2 0 0 1 2 2v10l-4-3.5h-6a2 2 0 0 1-2-2v-1" />,
});
const PANEL = "M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4Z";
export const PanelLeftClose = glyph("PanelLeftClose", {
  wash: <path d="M7 3h2.5v18H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4Z" />,
  line: <path d={`${PANEL}M9.5 3v18M16 15l-3-3 3-3`} />,
});
export const PanelLeftOpen = glyph("PanelLeftOpen", {
  wash: <path d="M7 3h2.5v18H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4Z" />,
  line: <path d={`${PANEL}M9.5 3v18M13.5 9l3 3-3 3`} />,
});
export const Pause = glyph("Pause", {
  wash: (
    <>
      <rect x="6" y="4.5" width="4" height="15" rx="1.5" />
      <rect x="14" y="4.5" width="4" height="15" rx="1.5" />
    </>
  ),
  line: (
    <>
      <rect x="6" y="4.5" width="4" height="15" rx="1.5" />
      <rect x="14" y="4.5" width="4" height="15" rx="1.5" />
    </>
  ),
});
export const Play = glyph("Play", {
  wash: <path d="M7 4.6a1 1 0 0 1 1.5-.86l11.1 7.4a1 1 0 0 1 0 1.7L8.5 20.3A1 1 0 0 1 7 19.4Z" />,
  line: <path d="M7 4.6a1 1 0 0 1 1.5-.86l11.1 7.4a1 1 0 0 1 0 1.7L8.5 20.3A1 1 0 0 1 7 19.4Z" />,
});
/** The PDF badge of a staged document (the composer's file chip). */
export const FilePdf = glyph("FilePdf", {
  wash: <path d={PAGE} />,
  line: (
    <>
      <path d={PAGE} />
      <path d={FOLD} />
    </>
  ),
});
export const Lightbulb = glyph("Lightbulb", {
  wash: <path d="M9 14.5h6c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8.5c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5Z" />,
  line: <path d="M15 14.5c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8.5c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5M9 18h6M10 21.5h4" />,
});
export const ListChecks = glyph("ListChecks", { line: <path d="m3 17 2 2 4-4M3 7l2 2 4-4M13.5 6H21M13.5 12H21M13.5 18H21" /> });
export const Scale = glyph("Scale", {
  wash: <path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1ZM2 16l3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" />,
  line: <path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1ZM2 16l3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1ZM7 21h10M12 3v18M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2" />,
});
export const Pill = glyph("Pill", {
  wash: <path d="M8.6 8.6 15.4 15.4l-3.9 3.9a4.8 4.8 0 0 1-6.8-6.8Z" />,
  line: <path d="m12.5 19.3 6.8-6.8a4.8 4.8 0 1 0-6.8-6.8l-6.8 6.8a4.8 4.8 0 1 0 6.8 6.8ZM8.8 8.8l6.4 6.4" />,
});
export const Stethoscope = glyph("Stethoscope", {
  wash: <circle cx="20" cy="10" r="2.25" />,
  line: (
    <>
      <path d="M11 2v2M5 2v2M5 3H4a2 2 0 0 0-2 2v4a6 6 0 0 0 12 0V5a2 2 0 0 0-2-2h-1M8 15a6 6 0 0 0 12 0v-2.75" />
      <circle cx="20" cy="10" r="2.25" />
    </>
  ),
});
export const Maximize2 = glyph("Maximize2", { line: <path d="M15 3.5h5.5V9M9 20.5H3.5V15M20.5 3.5 14 10M3.5 20.5 10 14" /> });
export const RotateCcw = glyph("RotateCcw", { line: <path d="M3.5 12a8.5 8.5 0 1 0 8.5-8.5 9.2 9.2 0 0 0-6.4 2.6L3.5 8.5M3.5 3.5v5h5" /> });
