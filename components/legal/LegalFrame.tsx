"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Logo } from "@/components/layout/Logo";
import { LegalLinks } from "@/components/legal/LegalLinks";
import { useLanguage } from "@/providers/LanguageProvider";

/** Around a legal page: logo, language, and the other legal pages. Both texts come ready from the server. */
export function LegalFrame({ fr, en }: { fr: ReactNode; en: ReactNode }) {
  const { language, setLanguage } = useLanguage();
  const french = language === "fr";
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="border-b border-border">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/" aria-label="MedArt AI">
            <Logo size="md" />
          </Link>
          <button
            type="button"
            onClick={() => setLanguage(french ? "en" : "fr")}
            className="touch-target rounded-xl border border-border px-3 py-1.5 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground"
          >
            {french ? "English" : "Français"}
          </button>
        </div>
      </header>
      <main lang={language} className="mx-auto w-full max-w-3xl flex-1 px-4 pb-16 pt-10 sm:px-6">
        {french ? fr : en}
      </main>
      <footer className="border-t border-border">
        <div className="mx-auto max-w-3xl px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-6 sm:px-6">
          <LegalLinks />
        </div>
      </footer>
    </div>
  );
}
