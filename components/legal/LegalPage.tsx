import { LegalFrame } from "@/components/legal/LegalFrame";
import { LEGAL_TEXTS, legalVersionLabel, type LegalBlock, type LegalSlug } from "@/lib/legal-texts";
import type { Language } from "@/providers/LanguageProvider";

/** What the publisher still has to write (lib/legal.ts): shown while reviewing, never to the students. */
const SHOW_MISSING = process.env.VERCEL_ENV !== "production";

const ADDRESS = /([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/;

/** The e-mail address of a line opens the mail app. */
const withAddress = (line: string) =>
  line.split(ADDRESS).map((part, index) =>
    index % 2 ? (
      <a key={index} href={`mailto:${part}`} className="break-words font-semibold text-primary-700 underline underline-offset-2 dark:text-primary-300">
        {part}
      </a>
    ) : (
      part
    )
  );

function Block({ block, language }: { block: LegalBlock; language: Language }) {
  if (typeof block === "string") return <p>{block}</p>;
  if ("missing" in block) {
    if (block.value) return <p>{withAddress(block.value)}</p>;
    if (!SHOW_MISSING) return null;
    return (
      <p>
        <mark className="rounded bg-amber-200 px-1.5 py-0.5 font-semibold text-amber-950">
          [{language === "fr" ? "À COMPLÉTER" : "TO COMPLETE"} : {block.missing}]
        </mark>
      </p>
    );
  }
  return (
    <ul className="list-disc space-y-2 pl-5 marker:text-primary-600 dark:marker:text-primary-400">
      {block.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

function Document({ slug, language }: { slug: LegalSlug; language: Language }) {
  const text = LEGAL_TEXTS[slug][language];
  return (
    <article className="text-[0.9375rem] leading-relaxed text-slate-700 dark:text-slate-300">
      <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">{text.title}</h1>
      {slug !== "contact" && <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{legalVersionLabel(language)}</p>}
      <p className="mt-5 text-base">{text.intro}</p>
      {text.sections.map((section) => (
        <section key={section.title} className="mt-9">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">{section.title}</h2>
          <div className="mt-3 space-y-3">
            {section.blocks.map((block, index) => (
              <Block key={index} block={block} language={language} />
            ))}
          </div>
        </section>
      ))}
    </article>
  );
}

export function LegalPage({ slug }: { slug: LegalSlug }) {
  return <LegalFrame fr={<Document slug={slug} language="fr" />} en={<Document slug={slug} language="en" />} />;
}
