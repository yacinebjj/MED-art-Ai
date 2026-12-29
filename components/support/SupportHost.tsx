"use client";

import { Suspense, useEffect, useState, type ComponentType } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useToast } from "@/components/ui/Toast";
import { isChunkLoadError, recoverFromChunkError } from "@/lib/chunk-recovery";
import { noteVisit, watchTrouble } from "@/lib/support-trace";
import { tCockpit } from "@/lib/translations/cockpit";
import { useLanguage } from "@/providers/LanguageProvider";
import { useCockpitUi, type SupportRequest } from "@/store/useCockpitUi";

const loadSupportDialog = () => import("@/components/support/SupportDialog").then((module) => module.SupportDialog);

/** `/dashboard?support=suivi`: the address behind the notification of an answer. */
const LINKS: Record<string, SupportRequest["view"]> = { avis: "feedback", probleme: "issue", suivi: "mine" };

/** Behind Suspense: useSearchParams in a shared layout would otherwise opt every page out of static rendering. */
function SupportLink() {
  const asked = useSearchParams().get("support");
  const openSupport = useCockpitUi((state) => state.openSupport);

  useEffect(() => {
    if (!asked) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("support");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    if (LINKS[asked]) openSupport({ view: LINKS[asked] });
  }, [asked, openSupport]);

  return null;
}

/**
 * « Support & Avis », on every page of the dashboard, the courses included
 * (mounted in app/dashboard/layout.tsx). Takes note of what a message will say
 * of the moment (lib/support-trace.ts) and fetches the window itself when it is
 * first opened — warmed while a page is idle, so it opens at once — then keeps
 * it: what was being written is still there after closing it.
 */
export function SupportHost() {
  const { language } = useLanguage();
  const { toast } = useToast();
  const pathname = usePathname();
  const open = useCockpitUi((state) => state.support !== null);
  const closeSupport = useCockpitUi((state) => state.closeSupport);
  const [Window, setWindow] = useState<ComponentType | null>(null);

  useEffect(() => watchTrouble(), []);
  useEffect(() => noteVisit(`${window.location.pathname}${window.location.search}`), [pathname]);

  useEffect(() => {
    if (!open || Window) return;
    let current = true;
    loadSupportDialog()
      .then((component) => current && setWindow(() => component))
      .catch((error: unknown) => {
        // A new version went online since this page was loaded: the app's own reload fetches it.
        if (!current || (isChunkLoadError(error) && recoverFromChunkError())) return;
        closeSupport();
        toast({ variant: "error", title: tCockpit("supportOpenFailed", language), description: tCockpit("supportOpenFailedHint", language) });
      });
    return () => {
      current = false;
    };
  }, [open, Window, closeSupport, toast, language]);

  useEffect(() => {
    // Offline or out of date: said if the student opens it, not now.
    const warm = () => void loadSupportDialog().catch(() => {});
    if (typeof window.requestIdleCallback === "function") {
      const handle = window.requestIdleCallback(warm, { timeout: 6000 });
      return () => window.cancelIdleCallback(handle);
    }
    const timer = window.setTimeout(warm, 4000);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <>
      <Suspense fallback={null}>
        <SupportLink />
      </Suspense>
      {Window && <Window />}
    </>
  );
}
