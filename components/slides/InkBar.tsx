"use client";

import { useSyncExternalStore } from "react";
import { Check, Eraser, Highlighter, PenLine, Trash2, Undo2 } from "lucide-react";
import { INK_COLORS, type Stroke } from "@/lib/slides/ink";
import type { InkBook } from "@/lib/slides/ink-book";
import type { InkSettings, InkTool } from "./InkLayer";
import type { PresentationText } from "./presentation-text";
import p from "./presentation.module.css";

const TOOLS = [
  { id: "pen", Icon: PenLine },
  { id: "marker", Icon: Highlighter },
  { id: "eraser", Icon: Eraser },
] as const satisfies readonly { id: InkTool; Icon: typeof PenLine }[];
const SIZES = [0, 1, 2] as const;

/** The pen's few settings, shown only while it is on. */
export function InkBar({ book, slide, settings, onChange, onDone, text }: { book: InkBook; slide: number; settings: InkSettings; onChange: (settings: InkSettings) => void; onDone: () => void; text: PresentationText }) {
  const strokes = useSyncExternalStore(book.subscribe, () => book.strokes(slide), () => book.strokes(slide));
  const undoable = useSyncExternalStore(book.subscribe, () => book.canUndo(slide), () => false);
  const full = useSyncExternalStore(book.subscribe, book.full, () => false);
  const { tool, color, sizes } = settings;
  return (
    <div className={p.inkBar} role="toolbar" aria-label={text.pen}>
      <div className={p.inkGroup}>
        {TOOLS.map(({ id, Icon }) => (
          <button key={id} type="button" className={p.inkButton} aria-label={text.tools[id]} title={text.tools[id]} aria-pressed={tool === id} onClick={() => onChange({ ...settings, tool: id })}>
            <Icon aria-hidden="true" />
          </button>
        ))}
      </div>
      <div className={p.inkGroup} data-muted={tool === "eraser" || undefined}>
        {INK_COLORS.map((hex, i) => (
          <button
            key={hex}
            type="button"
            className={p.inkButton}
            aria-label={text.colors[i]}
            title={text.colors[i]}
            aria-pressed={tool !== "eraser" && color === i}
            // Choosing a colour is choosing to write.
            onClick={() => onChange({ ...settings, tool: tool === "eraser" ? "pen" : tool, color: i as Stroke["color"] })}
          >
            <span className={p.inkColor} style={{ background: hex }} />
          </button>
        ))}
      </div>
      <div className={p.inkGroup}>
        {SIZES.map((size) => (
          <button key={size} type="button" className={p.inkButton} aria-label={text.sizes[size]} title={text.sizes[size]} aria-pressed={sizes[tool] === size} onClick={() => onChange({ ...settings, sizes: { ...sizes, [tool]: size } })}>
            <span className={p.inkSize} data-size={size} style={{ background: tool === "eraser" ? undefined : INK_COLORS[color] }} />
          </button>
        ))}
      </div>
      <div className={p.inkGroup}>
        <button type="button" className={p.inkButton} aria-label={text.undo} title={text.undo} disabled={!undoable} onClick={() => book.undo(slide)}>
          <Undo2 aria-hidden="true" />
        </button>
        <button type="button" className={p.inkButton} aria-label={text.clear} title={text.clear} disabled={strokes.length === 0} onClick={() => book.clear(slide)}>
          <Trash2 aria-hidden="true" />
        </button>
        <button type="button" className={p.inkButton} data-done="" aria-label={text.penOff} title={text.penOff} onClick={onDone}>
          <Check aria-hidden="true" />
        </button>
      </div>
      {full && (
        <p className={p.inkNotice} role="status">
          {text.storageFull}
        </p>
      )}
    </div>
  );
}
