"use client";

import { useEffect, useState } from "react";
import { useBornInBrowser } from "@/hooks/useBornInBrowser";
import { useLanguage } from "@/providers/LanguageProvider";

/** From 18 h to 5 h. */
function isEvening(): boolean {
  const hour = new Date().getHours();
  return hour >= 18 || hour < 5;
}

/** False on the server and while hydrating: the greeting never mismatches. Opened from another tab, it is the right one at once. */
function useEvening(): boolean {
  const bornInBrowser = useBornInBrowser();
  const [evening, setEvening] = useState(() => bornInBrowser && isEvening());
  useEffect(() => setEvening(isEvening()), []);
  return evening;
}

/**
 * The empty Copilot: a greeting, a question, and room. No example to read, no
 * emblem: the student came with something to ask. The words rise away as soon
 * as they begin to write.
 */
export function CalmHome({ firstName, talking }: { firstName: string | null; talking: boolean }) {
  const { language } = useLanguage();
  const evening = useEvening();
  const name = firstName ? `\u00a0${firstName}` : "";
  const [hello, question] =
    language === "en"
      ? [`${evening ? "Good evening" : "Hello"}${name}`, evening ? "What are we revising tonight?" : "What are we revising today?"]
      : [`${evening ? "Bonsoir" : "Bonjour"}${name}`, evening ? "On révise quoi ce soir\u202f?" : "On révise quoi aujourd’hui\u202f?"];
  return (
    <div className="calm-home" data-copilot-inset data-talk={talking ? "" : undefined}>
      <h1>
        <span dir="auto">{hello}</span>
        <span>{question}</span>
      </h1>
    </div>
  );
}
