"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { GraduationCap, Settings } from "lucide-react";
import { GlassArt } from "@/components/ui/GlassArt";
import { Cascade, CascadeRoot } from "@/components/layout/Cascade";
import { FloatingMedicalIcons } from "@/components/dashboard/FloatingMedicalIcons";
import { CockpitHeader } from "@/components/dashboard/os/CockpitHeader";
import { HOME_CASCADE } from "@/components/dashboard/os/primitives";
import { AnalyticsSection } from "@/components/dashboard/os/AnalyticsSection";
import { QuickLaunchHub } from "@/components/dashboard/os/QuickLaunchHub";
import { ObservationSpotlight } from "@/components/dashboard/ObservationSpotlight";
import { VocalSpotlight } from "@/components/dashboard/VocalSpotlight";
import { CurriculumHub, CurriculumHubSkeleton } from "@/components/dashboard/os/CurriculumHub";
import { useBornInBrowser } from "@/hooks/useBornInBrowser";
import { useAuth } from "@/providers/AuthProvider";
import { useLanguage } from "@/providers/LanguageProvider";
import { cacheCurriculum, readCachedCurriculum } from "@/lib/curriculum-cache";
import { tDashboard } from "@/lib/translations/dashboard";
import { tCockpit } from "@/lib/translations/cockpit";
import { translateCurriculumName } from "@/lib/translations/curriculumNames";
import type { CurriculumYearData } from "@/types/academic";
import { shownError } from "@/lib/browser-error";

/**
 * MedArt "Medical OS 3.0" home, ordered by what a student on rounds needs
 * first: greeting → Resume + Lab tools (the one-tap actions) → Curriculum
 * (where every course lives) → Analytics last (context, not a decision —
 * collapsed to two widgets on phones). Every widget reads the
 * shared /api/dashboard/overview (store/useCockpitStore, fetched once by the
 * shell layout) or per-device data (Pomodoro focus log, flashcard session);
 * the curriculum itself still comes from /api/curriculum.
 *
 * Its entrance is one cascade (components/layout/Cascade.tsx, beats in
 * HOME_CASCADE): on arrival, and coming back from a module or an exam, its
 * blocks rise in one after another, top to bottom, on the compositor. The
 * page's sections hold still themselves (`animate-none`, which also keeps
 * them out of the shell's section-by-section `.page-reveal`): their headings
 * and cards carry the beats. Switching back from another tab, the page is
 * there whole at once, on what this device already holds.
 */
export default function DashboardPage() {
  const auth = useAuth() ?? {};
  const curriculumProfile = auth.curriculumProfile;
  const { language } = useLanguage();

  const curriculumSpecialtyName = curriculumProfile?.specialty?.name ?? null;
  const curriculumLevel = curriculumProfile?.academicYear?.level ?? null;

  const born = useBornInBrowser();
  const [curriculumData, setCurriculumData] = useState<CurriculumYearData | null>(() =>
    born && curriculumSpecialtyName && curriculumLevel != null ? readCachedCurriculum(curriculumSpecialtyName, curriculumLevel) : null
  );
  const [curriculumLoading, setCurriculumLoading] = useState(() => born && !curriculumData && curriculumSpecialtyName !== null && curriculumLevel != null);
  const [curriculumError, setCurriculumError] = useState<string | null>(null);

  useEffect(() => {
    if (!curriculumSpecialtyName || curriculumLevel == null) {
      setCurriculumData(null);
      return;
    }

    let cancelled = false;
    // Stale-while-revalidate: the modules from the last visit render at once
    // (no skeleton), the network answer replaces them when it arrives.
    const cached = readCachedCurriculum(curriculumSpecialtyName, curriculumLevel);
    setCurriculumData(cached);
    setCurriculumLoading(!cached);
    setCurriculumError(null);

    fetch(`/api/curriculum?specialty=${encodeURIComponent(curriculumSpecialtyName)}&level=${curriculumLevel}`)
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body?.error ?? tDashboard("curriculumLoadError", language));
        return body as CurriculumYearData;
      })
      .then((body) => {
        if (!cancelled) setCurriculumData(cacheCurriculum(curriculumSpecialtyName, curriculumLevel, body));
      })
      .catch((err) => {
        if (!cancelled && !cached) {
          setCurriculumError(shownError(err, tDashboard("curriculumLoadError", language)));
          setCurriculumData(null);
        }
      })
      .finally(() => {
        if (!cancelled) setCurriculumLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // `language` is intentionally omitted: it only picks the fallback error
    // string's locale and must not trigger a curriculum refetch on toggle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [curriculumSpecialtyName, curriculumLevel]);

  return (
    <CascadeRoot>
      {/* relative — anchors FloatingMedicalIcons' absolute inset-0 layer to this page's own content height. */}
      <div className="relative mx-auto max-w-[1600px] space-y-5 sm:space-y-8">
        <FloatingMedicalIcons />

        <CockpitHeader />
        <QuickLaunchHub />
        <ObservationSpotlight />
        <VocalSpotlight />

        <section id="curriculum" data-tour="studio" aria-labelledby="curriculum-heading" className="scroll-mt-4 animate-none">
          <Cascade at={HOME_CASCADE.curriculumHeading} className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 id="curriculum-heading" className="flex items-center gap-2 text-base font-bold tracking-tight text-foreground sm:text-lg">
                <GraduationCap className="h-5 w-5 text-primary-500" />
                {tCockpit("curriculumHeading", language)}
                {curriculumProfile?.academicYear ? (
                  <span className="font-semibold text-muted-foreground">— {translateCurriculumName(curriculumProfile.academicYear.name, language)}</span>
                ) : null}
              </h2>
              <p className="text-xs text-muted-foreground">{tCockpit("curriculumSub", language)}</p>
            </div>
          </Cascade>

          {curriculumProfile === null || curriculumLoading ? (
            <CurriculumHubSkeleton />
          ) : !curriculumProfile?.academicYear ? (
            <Cascade
              at={HOME_CASCADE.curriculumBody}
              className="glass-card flex flex-col items-center gap-3 rounded-3xl border-dashed p-3 text-center sm:flex-row sm:items-center sm:gap-5 sm:p-6 sm:text-left"
            >
              <GlassArt name="graduation" size={96} className="h-20 w-20 shrink-0 animate-float motion-reduce:animate-none sm:h-24 sm:w-24" />
              <div className="flex flex-col items-center gap-3 sm:items-start">
                <p className="text-sm text-muted-foreground">{tDashboard("chooseSpecialtyHelper", language)}</p>
                <Link
                  href="/dashboard/settings"
                  className="inline-flex items-center gap-2 rounded-xl bg-primary-600 px-4 py-2.5 text-xs font-bold text-white transition-all duration-300 active:scale-95"
                >
                  <Settings className="h-3.5 w-3.5" />
                  {tDashboard("goToSettings", language)}
                </Link>
              </div>
            </Cascade>
          ) : curriculumError ? (
            <Cascade at={HOME_CASCADE.curriculumBody}>
              <p className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900/40 dark:bg-rose-950/20 dark:text-rose-300">
                {curriculumError}
              </p>
            </Cascade>
          ) : curriculumData ? (
            <CurriculumHub data={curriculumData} />
          ) : null}
        </section>

        <div className="render-lazy animate-none">
          <AnalyticsSection />
        </div>
      </div>
    </CascadeRoot>
  );
}
