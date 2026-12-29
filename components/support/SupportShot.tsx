"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ImagePlus, Loader2, X } from "lucide-react";
import { preparePicture } from "@/lib/support-image";
import { tSupport } from "@/lib/translations/support";
import { cn } from "@/lib/utils";
import type { Language } from "@/providers/LanguageProvider";
import styles from "./support.module.css";

export interface Shot {
  blob: Blob;
  /** Local address of the preview. */
  url: string;
}

export interface ShotState {
  shot: Shot | null;
  preparing: boolean;
  problem: "image_format" | "image_size" | null;
  take: (file: Blob) => void;
  clear: () => void;
}

/** The picture that goes with a problem: one, prepared as soon as it is chosen (lib/support-image.ts). */
export function useShot(): ShotState {
  const [shot, setShot] = useState<Shot | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [problem, setProblem] = useState<ShotState["problem"]>(null);
  /** The last picture chosen: a slower one before it no longer counts. */
  const turn = useRef(0);
  const url = useRef<string | null>(null);

  const show = useCallback((blob: Blob | null) => {
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = blob && URL.createObjectURL(blob);
    setShot(blob && url.current ? { blob, url: url.current } : null);
  }, []);

  const take = useCallback(
    (file: Blob) => {
      const mine = ++turn.current;
      setPreparing(true);
      setProblem(null);
      preparePicture(file)
        .then((blob) => mine === turn.current && show(blob))
        .catch((error: unknown) => mine === turn.current && setProblem(error instanceof Error && error.message === "too_large" ? "image_size" : "image_format"))
        .finally(() => mine === turn.current && setPreparing(false));
    },
    [show]
  );

  const clear = useCallback(() => {
    turn.current++;
    show(null);
    setProblem(null);
    setPreparing(false);
  }, [show]);

  return { shot, preparing, problem, take, clear };
}

/** First picture of a paste or a drop. */
export const pictureIn = (data: DataTransfer | null): File | null => Array.from(data?.files ?? []).find((file) => file.type.startsWith("image/")) ?? null;

export function ShotField({ state, precise, language }: { state: ShotState; /** A mouse and a keyboard: paste and drop are worth saying. */ precise: boolean; language: Language }) {
  const { shot, preparing, problem, take, clear } = state;
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  // Pasted or dropped while this field is out of sight: brought back, so that the student sees what became of the file.
  useEffect(() => {
    if (preparing || problem) root.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [preparing, problem]);

  return (
    <div ref={root}>
      <div className={cn(styles.shot, shot && styles.shotReady, problem && styles.missing)}>
        <button type="button" disabled={preparing} onClick={() => input.current?.click()} className="flex min-w-0 flex-1 items-center gap-3 rounded-[inherit] p-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {shot ? (
            // eslint-disable-next-line @next/next/no-img-element -- a local blob
            <img src={shot.url} alt="" className="h-12 w-12 shrink-0 rounded-xl border border-border/60 object-cover object-top" />
          ) : (
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
              {preparing ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <ImagePlus className="h-5 w-5" aria-hidden />}
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-foreground">{tSupport(preparing ? "shotPreparing" : shot ? "shotReady" : "shotAdd", language)}</span>
            {!preparing && <span className="block truncate text-xs text-muted-foreground">{tSupport(shot ? "shotChange" : precise ? "shotHintDesktop" : "shotHint", language)}</span>}
          </span>
        </button>
        {shot && (
          <button
            type="button"
            aria-label={tSupport("shotRemove", language)}
            title={tSupport("shotRemove", language)}
            onClick={clear}
            className="touch-target relative mr-3 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        )}
      </div>
      {problem && (
        <p role="alert" className="mt-1.5 text-xs font-medium text-rose-600 dark:text-rose-400">
          {tSupport(`refused_${problem}`, language)}
        </p>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        tabIndex={-1}
        aria-hidden
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          // The same picture can be chosen again after being removed.
          event.target.value = "";
          if (file) take(file);
        }}
      />
    </div>
  );
}
