"use client";

import Link from "next/link";
import { LEGAL_PAGES } from "@/lib/legal";
import { useLanguage } from "@/providers/LanguageProvider";
import { cn } from "@/lib/utils";

/** The terms, privacy, legal notice and contact pages, side by side. */
export function LegalLinks({ className }: { className?: string }) {
  const { language } = useLanguage();
  return (
    <nav aria-label={language === "fr" ? "Informations légales" : "Legal information"} className={cn("flex flex-wrap gap-x-5 gap-y-1 text-sm", className)}>
      {LEGAL_PAGES.map((page) => (
        <Link key={page.href} href={page.href} prefetch={false} className="py-1.5 text-slate-500 underline-offset-4 transition-colors hover:text-primary-700 hover:underline dark:text-slate-400 dark:hover:text-primary-300">
          {page[language]}
        </Link>
      ))}
    </nav>
  );
}
