"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Megaphone, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Global announcement published from /admin. Costs the student nothing:
 * loaded as its own chunk after hydration, it asks the edge-cached
 * /api/announcement once the page is idle (≥ 2.5 s after load), and floats
 * over the page (fixed) so it never shifts the layout. Dismissed per
 * announcement, remembered on this device.
 */

type Tone = "info" | "success" | "warning" | "urgent";
interface Announcement {
  id: string;
  message: string;
  tone: Tone;
  linkUrl: string | null;
  linkLabel: string | null;
}

const DISMISSED_KEY = "medart:announcement-dismissed";

const TONE: Record<Tone, string> = {
  info: "border-sky-300 bg-sky-50 text-sky-950 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-50",
  success: "border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-50",
  warning: "border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-50",
  urgent: "border-rose-300 bg-rose-50 text-rose-950 dark:border-rose-700 dark:bg-rose-950 dark:text-rose-50",
};

function readDismissed(): string | null {
  try {
    return window.localStorage.getItem(DISMISSED_KEY);
  } catch {
    return null;
  }
}

type IdleWindow = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

export default function AnnouncementBanner() {
  const [item, setItem] = useState<Announcement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let idle: number | null = null;
    const w = window as IdleWindow;
    const load = () => {
      fetch("/api/announcement", { credentials: "omit" })
        .then((response) => (response.ok ? response.json() : null))
        .then((json: { announcement?: Announcement | null } | null) => {
          const next = json?.announcement;
          if (cancelled || !next || readDismissed() === next.id) return;
          setItem(next);
          window.requestAnimationFrame(() => setVisible(true));
        })
        .catch(() => undefined);
    };
    const timer = window.setTimeout(() => {
      if (w.requestIdleCallback) idle = w.requestIdleCallback(load, { timeout: 4000 });
      else load();
    }, 2500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (idle != null) w.cancelIdleCallback?.(idle);
    };
  }, []);

  if (!item) return null;

  const dismiss = () => {
    try {
      window.localStorage.setItem(DISMISSED_KEY, item.id);
    } catch {
      // storage blocked: hidden for this visit only
    }
    setVisible(false);
    window.setTimeout(() => setItem(null), 200);
  };
  const external = Boolean(item.linkUrl && /^https:\/\//i.test(item.linkUrl));
  const linkClass = "mt-1 inline-flex min-h-[32px] items-center text-sm font-semibold underline underline-offset-2";

  return (
    <div
      role="status"
      className={cn(
        "pointer-events-none fixed inset-x-3 top-[calc(var(--topbar-clearance,3.5rem)+0.5rem)] z-[45] flex justify-center transition-[opacity,transform] duration-200 sm:inset-x-6",
        visible ? "translate-y-0 opacity-100" : "-translate-y-2 opacity-0"
      )}
    >
      <div className={cn("pointer-events-auto flex w-full max-w-xl items-start gap-3 rounded-2xl border py-2.5 pl-3.5 pr-1.5 shadow-lg", TONE[item.tone])}>
        <Megaphone className="mt-0.5 h-5 w-5 shrink-0 opacity-80" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="break-words text-sm font-medium leading-snug">{item.message}</p>
          {item.linkUrl ? (
            external ? (
              <a href={item.linkUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
                {item.linkLabel || "En savoir plus"} →
              </a>
            ) : (
              <Link href={item.linkUrl} onClick={dismiss} className={linkClass}>
                {item.linkLabel || "En savoir plus"} →
              </Link>
            )
          ) : null}
        </div>
        <button type="button" onClick={dismiss} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl opacity-70 transition-opacity hover:opacity-100" aria-label="Masquer l'annonce">
          <X className="h-5 w-5" aria-hidden />
        </button>
      </div>
    </div>
  );
}
