"use client";

import Link from "next/link";
import { useLanguage, type Language } from "@/providers/LanguageProvider";

const TEXT: Record<Language, { accept: string; byContinuing: string; terms: string; and: string; privacy: string }> = {
  fr: { accept: "J'accepte les", byContinuing: "En continuant, tu acceptes les", terms: "conditions d'utilisation", and: "et la", privacy: "politique de confidentialité" },
  en: { accept: "I accept the", byContinuing: "By continuing, you accept the", terms: "terms of use", and: "and the", privacy: "privacy policy" },
};

/** The two documents, opened beside the form: nothing typed is lost. */
function Documents({ language }: { language: Language }) {
  const t = TEXT[language];
  const link = "font-semibold text-cyan-300 underline-offset-2 hover:underline";
  return (
    <>
      <Link href="/conditions" target="_blank" prefetch={false} className={link}>
        {t.terms}
      </Link>{" "}
      {t.and}{" "}
      <Link href="/confidentialite" target="_blank" prefetch={false} className={link}>
        {t.privacy}
      </Link>
      .
    </>
  );
}

/** Sign-up by e-mail: the box to tick, read from the form itself (`terms`) — also when it was ticked before React took the page over. */
export function TermsCheckbox() {
  const { language } = useLanguage();
  return (
    <label className="flex cursor-pointer items-start gap-3 text-sm leading-relaxed text-slate-300">
      <input type="checkbox" name="terms" required className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer rounded accent-cyan-400" />
      <span>
        {TEXT[language].accept} <Documents language={language} />
      </span>
    </label>
  );
}

/** Under the Google / Apple buttons, where one tap creates the account. */
export function TermsNotice() {
  const { language } = useLanguage();
  return (
    <p className="text-center text-xs leading-relaxed text-slate-400">
      {TEXT[language].byContinuing} <Documents language={language} />
    </p>
  );
}
