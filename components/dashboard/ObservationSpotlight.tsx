"use client";

import Link from "next/link";
import { ArrowRight, Stethoscope } from "lucide-react";
import { Cascade } from "@/components/layout/Cascade";
import { HOME_CASCADE } from "@/components/dashboard/os/primitives";
import { useLanguage } from "@/providers/LanguageProvider";

/**
 * Observation médicale — the dashboard's way in. Deliberately tiny: the
 * feature lives in its own route (/dashboard/observation) and its own
 * chunks; this card brings only its markup into the dashboard (its icons,
 * Link and Cascade are already there for the quick-launch tiles).
 */
export function ObservationSpotlight() {
  const { language } = useLanguage();
  const fr = language !== "en";
  return (
    <Cascade at={HOME_CASCADE.curriculumHeading - 20}>
      <Link
        href="/dashboard/observation"
        className="group relative isolate flex items-center gap-3.5 overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-slate-900 to-sky-950 p-4 text-white shadow-xl shadow-sky-950/20 transition-transform duration-300 active:scale-[0.98] sm:gap-5 sm:p-5 [@media(hover:hover)]:hover:-translate-y-0.5"
      >
        <span aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_88%_0%,rgba(56,189,248,0.32),transparent_58%)]" />
        <span className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400 to-blue-600 shadow-lg shadow-sky-500/30 sm:h-14 sm:w-14">
          <Stethoscope className="h-6 w-6 sm:h-7 sm:w-7" />
        </span>
        <span className="relative min-w-0 flex-1">
          <span className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-sky-300">
            {fr ? "Stage hospitalier" : "Clinical rotation"}
            <span className="rounded-full bg-sky-400/20 px-1.5 py-0.5 text-[9px] tracking-[0.1em] text-sky-100">{fr ? "Nouveau" : "New"}</span>
          </span>
          <span className="mt-0.5 block text-base font-extrabold leading-tight sm:text-lg">{fr ? "Observation médicale" : "Medical observation"}</span>
          <span className="mt-0.5 block text-xs leading-snug text-white/70 sm:text-sm">
            {fr ? "Tes notes au lit du malade, rédigées aux normes du CHU." : "Your bedside notes, written up to teaching-hospital standards."}
          </span>
        </span>
        <span className="relative hidden h-10 shrink-0 items-center gap-1.5 rounded-xl bg-white px-4 text-sm font-bold text-slate-900 shadow-lg sm:inline-flex">
          {fr ? "Rédiger" : "Start"}
          <ArrowRight className="h-4 w-4 transition-transform [@media(hover:hover)]:group-hover:translate-x-0.5" />
        </span>
        <ArrowRight aria-hidden className="relative h-5 w-5 shrink-0 text-white/60 sm:hidden" />
      </Link>
    </Cascade>
  );
}
